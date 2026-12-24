import { describe, expect, it, vi } from 'vitest';
import { failureText, headline, majorityOf, stakeStates, timeLeft } from '@/lib/promise/status';
import {
  BURN_ADDRESS,
  finishedPeriods,
  hashGoal,
  sameTerms,
  toContractTerms,
  type PromiseTerms,
} from '@/lib/promise/terms';
import type { ChainView, PromiseView } from '@/lib/promise/types';

const WEEK = 604_800;
const START = 1_800_000_000;
const A = '0x1111111111111111111111111111111111111111';
const B = '0x2222222222222222222222222222222222222222';
const SALT = `0x${'ab'.repeat(32)}` as const;

const terms: PromiseTerms = {
  goalHash: hashGoal('run', SALT),
  periodSeconds: WEEK,
  votingSeconds: 3 * 86_400,
  lockSeconds: 0,
  periods: 4,
  requiredKept: 3,
  failureKind: 'burn',
  failureAddress: null,
};

function view(chain: Partial<ChainView> | null, more: Partial<PromiseView> = {}): PromiseView {
  return {
    ...terms,
    id: 'x',
    ownerName: 'Mina',
    title: 'run',
    exercise: null,
    repsTarget: null,
    github: null,
    stakeWei: '1',
    commitmentId: chain ? '1' : null,
    lockTx: null,
    friends: ([A, B, BURN_ADDRESS] as const).map((address) => ({ address, name: 'F' })),
    votes: [],
    evidence: [],
    owner: null,
    chain: chain && {
      now: START,
      staker: A,
      amountWei: '1',
      startedAt: START,
      settled: false,
      outcome: 'undecided',
      votingEndsAt: START + 4 * WEEK + 3 * 86_400,
      releaseTime: START + 4 * WEEK + 33 * 86_400,
      keptPeriods: 0,
      missedPeriods: 0,
      failureDestination: BURN_ADDRESS,
      tallies: Array.from({ length: 4 }, () => ({ kept: 0, missed: 0 })),
      ...chain,
    },
    ...more,
  };
}

describe('terms', () => {
  it('sends a failed stake where the person chose', () => {
    expect(toContractTerms(terms, A).failureDestination).toBe(BURN_ADDRESS);
    expect(toContractTerms({ ...terms, failureKind: 'lock' }, A).failureDestination).toBe(A);
    expect(toContractTerms({ ...terms, failureKind: 'address', failureAddress: B }, A).failureDestination).toBe(B);
    expect(() => toContractTerms({ ...terms, failureKind: 'address' }, A)).toThrow();
  });

  it('notices any change to what was agreed', () => {
    const agreed = toContractTerms(terms, A);
    expect(sameTerms(agreed, { ...agreed, failureDestination: BURN_ADDRESS.toLowerCase() as typeof BURN_ADDRESS })).toBe(true);
    const changes = [
      { goalHash: hashGoal('run', `0x${'cd'.repeat(32)}`) },
      { failureDestination: A },
      { periodLength: 60 },
      { votingWindow: 60 },
      { lockDuration: 1 },
      { periods: 3 },
      { requiredKept: 1 },
    ] as const;
    for (const change of changes) expect(sameTerms(agreed, { ...agreed, ...change })).toBe(false);
  });

  it('counts a period only when it is completely over', () => {
    expect(finishedPeriods(START - 5, START, WEEK, 4)).toBe(0);
    expect(finishedPeriods(START + WEEK - 1, START, WEEK, 4)).toBe(0);
    expect(finishedPeriods(START + WEEK, START, WEEK, 4)).toBe(1);
    expect(finishedPeriods(START + 99 * WEEK, START, WEEK, 4)).toBe(4);
  });
});

describe('what the page says', () => {
  it('needs more than half of all judges', () => {
    expect([1, 2, 3, 4, 9].map(majorityOf)).toEqual([1, 2, 2, 3, 5]);
  });

  it('raises a flag only when the judges decided', () => {
    const tallies = [
      { kept: 2, missed: 0 },
      { kept: 0, missed: 2 },
      { kept: 1, missed: 1 },
      { kept: 0, missed: 0 },
    ];
    expect(stakeStates(view({ now: START + 3 * WEEK, tallies }))).toEqual(['kept', 'missed', 'open', 'now']);
    expect(stakeStates(view(null))).toEqual(['ahead', 'ahead', 'ahead', 'ahead']);
  });

  it('describes every stage', () => {
    const after = START + 4 * WEEK;
    expect(headline(view(null))).toBe('Not locked yet');
    expect(headline(view({}))).toBe('This is week 1 of 4. It ends in 7 days.');
    expect(headline(view({ now: after }))).toMatch(/Judges can still vote for 3 days/);
    expect(headline(view({ now: after + 4 * 86_400 }))).toMatch(/the stake goes back in 29 days/);
    expect(headline(view({ now: after + 40 * 86_400 }))).toMatch(/can be paid out now/);
    expect(headline(view({ settled: true, outcome: 'kept' }))).toMatch(/whole stake went back/);
    expect(headline(view({ settled: true, outcome: 'undecided' }))).toMatch(/not enough votes/);
    expect(headline(view({ settled: true, outcome: 'broken' }))).toMatch(/burned/);
    expect(headline(view({ settled: true, outcome: 'broken' }, { failureKind: 'lock' }))).toMatch(/stake is back/);
    expect(headline(view({ settled: true, outcome: 'broken' }, { failureKind: 'address' }))).toMatch(/chosen at the start/);
    const locked = { now: after + 4 * 86_400, outcome: 'broken', releaseTime: after + 90 * 86_400 } as const;
    expect(headline(view(locked, { failureKind: 'lock' }))).toMatch(/stays locked for 86 days/);
  });

  it('writes times and failures in words', () => {
    expect([10, 60, 7_200, 86_400].map(timeLeft)).toEqual(['less than a minute', '1 minute', '2 hours', '1 day']);
    expect(failureText({ failureKind: 'lock', failureAddress: null, lockSeconds: 90 * 86_400 })).toMatch(/90 more days/);
    expect(failureText({ failureKind: 'address', failureAddress: B, lockSeconds: 0 })).toContain(B);
  });
});

describe('networks', () => {
  it('refuses to run on a main network', async () => {
    vi.resetModules();
    vi.stubEnv('NEXT_PUBLIC_CHAIN_ID', '8453');
    const { getChain } = await import('@/lib/promise/config');
    expect(getChain).toThrow(/test networks only/);
  });

  it('keeps the demo tools off every shared network', async () => {
    vi.resetModules();
    vi.stubEnv('NEXT_PUBLIC_CHAIN_ID', '84532');
    vi.stubEnv('NEXT_PUBLIC_DEMO', '1');
    expect((await import('@/lib/promise/config')).IS_DEMO).toBe(false);
  });
});
