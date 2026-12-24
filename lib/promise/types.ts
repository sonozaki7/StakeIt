import type { Address, Hex } from 'viem';
import type { GithubGoal } from '@/lib/github';
import type { Exercise } from '@/lib/reps/counter';
import type { FailureKind } from './terms';

export interface ChainView {
  now: number;
  staker: Address;
  amountWei: string;
  startedAt: number;
  settled: boolean;
  outcome: 'undecided' | 'kept' | 'broken';
  votingEndsAt: number;
  releaseTime: number;
  keptPeriods: number;
  missedPeriods: number;
  failureDestination: Address;
  tallies: { kept: number; missed: number }[];
}

export interface PromiseView {
  id: string;
  ownerName: string;
  title: string;
  /** Set when the camera counts for this promise. */
  exercise: Exercise | null;
  repsTarget: number | null;
  /** Set when the promise is about public work on GitHub. */
  github: GithubGoal | null;
  goalHash: Hex;
  periodSeconds: number;
  votingSeconds: number;
  lockSeconds: number;
  periods: number;
  requiredKept: number;
  failureKind: FailureKind;
  failureAddress: Address | null;
  stakeWei: string;
  commitmentId: string | null;
  lockTx: Hex | null;
  friends: { address: Address; name: string }[];
  votes: {
    period: number;
    address: Address;
    kept: boolean;
    revision: string;
    signature: Hex;
    /** True once this vote is recorded by the contract. */
    delivered: boolean;
  }[];
  evidence: {
    id: string;
    period: number;
    note: string;
    photoUrl: string | null;
    set: { reps: number; seconds: number; clipUrl: string | null } | null;
    createdAt: string;
  }[];
  chain: ChainView | null;
  owner: { inviteCode: string } | null;
}
