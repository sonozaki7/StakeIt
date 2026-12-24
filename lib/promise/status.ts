import type { StakeState } from '@/components/stakes';
import { finishedPeriods, periodName } from './terms';
import type { PromiseView } from './types';

/** More than half of all judges, as in the contract. */
export function majorityOf(judges: number): number {
  return Math.floor(judges / 2) + 1;
}

export function stakeStates(promise: PromiseView): StakeState[] {
  const { chain, periods, periodSeconds, friends } = promise;
  if (!chain) return Array.from({ length: periods }, () => 'ahead');
  const finished = finishedPeriods(chain.now, chain.startedAt, periodSeconds, periods);
  const majority = majorityOf(friends.length);
  return Array.from({ length: periods }, (_, i) => {
    if (i === finished) return 'now';
    if (i > finished) return 'ahead';
    if (chain.tallies[i].kept >= majority) return 'kept';
    if (chain.tallies[i].missed >= majority) return 'missed';
    return 'open';
  });
}

export function timeLeft(seconds: number): string {
  const units: [number, string][] = [
    [86_400, 'day'],
    [3_600, 'hour'],
    [60, 'minute'],
  ];
  for (const [size, name] of units) {
    if (seconds >= size) {
      const count = Math.round(seconds / size);
      return `${count} ${name}${count === 1 ? '' : 's'}`;
    }
  }
  return 'less than a minute';
}

export function failureText(promise: Pick<PromiseView, 'failureKind' | 'failureAddress' | 'lockSeconds'>): string {
  if (promise.failureKind === 'burn') return 'it is burned, and nobody gets it';
  if (promise.failureKind === 'lock') return `it stays locked for ${Math.round(promise.lockSeconds / 86_400)} more days`;
  return `it goes to ${promise.failureAddress}`;
}

/** The period that new proof counts for. */
export function currentPeriod({ chain, periodSeconds, periods }: PromiseView): number {
  return chain ? Math.min(finishedPeriods(chain.now, chain.startedAt, periodSeconds, periods), periods - 1) : 0;
}

/** All repetitions the owner has shown for one period. */
export function repsIn(promise: PromiseView, period: number): number {
  return promise.evidence.reduce((sum, item) => sum + (item.period === period ? item.set?.reps ?? 0 : 0), 0);
}

/** One line on where the promise stands. */
export function headline(promise: PromiseView): string {
  const { chain, periodSeconds, periods, ownerName } = promise;
  if (!chain) return 'Not locked yet';
  const unit = periodName(periodSeconds);
  if (chain.settled) {
    if (chain.outcome === 'kept') return `${ownerName} kept the promise. The whole stake went back.`;
    if (chain.outcome === 'undecided') return 'There were not enough votes to decide, so the whole stake went back.';
    if (promise.failureKind === 'lock') return `${ownerName} broke the promise. The lock is over and the stake is back.`;
    return promise.failureKind === 'burn'
      ? `${ownerName} broke the promise. The stake is burned.`
      : `${ownerName} broke the promise. The stake went to the address chosen at the start.`;
  }

  const finished = finishedPeriods(chain.now, chain.startedAt, periodSeconds, periods);
  if (finished < periods) {
    const ends = chain.startedAt + (finished + 1) * periodSeconds;
    return `This is ${unit} ${finished + 1} of ${periods}. It ends in ${timeLeft(ends - chain.now)}.`;
  }
  if (chain.now >= chain.releaseTime) return 'It is decided. The stake can be paid out now.';
  if (chain.now < chain.votingEndsAt) {
    return `All ${periods} ${unit}s are over. Judges can still vote for ${timeLeft(chain.votingEndsAt - chain.now)}.`;
  }
  if (chain.outcome === 'undecided') {
    return `The judges have not decided. If they stay silent, the stake goes back in ${timeLeft(chain.releaseTime - chain.now)}.`;
  }
  return `${ownerName} broke the promise. The stake stays locked for ${timeLeft(chain.releaseTime - chain.now)}.`;
}
