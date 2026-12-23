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
import { refusal } from './settle';
import {
  claimRelayer,
  listNewInvites,
  listOpenPromises,
  listVotes,
  markChecked,
  markSettled,
  type PromiseRow,
  type VoteRow,
} from './store';
import { announceInvite, announceLocked, announceSettled, askForVotes } from './telegram';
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

/** Sends all votes together, or one by one if the contract refuses a bad one. Throws if any did not arrive. */
async function deliver(relayer: WalletClient, votes: DeliverableVote[]): Promise<number> {
  const send = async (batch: DeliverableVote[]): Promise<void> => {
    const hash = await relayVotes(relayer, batch);
    // From here on, never send the same votes again: this transaction may only be slow.
    const receipt = await getPublicClient().waitForTransactionReceipt({ hash, timeout: 30_000 });
    if (receipt.status !== 'success') throw new Error(`Delivering votes failed: ${hash}`);
  };

  try {
    await send(votes);
  } catch (error) {
    if (votes.length === 1 || refusal(error) === null) throw error;
    const failed: unknown[] = [];
    for (const vote of votes) await send([vote]).catch((voteError) => failed.push(voteError));
    if (failed.length > 0) throw failed[0];
  }
  return votes.length;
}

const CLAIM_SECONDS = 180; // Longer than the slowest work on one promise.

/**
 * Voting can close as soon as its time is up, and a vote that is not in the
 * contract by then is lost. So near the end, a vote does not wait for the worker.
 */
export const DELIVER_NOW_SECONDS = 15 * 60;

/** Returns true once the contract has this vote or a newer one. */
export async function deliverNow(relayer: WalletClient, row: PromiseRow, vote: VoteRow): Promise<boolean> {
  const id = BigInt(row.commitment_id as number);
  const holder = crypto.randomUUID();
  const arrived = async (): Promise<boolean> =>
    (await readRevision(id, vote.period, vote.address)) >= BigInt(vote.revision);

  // The worker may be using the relayer. It may also be delivering this very vote.
  const giveUpAt = Date.now() + 20_000;
  while (!(await claimRelayer(holder, CLAIM_SECONDS))) {
    if (Date.now() > giveUpAt) return arrived();
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  try {
    const votes = await undeliveredVotes(row, id, await readCommitment(id));
    if (votes.length > 0) await deliver(relayer, votes);
  } catch (error) {
    console.error(`Could not deliver a late vote for promise ${row.id}:`, error);
  } finally {
    await claimRelayer(holder, 0);
  }
  return arrived();
}

const RUN_MS = 40_000; // Hosts often stop a request after 60 seconds. The next run continues.
const TELL_AGAIN_SECONDS = 86_400;

async function processPromise(row: PromiseRow, relayer: WalletClient | null, report: WorkerReport): Promise<void> {
  await markChecked(row.id);
  await announceLocked(row);
  const id = BigInt(row.commitment_id as number);
  let chain = await readCommitment(id);

  const finished = finishedPeriods(chain.now, chain.startedAt, row.period_seconds, row.periods);
  if (!chain.settled && finished > 0) await askForVotes(row, finished - 1);

  // If this throws, the payout below waits too. Paying out would throw those votes away.
  const votes = relayer ? await undeliveredVotes(row, id, chain) : [];
  if (relayer && votes.length > 0) {
    report.votesDelivered += await deliver(relayer, votes);
    chain = await readCommitment(id);
  }

  if (relayer && !chain.settled && chain.now >= chain.releaseTime) {
    const hash = await relaySettle(relayer, id);
    await getPublicClient().waitForTransactionReceipt({ hash, timeout: 30_000 });
    chain = await readCommitment(id);
  }

  if (chain.settled) {
    const told = await announceSettled(row, chain.outcome);
    // After this, the worker never looks at the promise again. So try the message for a day first.
    if (told || chain.now > chain.releaseTime + TELL_AGAIN_SECONDS) {
      await markSettled(row.id);
      report.settled++;
    }
  }
}

/**
 * Asks for votes, delivers them, and triggers payouts. Safe to run at any time
 * and as often as you like: if it is already running, it does nothing. If it
 * never runs, anyone can do the same from the promise page, because the contract
 * does not know or care who calls it.
 */
export async function runWorker(limit = 100): Promise<WorkerReport> {
  const report: WorkerReport = { checked: 0, votesDelivered: 0, settled: 0, failed: 0 };
  const holder = crypto.randomUUID();
  if (!(await claimRelayer(holder, CLAIM_SECONDS))) return report;

  try {
    const stopAt = Date.now() + RUN_MS;
    const relayer = getRelayer();
    for (const row of await listNewInvites()) await announceInvite(row);

    for (const row of await listOpenPromises(limit)) {
      if (Date.now() > stopAt || !(await claimRelayer(holder, CLAIM_SECONDS))) break;
      report.checked++;
      try {
        await processPromise(row, relayer, report);
      } catch (error) {
        report.failed++;
        console.error(`Worker could not process promise ${row.id}:`, error);
      }
    }
  } finally {
    await claimRelayer(holder, 0);
  }
  return report;
}
