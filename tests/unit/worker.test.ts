import { BaseError, ContractFunctionRevertedError, encodeErrorResult, parseAbi, type WalletClient } from 'viem';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const chain = vi.hoisted(() => ({
  getRelayer: vi.fn(),
  readCommitment: vi.fn(),
  readRevision: vi.fn(),
  relaySettle: vi.fn(),
  relayVotes: vi.fn(),
  waitForTransactionReceipt: vi.fn(),
}));
vi.mock('@/lib/promise/chain', () => ({ ...chain, getPublicClient: () => chain }));
const store = vi.hoisted(() => ({
  claimRelayer: vi.fn(),
  listNewInvites: vi.fn(),
  listOpenPromises: vi.fn(),
  listVotes: vi.fn(),
  markChecked: vi.fn(),
  markSettled: vi.fn(),
}));
vi.mock('@/lib/promise/store', () => store);
const telegram = vi.hoisted(() => ({
  announceInvite: vi.fn(),
  announceLocked: vi.fn(),
  announceSettled: vi.fn(),
  askForVotes: vi.fn(),
}));
vi.mock('@/lib/promise/telegram', () => telegram);

import { stakeItAbi } from '@/lib/promise/abi';
import type { PromiseRow, VoteRow } from '@/lib/promise/store';
import { deliverNow, runWorker } from '@/lib/promise/worker';

const DAY = 86_400;
const row = { id: 'p1', commitment_id: 7, period_seconds: 7 * DAY, periods: 1 } as PromiseRow;
const vote = (address: string, revision = 5): VoteRow =>
  ({ promise_id: 'p1', period: 0, address, kept: true, revision, signature: '0x' }) as VoteRow;
const END = 10 * DAY;
const state = (more: object = {}): object => ({
  now: END + 31 * DAY,
  startedAt: 0,
  settled: false,
  outcome: 'undecided',
  votingEndsAt: END,
  releaseTime: END + 30 * DAY,
  ...more,
});
const refusedWith = (data?: `0x${string}`): BaseError =>
  new BaseError('refused', {
    cause: new ContractFunctionRevertedError({ abi: stakeItAbi, data, functionName: 'submitVotes' }),
  });
const badSignature = refusedWith(encodeErrorResult({ abi: stakeItAbi, errorName: 'BadSignature' }));
const refuse =
  (bad: string, error: Error) =>
  async (_relayer: unknown, votes: { referee: string }[]): Promise<string> => {
    if (votes.some((v) => v.referee === bad)) throw error;
    return '0xvotes';
  };
const sizes = (): number[] => chain.relayVotes.mock.calls.map(([, votes]) => votes.length);

beforeEach(() => {
  for (const mock of [chain, store, telegram].flatMap((m) => Object.values(m))) mock.mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  chain.getRelayer.mockReturnValue({});
  chain.readRevision.mockResolvedValue(0n);
  chain.relayVotes.mockResolvedValue('0xvotes');
  chain.relaySettle.mockResolvedValue('0xsettle');
  chain.waitForTransactionReceipt.mockResolvedValue({ status: 'success' });
  chain.readCommitment.mockResolvedValue(state());
  store.claimRelayer.mockResolvedValue(true);
  store.listNewInvites.mockResolvedValue([]);
  store.listOpenPromises.mockResolvedValue([row]);
  store.listVotes.mockResolvedValue([]);
  telegram.announceSettled.mockResolvedValue(true);
});

