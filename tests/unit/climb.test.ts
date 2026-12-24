import { describe, expect, it } from 'vitest';
import { badgesOf, bestSet, climbOf, recordSets, streak, votesWaiting } from '@/lib/promise/climb';
import type { PromiseView } from '@/lib/promise/types';

const DAY = 86_400;
const WEEK = 7 * DAY;
const JUDGES = ['0xAa', '0xBb', '0xCc'] as const;
type Result = 'kept' | 'missed' | 'open';

/** A promise whose first periods are over, with these results. */
function past(results: Result[], more: Partial<PromiseView> = {}): PromiseView {
  const periodSeconds = more.periodSeconds ?? WEEK;
  const periods = more.periods ?? Math.max(1, results.length);
  const end = periods * periodSeconds;
  return {
    id: 'x', ownerName: 'Mina', title: 'run', exercise: null, repsTarget: null, github: null, goalHash: '0x', periodSeconds,
    votingSeconds: 3 * DAY, lockSeconds: 0, periods, requiredKept: 1, failureKind: 'burn', failureAddress: null, stakeWei: '1',
    commitmentId: '1', lockTx: null, friends: JUDGES.map((address) => ({ address, name: 'F' })), votes: [], evidence: [], owner: null,
    chain: {
      now: results.length * periodSeconds, staker: '0x', amountWei: '1', startedAt: 0, settled: false, outcome: 'undecided',
      votingEndsAt: end + 3 * DAY, releaseTime: end + 33 * DAY, keptPeriods: 0, missedPeriods: 0, failureDestination: '0x',
      tallies: Array.from({ length: periods }, (_, i) => ({
        kept: results[i] === 'kept' ? 2 : 0,
        missed: results[i] === 'missed' ? 2 : 0,
      })),
    },
    ...more,
  };
}
const set = (id: string, reps: number, period = 0): PromiseView['evidence'][number] => ({
  id, period, note: '', photoUrl: null, set: { reps, seconds: 60, clipUrl: null }, createdAt: '',
});
const earned = (...args: Parameters<typeof badgesOf>): string[] =>
  badgesOf(...args).filter((badge) => badge.earned).map((badge) => badge.name);

describe('the climb', () => {
  it('is 10 m for every day of a kept promise', () => {
    expect(climbOf([past(['kept', 'missed', 'kept'])])).toMatchObject({ metres: 140, flags: 2 });
    expect(climbOf([past(['kept', 'kept'], { periodSeconds: DAY })])).toMatchObject({ metres: 20, flags: 2 });
    expect(climbOf([])).toMatchObject({ metres: 0, passed: null, next: { name: 'the Eiffel Tower' } });
  });

  it('gives nothing for practice rounds, or while the judges have not decided', () => {
    expect(climbOf([past(['kept', 'kept'], { periodSeconds: 120 }), past(['open'])]).metres).toBe(0);
  });

  it('never goes down when a week is missed', () => {
    const before = climbOf([past(['kept', 'kept'], { periods: 4 })]).metres;
    expect(climbOf([past(['kept', 'kept', 'missed'], { periods: 4 })]).metres).toBe(before);
  });

  it('knows the places on the way, and has an end', () => {
    expect(climbOf([past(Array(52).fill('kept'))])).toMatchObject({ metres: 3_640, passed: { name: 'Ben Nevis' }, next: { name: 'Mount Fuji' } });
    expect(climbOf([past(Array(52).fill('kept')), past(Array(52).fill('kept')), past(Array(52).fill('kept'))])).toMatchObject({
      passed: { name: 'Mount Everest' },
      next: null,
    });
  });
});

describe('rows and records', () => {
  it('counts kept weeks in a row', () => {
    expect(streak(['kept', 'kept', 'missed', 'kept'])).toEqual({ now: 1, best: 2 });
    expect(streak(['kept', 'kept', 'open', 'now', 'ahead'])).toEqual({ now: 2, best: 2 });
    expect(streak(['kept', 'missed'])).toEqual({ now: 0, best: 1 });
  });

  it('marks a set that beats all before it, but not the first', () => {
    const promise = past(['kept'], { exercise: 'squat', repsTarget: 50, evidence: [set('a', 20), set('b', 20), set('c', 25), set('d', 22)] });
    expect([...recordSets(promise)]).toEqual(['c']);
    expect(bestSet([promise], 'squat')).toBe(25);
    expect(bestSet([promise], 'pullup')).toBe(0);
  });
});

describe('badges', () => {
  it('starts empty', () => {
    expect(earned([], [])).toEqual([]);
    expect(earned([past(['missed', 'open'])], [])).toEqual([]);
  });

  it('are earned by keeping promises', () => {
    expect(earned([past(['kept', 'kept', 'kept', 'kept'])], [])).toEqual(['First flag', 'Four in a row', 'Every single one']);
    expect(earned([past(['kept', 'missed', 'kept'])], [])).toEqual(['First flag', 'Back on your feet']);
    expect(earned([past(['kept', 'kept', 'kept', 'kept'], { periodSeconds: 120 })], [])).toEqual([]);
  });

  it('see extra repetitions, over all sets of a week', () => {
    const more = { exercise: 'squat', repsTarget: 50 } as const;
    expect(earned([past(['open'], { ...more, evidence: [set('a', 40), set('b', 35)] })], [])).toEqual(['And then some']);
    expect(earned([past(['open', 'open'], { ...more, evidence: [set('a', 40), set('b', 35, 1)] })], [])).toEqual([]);
  });

  it('thank judges for voting, whatever they vote', () => {
    const vote = (period: number, address: string) => ({ period, address, kept: period % 2 === 0, revision: '1', signature: '0x', delivered: true });
    const votes = Array.from({ length: 10 }, (_, i) => vote(i, '0xaa')) as PromiseView['votes'];
    const promise = past(Array(10).fill('open'), { votes });
    expect(earned([], [{ promise, address: '0xAA' }])).toEqual(['Good friend']);
    expect(earned([], [{ promise, address: '0xBb' }])).toEqual([]);
  });
});

describe('votes that friends wait for', () => {
  it('counts finished weeks without a decision or a vote from this judge', () => {
    const promise = past(['kept', 'open', 'open'], {
      periods: 4,
      votes: [{ period: 1, address: '0xaa', kept: true, revision: '1', signature: '0x', delivered: true }],
    });
    expect(votesWaiting(promise, '0xAa')).toBe(1);
    expect(votesWaiting(promise, '0xBb')).toBe(2);
    expect(votesWaiting(promise, '0xStranger')).toBe(0);
    expect(votesWaiting({ ...promise, chain: null }, '0xBb')).toBe(0);
  });

  it('is nothing once a missed promise is decided and voting is closed', () => {
    const promise = past(['open']);
    const chain = { ...(promise.chain as NonNullable<PromiseView['chain']>), now: 99 * WEEK };
    expect(votesWaiting({ ...promise, chain: { ...chain, outcome: 'broken' } }, '0xAa')).toBe(0);
    expect(votesWaiting({ ...promise, chain: { ...chain, outcome: 'undecided' } }, '0xAa')).toBe(1);
  });
});
