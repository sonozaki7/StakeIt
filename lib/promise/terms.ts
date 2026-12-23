import { encodeAbiParameters, keccak256, type Address, type Hex } from 'viem';

export const BURN_ADDRESS: Address = '0x000000000000000000000000000000000000dEaD';

export type FailureKind = 'address' | 'burn' | 'lock';

export interface PromiseTerms {
  goalHash: Hex;
  periodSeconds: number;
  votingSeconds: number;
  lockSeconds: number;
  periods: number;
  requiredKept: number;
  failureKind: FailureKind;
  failureAddress: Address | null;
}

/** The `Terms` struct in the contract. */
export interface ContractTerms {
  goalHash: Hex;
  failureDestination: Address;
  periodLength: number;
  votingWindow: number;
  lockDuration: number;
  periods: number;
  requiredKept: number;
}

export function hashGoal(title: string, salt: Hex): Hex {
  return keccak256(encodeAbiParameters([{ type: 'string' }, { type: 'bytes32' }], [title, salt]));
}

export function toContractTerms(terms: PromiseTerms, staker: Address): ContractTerms {
  const destination =
    terms.failureKind === 'burn' ? BURN_ADDRESS : terms.failureKind === 'lock' ? staker : terms.failureAddress;
  if (!destination) throw new Error('This promise has no failure destination');

  return {
    goalHash: terms.goalHash,
    failureDestination: destination,
    periodLength: terms.periodSeconds,
    votingWindow: terms.votingSeconds,
    lockDuration: terms.lockSeconds,
    periods: terms.periods,
    requiredKept: terms.requiredKept,
  };
}

/** True if what was locked on chain is exactly what the friends were shown. */
export function sameTerms(a: ContractTerms, b: ContractTerms): boolean {
  return (
    a.goalHash.toLowerCase() === b.goalHash.toLowerCase() &&
    a.failureDestination.toLowerCase() === b.failureDestination.toLowerCase() &&
    a.periodLength === b.periodLength &&
    a.votingWindow === b.votingWindow &&
    a.lockDuration === b.lockDuration &&
    a.periods === b.periods &&
    a.requiredKept === b.requiredKept
  );
}

/** Periods are counted from 0. Returns how many have finished. */
export function finishedPeriods(now: number, startedAt: number, periodSeconds: number, periods: number): number {
  return Math.max(0, Math.min(periods, Math.floor((now - startedAt) / periodSeconds)));
}

export function periodName(periodSeconds: number): string {
  if (periodSeconds === 604_800) return 'week';
  if (periodSeconds === 86_400) return 'day';
  return 'round';
}

export function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}
