import 'server-only';
import type { Hex, WalletClient } from 'viem';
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

const toDeliverable = (id: bigint, vote: VoteRow): DeliverableVote => ({
  referee: vote.address,
  commitmentId: id,
  period: vote.period,
  kept: vote.kept,
  revision: BigInt(vote.revision),
  signature: vote.signature,
});

async function undeliveredVotes(row: PromiseRow, id: bigint, chain: OnChain): Promise<DeliverableVote[]> {
  if (chain.settled || (chain.now >= chain.votingEndsAt && chain.outcome !== 'undecided')) return [];
  const votes = await listVotes(row.id);
  const onChain = await Promise.all(votes.map((vote) => readRevision(id, vote.period, vote.address)));
  return votes
    .filter((vote, i) => BigInt(vote.revision) > onChain[i])
    .map((vote) => toDeliverable(id, vote));
}

// Hosts often stop a request after 60 seconds. No transaction is started after
// RUN_MS, and waiting for the last one takes RECEIPT_MS at most.
const RUN_MS = 25_000;
const RECEIPT_MS = 25_000;
const CLAIM_SECONDS = 90; // Extended before every transaction, so longer than one can take.
const VOTES_PER_TRANSACTION = 40;

/** The right to use the relayer for a while. `keep` throws once it is over. */
interface Turn {
  keep: () => Promise<void>;
}

/** Sends votes, a limited number at a time. Throws if a good one did not arrive. */
async function deliver(relayer: WalletClient, votes: DeliverableVote[], turn: Turn): Promise<number> {
  if (votes.length > VOTES_PER_TRANSACTION) {
    const first = await deliver(relayer, votes.slice(0, VOTES_PER_TRANSACTION), turn);
    return first + (await deliver(relayer, votes.slice(VOTES_PER_TRANSACTION), turn));
  }

  await turn.keep();
  let hash: Hex;
  try {
    hash = await relayVotes(relayer, votes);
  } catch (error) {
    const reason = refusal(error);
    if (!reason) throw error;
    if (votes.length > 1) {
      // One bad vote must not block the others. Halving finds it quickly.
      const half = Math.ceil(votes.length / 2);
      return (await deliver(relayer, votes.slice(0, half), turn)) + (await deliver(relayer, votes.slice(half), turn));
    }
    // Some networks report their own trouble as a refusal without a reason.
    if (reason === 'unknown') throw error;
    console.error(`The contract does not accept a vote for commitment ${votes[0].commitmentId}: ${reason}`);
    return 0;
  }
  // From here on, do not send these votes again: the transaction may only be slow.
  const receipt = await getPublicClient().waitForTransactionReceipt({ hash, timeout: RECEIPT_MS });
  if (receipt.status !== 'success') throw new Error(`Delivering votes failed: ${hash}`);
  return votes.length;
}

/**
 * Voting can close as soon as its time is up, and a vote that is not in the
 * contract by then is lost. So near the end, a vote does not wait for the worker.
 */
export const DELIVER_NOW_SECONDS = 15 * 60;

/** Sends one vote before anything else. Returns true once the contract has it, or a newer one. */
export async function deliverNow(relayer: WalletClient, row: PromiseRow, vote: VoteRow): Promise<boolean> {
  const id = BigInt(row.commitment_id as number);
  const holder = crypto.randomUUID();
  const arrived = async (): Promise<boolean> =>
    (await readRevision(id, vote.period, vote.address)) >= BigInt(vote.revision);

  // The worker lets an urgent vote go first, after the transaction it is waiting for.
  const giveUpAt = Date.now() + 20_000;
  while (!(await claimRelayer(holder, CLAIM_SECONDS, true))) {
    if (Date.now() > giveUpAt) return arrived();
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  try {
    if (!(await arrived())) await deliver(relayer, [toDeliverable(id, vote)], { keep: async () => undefined });
  } catch (error) {
    console.error(`Could not deliver a late vote for promise ${row.id}:`, error);
  } finally {
    await claimRelayer(holder, 0);
  }
  return arrived();
}

const TELL_AGAIN_SECONDS = 86_400;

class TurnIsOver extends Error {}

async function processPromise(
  row: PromiseRow,
  relayer: WalletClient | null,
  turn: Turn,
  report: WorkerReport
): Promise<void> {
  await markChecked(row.id);
  await announceLocked(row);
  const id = BigInt(row.commitment_id as number);
  let chain = await readCommitment(id);

  const finished = finishedPeriods(chain.now, chain.startedAt, row.period_seconds, row.periods);
  if (!chain.settled && finished > 0) await askForVotes(row, finished - 1);

  // If this throws, the payout below waits too. Paying out would throw those votes away.
  const votes = relayer ? await undeliveredVotes(row, id, chain) : [];
  if (relayer && votes.length > 0) {
    report.votesDelivered += await deliver(relayer, votes, turn);
    chain = await readCommitment(id);
  }

  if (relayer && !chain.settled && chain.now >= chain.releaseTime) {
    await turn.keep();
    const hash = await relaySettle(relayer, id);
    await getPublicClient().waitForTransactionReceipt({ hash, timeout: RECEIPT_MS });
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
    const turn: Turn = {
      keep: async () => {
        if (Date.now() > stopAt || !(await claimRelayer(holder, CLAIM_SECONDS))) throw new TurnIsOver();
      },
    };
    const relayer = getRelayer();
    for (const row of await listNewInvites()) await announceInvite(row);

    for (const row of await listOpenPromises(limit)) {
      try {
        await turn.keep();
        report.checked++;
        await processPromise(row, relayer, turn, report);
      } catch (error) {
        if (error instanceof TurnIsOver) break; // The next run continues.
        report.failed++;
        console.error(`Worker could not process promise ${row.id}:`, error);
      }
    }
  } finally {
    await claimRelayer(holder, 0);
  }
  return report;
}
