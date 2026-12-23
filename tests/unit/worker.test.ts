import { BaseError, ContractFunctionRevertedError, type WalletClient } from 'viem';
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
const refused = new BaseError('refused', {
  cause: new ContractFunctionRevertedError({ abi: stakeItAbi, functionName: 'submitVotes' }),
});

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

  it('also waits when only one of them did not', async () => {
    store.listVotes.mockResolvedValue([vote('a'), vote('b')]);
    chain.relayVotes.mockImplementation(async (_relayer, votes) => {
      if (votes.some((v: { referee: string }) => v.referee === 'a')) throw refused;
      return '0xvotes';
    });
    await runWorker();
    expect(chain.relayVotes.mock.calls.map(([, votes]) => votes.length)).toEqual([2, 1, 1]);
    expect(chain.relaySettle).not.toHaveBeenCalled();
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
