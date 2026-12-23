import 'server-only';
import type { WalletClient } from 'viem';
import {
  getPublicClient,
  getRelayer,
  readCommitment,
  readRevision,
  relaySettle,
  relayVotes,
  type DeliverableVote,
  type OnChain,
} from './chain';
import { listOpenPromises, listVotes, markChecked, markSettled, type PromiseRow, type VoteRow } from './store';
import { announceSettled, askForVotes } from './telegram';
import { finishedPeriods } from './terms';

export interface WorkerReport {
  checked: number;
  votesDelivered: number;
  settled: number;
  failed: number;
}

async function undeliveredVotes(row: PromiseRow, id: bigint, chain: OnChain): Promise<DeliverableVote[]> {
  if (chain.settled || (chain.now >= chain.votingEndsAt && chain.outcome !== 'undecided')) return [];
  const votes = await listVotes(row.id);
  const onChain = await Promise.all(votes.map((vote) => readRevision(id, vote.period, vote.address)));
  return votes
    .filter((vote, i) => BigInt(vote.revision) > onChain[i])
    .map((vote) => ({
      referee: vote.address,
      commitmentId: id,
      period: vote.period,
      kept: vote.kept,
      revision: BigInt(vote.revision),
      signature: vote.signature,
    }));
}

/** Sends all votes together, or one by one if a single bad one blocks the rest. */
async function deliver(relayer: WalletClient, votes: DeliverableVote[]): Promise<number> {
  const send = async (batch: DeliverableVote[]): Promise<number> => {
    const hash = await relayVotes(relayer, batch);
    const receipt = await getPublicClient().waitForTransactionReceipt({ hash, timeout: 45_000 });
    if (receipt.status !== 'success') throw new Error(`Delivering votes failed: ${hash}`);
    return batch.length;
  };

  try {
    return await send(votes);
  } catch (error) {
    if (votes.length === 1) throw error;
    let delivered = 0;
    for (const vote of votes) {
      try {
        delivered += await send([vote]);
      } catch (voteError) {
        console.error(`Vote for commitment ${vote.commitmentId}, period ${vote.period} failed:`, voteError);
      }
    }
    return delivered;
  }
}

/**
 * Voting can close as soon as its time is up, and a vote that is not in the
 * contract by then is lost. So near the end, a vote does not wait for the worker.
 */
export const DELIVER_NOW_SECONDS = 15 * 60;

/** Returns true once the contract has this vote or a newer one. Tries again if the worker was sending at the same time. */
export async function deliverNow(relayer: WalletClient, row: PromiseRow, vote: VoteRow): Promise<boolean> {
  const id = BigInt(row.commitment_id as number);
  const arrived = async (): Promise<boolean> =>
    (await readRevision(id, vote.period, vote.address)) >= BigInt(vote.revision);

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const votes = await undeliveredVotes(row, id, await readCommitment(id));
      if (votes.length > 0) await deliver(relayer, votes);
    } catch (error) {
      console.error(`Could not deliver a late vote for promise ${row.id}:`, error);
    }
    if (await arrived()) return true;
  }
  return false;
}

/**
 * Asks for votes, delivers them, and triggers payouts. Safe to run at any time
 * and as often as you like. If it never runs, anyone can do the same from the
 * promise page, because the contract does not know or care who calls it.
 */
export async function runWorker(limit = 100): Promise<WorkerReport> {
  const relayer = getRelayer();
  const report: WorkerReport = { checked: 0, votesDelivered: 0, settled: 0, failed: 0 };

  for (const row of await listOpenPromises(limit)) {
    report.checked++;
    try {
      await markChecked(row.id);
      const id = BigInt(row.commitment_id as number);
      let chain = await readCommitment(id);

      const finished = finishedPeriods(chain.now, chain.startedAt, row.period_seconds, row.periods);
      if (!chain.settled && finished > 0) await askForVotes(row, finished - 1);

      const votes = relayer ? await undeliveredVotes(row, id, chain) : [];
      if (relayer && votes.length > 0) {
        report.votesDelivered += await deliver(relayer, votes);
        chain = await readCommitment(id);
      }

      if (relayer && !chain.settled && chain.now >= chain.releaseTime) {
        const hash = await relaySettle(relayer, id);
        await getPublicClient().waitForTransactionReceipt({ hash, timeout: 45_000 });
        chain = await readCommitment(id);
      }

      if (chain.settled) {
        await markSettled(row.id);
        await announceSettled(row, chain.outcome);
        report.settled++;
      }
    } catch (error) {
      report.failed++;
      console.error(`Worker could not process promise ${row.id}:`, error);
    }
  }
  return report;
}
