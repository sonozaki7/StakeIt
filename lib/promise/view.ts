import 'server-only';
import type { Address, Hex } from 'viem';
import { readCommitment, readRevision, type OnChain } from './chain';
import { listEvidence, listFriends, listVotes, type PromiseRow } from './store';
import type { ChainView, PromiseView } from './types';

function toChainView(chain: OnChain): ChainView {
  return {
    now: chain.now,
    staker: chain.staker,
    amountWei: chain.amountWei.toString(),
    startedAt: chain.startedAt,
    settled: chain.settled,
    outcome: chain.outcome,
    votingEndsAt: chain.votingEndsAt,
    releaseTime: chain.releaseTime,
    keptPeriods: chain.keptPeriods,
    missedPeriods: chain.missedPeriods,
    failureDestination: chain.terms.failureDestination,
    tallies: chain.tallies,
  };
}

/**
 * Everything the promise page shows. Anyone with the link gets it, so it holds
 * no owner token, invite code or Telegram chat. The owner also gets the invite
 * code and the salt, which are needed to lock the stake.
 */
export async function buildView(row: PromiseRow, isOwner: boolean): Promise<PromiseView> {
  const commitmentId = row.commitment_id === null ? null : BigInt(row.commitment_id);
  const [friends, votes, evidence, chain] = await Promise.all([
    listFriends(row.id),
    listVotes(row.id),
    listEvidence(row.id),
    commitmentId === null ? null : readCommitment(commitmentId),
  ]);
  const delivered =
    commitmentId === null
      ? []
      : await Promise.all(votes.map((vote) => readRevision(commitmentId, vote.period, vote.address)));

  return {
    id: row.id,
    ownerName: row.owner_name,
    title: row.title,
    exercise: row.exercise,
    repsTarget: row.reps_target,
    github: row.github_name && row.github_days ? { name: row.github_name, days: row.github_days } : null,
    goalHash: row.goal_hash,
    periodSeconds: row.period_seconds,
    votingSeconds: row.voting_seconds,
    lockSeconds: row.lock_seconds,
    periods: row.periods,
    requiredKept: row.required_kept,
    failureKind: row.failure_kind,
    failureAddress: row.failure_address,
    stakeWei: row.stake_wei,
    commitmentId: commitmentId?.toString() ?? null,
    lockTx: row.lock_tx,
    friends: friends.map(({ address, name }) => ({ address, name })),
    votes: votes.map(({ period, address, kept, revision, signature }, i) => ({
      period,
      address: address as Address,
      kept,
      revision: String(revision),
      signature: signature as Hex,
      delivered: delivered[i] >= BigInt(revision),
    })),
    evidence,
    chain: chain && toChainView(chain),
    owner: isOwner ? { inviteCode: row.invite_code } : null,
  };
}