describe('payout', () => {
  it('waits when saved votes did not reach the contract', async () => {
    store.listVotes.mockResolvedValue([vote('a'), vote('b')]);
    chain.relayVotes.mockRejectedValue(new Error('network down'));
    expect(await runWorker()).toMatchObject({ failed: 1, settled: 0 });
    expect(chain.relaySettle).not.toHaveBeenCalled();
  });

  it('also waits when one vote failed for a reason we do not know', async () => {
    store.listVotes.mockResolvedValue([vote('a'), vote('b')]);
    const text = encodeErrorResult({ abi: parseAbi(['error Error(string)']), args: ['node trouble'] });
    for (const reason of [refusedWith(), refusedWith(text)]) {
      chain.relayVotes.mockReset().mockImplementation(refuse('b', reason));
      expect(await runWorker()).toMatchObject({ failed: 1 });
      expect(sizes()).toEqual([2, 1, 1]);
    }
    expect(chain.relaySettle).not.toHaveBeenCalled();
  });

  it('is not blocked by a vote that the contract will never accept', async () => {
    store.listVotes.mockResolvedValue(['a', 'b', 'c', 'd'].map((name) => vote(name)));
    chain.relayVotes.mockImplementation(refuse('c', badSignature));
    expect(await runWorker()).toMatchObject({ failed: 0, votesDelivered: 3 });
    expect(chain.relaySettle).toHaveBeenCalledOnce();
  });

  it('is not blocked by a mountain of votes', async () => {
    store.listVotes.mockResolvedValue(Array.from({ length: 468 }, (_, i) => vote(String(i))));
    expect(await runWorker()).toMatchObject({ failed: 0, votesDelivered: 468 });
    expect(Math.max(...sizes())).toBeLessThanOrEqual(40);
    expect(chain.relaySettle).toHaveBeenCalledOnce();
  });

  it('goes ahead when there is nothing left to deliver', async () => {
    chain.readCommitment.mockResolvedValueOnce(state()).mockResolvedValue(state({ settled: true }));
    expect(await runWorker()).toMatchObject({ settled: 1, failed: 0 });
    expect(chain.relaySettle).toHaveBeenCalledOnce();
  });
});

it('never sends votes twice because the first transaction is slow', async () => {
  store.listVotes.mockResolvedValue([vote('a'), vote('b')]);
  chain.waitForTransactionReceipt.mockRejectedValue(new Error('timeout'));
  await runWorker();
  expect(chain.relayVotes).toHaveBeenCalledOnce();
});

it('tells the group the result again later, but not forever', async () => {
  telegram.announceSettled.mockResolvedValue(false);
  chain.readCommitment.mockResolvedValue(state({ settled: true, now: END + 30 * DAY + 60 }));
  await runWorker();
  expect(store.markSettled).not.toHaveBeenCalled();
  chain.readCommitment.mockResolvedValue(state({ settled: true, now: END + 32 * DAY }));
  await runWorker();
  expect(store.markSettled).toHaveBeenCalledOnce();
});

it('tries the invitation and the lock message again on every run', async () => {
  const waiting = { id: 'p2' };
  store.listNewInvites.mockResolvedValue([waiting]);
  await runWorker();
  expect(telegram.announceInvite).toHaveBeenCalledWith(waiting);
  expect(telegram.announceLocked).toHaveBeenCalledWith(row);
});

describe('one at a time', () => {
  it('does nothing while another worker is running', async () => {
    store.claimRelayer.mockResolvedValue(false);
    expect(await runWorker()).toMatchObject({ checked: 0 });
    expect(store.listOpenPromises).not.toHaveBeenCalled();
  });

  it('stops before the next transaction when it loses its turn', async () => {
    store.listVotes.mockResolvedValue(Array.from({ length: 100 }, (_, i) => vote(String(i))));
    // The start, this promise and the first 40 votes. Then a late vote wants to go first.
    store.claimRelayer.mockResolvedValue(false);
    for (let i = 0; i < 3; i++) store.claimRelayer.mockResolvedValueOnce(true);
    expect(await runWorker()).toMatchObject({ checked: 1, failed: 0, settled: 0 });
    expect(sizes()).toEqual([40]);
    expect(chain.relaySettle).not.toHaveBeenCalled();
  });

  it('lets go when it is done, even after an error', async () => {
    store.listOpenPromises.mockRejectedValue(new Error('database down'));
    await expect(runWorker()).rejects.toThrow('database down');
    const [holder] = store.claimRelayer.mock.calls[0];
    expect(store.claimRelayer).toHaveBeenLastCalledWith(holder, 0);
  });

  it('reports a late vote as arrived only if the contract has it', async () => {
    const late = vote('a');
    store.listVotes.mockResolvedValue([late]);
    chain.readCommitment.mockResolvedValue(state({ now: END - 60 }));
    expect(await deliverNow({} as WalletClient, row, late)).toBe(false);
    chain.readRevision.mockResolvedValueOnce(0n).mockResolvedValue(5n);
    expect(await deliverNow({} as WalletClient, row, late)).toBe(true);
  });
});
