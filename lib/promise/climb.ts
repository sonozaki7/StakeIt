import type { StakeState } from '@/components/stakes';
import type { Exercise } from '@/lib/reps/counter';
import { majorityOf, repsIn, stakeStates } from './status';
import type { PromiseView } from './types';

/**
 * The game around the promises. It is only for the fun of it: everything is worked
 * out from kept weeks, nothing in here touches a stake, and nobody can gain or
 * lose anything through it. A missed week adds nothing, but never takes height away.
 */
const DAY = 86_400;
const METRES_PER_DAY = 10;

export const PLACES = [
  { name: 'the Eiffel Tower', metres: 330 },
  { name: 'the Burj Khalifa', metres: 828 },
  { name: 'Ben Nevis', metres: 1_345 },
  { name: 'Mount Fuji', metres: 3_776 },
  { name: 'Mount Everest', metres: 8_849 },
] as const;

export interface Climb {
  metres: number;
  flags: number;
  /** The highest place passed so far. */
  passed: (typeof PLACES)[number] | null;
  next: (typeof PLACES)[number] | null;
}

/** Practice rounds of a few minutes are worth nothing. */
function metresPerPeriod(periodSeconds: number): number {
  return Math.floor(periodSeconds / DAY) * METRES_PER_DAY;
}

const keptIn = (promise: PromiseView): number => stakeStates(promise).filter((state) => state === 'kept').length;

export function climbOf(promises: PromiseView[]): Climb {
  const counted = promises.filter((promise) => metresPerPeriod(promise.periodSeconds) > 0);
  const metres = counted.reduce((sum, promise) => sum + keptIn(promise) * metresPerPeriod(promise.periodSeconds), 0);
  return {
    metres,
    flags: counted.reduce((sum, promise) => sum + keptIn(promise), 0),
    passed: [...PLACES].reverse().find((place) => metres >= place.metres) ?? null,
    next: PLACES.find((place) => metres < place.metres) ?? null,
  };
}

/** Kept periods in a row. A period that the judges are still thinking about does not break the row. */
export function streak(states: StakeState[]): { now: number; best: number } {
  let now = 0;
  let best = 0;
  for (const state of states) {
    if (state === 'kept') now += 1;
    if (state === 'missed') now = 0;
    best = Math.max(best, now);
  }
  return { now, best };
}

/** The most repetitions in one set. */
export function bestSet(promises: PromiseView[], exercise: Exercise): number {
  return Math.max(
    0,
    ...promises.filter((promise) => promise.exercise === exercise).flatMap((promise) => promise.evidence.map((e) => e.set?.reps ?? 0))
  );
}

/** Marks the sets that beat every set before them. The first set has nothing to beat. */
export function recordSets(promise: PromiseView): Set<string> {
  const records = new Set<string>();
  let best = 0;
  for (const { id, set } of promise.evidence) {
    if (!set) continue;
    if (best > 0 && set.reps > best) records.add(id);
    best = Math.max(best, set.reps);
  }
  return records;
}

export interface Badge {
  name: string;
  how: string;
  earned: boolean;
}

/** `judged` holds the promises of friends, with the address this browser votes with. */
export function badgesOf(mine: PromiseView[], judged: { promise: PromiseView; address: string }[]): Badge[] {
  const real = mine.filter((promise) => metresPerPeriod(promise.periodSeconds) > 0);
  const rows = real.map(stakeStates);
  const votes = judged.reduce(
    (sum, { promise, address }) =>
      sum + promise.votes.filter((vote) => vote.address.toLowerCase() === address.toLowerCase()).length,
    0
  );
  const overTarget = real.some(
    (promise) =>
      promise.repsTarget !== null &&
      Array.from({ length: promise.periods }, (_, period) => repsIn(promise, period)).some(
        (reps) => reps >= 1.5 * (promise.repsTarget as number)
      )
  );
  return [
    { name: 'First flag', how: 'Keep one week or day.', earned: rows.some((row) => row.includes('kept')) },
    { name: 'Four in a row', how: 'Keep four in a row.', earned: rows.some((row) => streak(row).best >= 4) },
    {
      name: 'Back on your feet',
      how: 'Keep the very next one after a miss.',
      earned: rows.some((row) => row.some((state, i) => state === 'kept' && row[i - 1] === 'missed')),
    },
    {
      name: 'Every single one',
      how: 'Finish a promise of four or more without a miss.',
      earned: rows.some((row) => row.length >= 4 && row.every((state) => state === 'kept')),
    },
    { name: 'And then some', how: 'Do one and a half times the squats or pull-ups you promised.', earned: overTarget },
    { name: 'Good friend', how: 'Vote ten times on the promises of friends.', earned: votes >= 10 },
  ];
}

/** How many finished periods this judge has not voted on, while a vote can still count. */
export function votesWaiting(promise: PromiseView, address: string): number {
  const { chain } = promise;
  if (!chain || chain.settled || (chain.now >= chain.votingEndsAt && chain.outcome !== 'undecided')) return 0;
  const isJudge = promise.friends.some((friend) => friend.address.toLowerCase() === address.toLowerCase());
  if (!isJudge) return 0;
  const majority = majorityOf(promise.friends.length);
  return stakeStates(promise).filter(
    (state, period) =>
      ['open', 'kept', 'missed'].includes(state) &&
      Math.max(chain.tallies[period].kept, chain.tallies[period].missed) < majority &&
      !promise.votes.some((vote) => vote.period === period && vote.address.toLowerCase() === address.toLowerCase())
  ).length;
}
