import { BaseError, ContractFunctionRevertedError, encodeErrorResult } from 'viem';
import { beforeEach, expect, it, vi } from 'vitest';

const reader = vi.hoisted(() => ({ simulateContract: vi.fn(), waitForTransactionReceipt: vi.fn() }));
vi.mock('viem', async (original) => ({ ...(await original<typeof import('viem')>()), createPublicClient: () => reader }));

import { stakeItAbi } from '@/lib/promise/abi';
import type { PromiseView } from '@/lib/promise/types';
import { connectWallet, deliverVotes } from '@/lib/promise/wallet';

const writeContract = vi.fn();
const wallet = { account: {}, writeContract } as unknown as Awaited<ReturnType<typeof connectWallet>>;
const promise = (count: number): PromiseView =>
  ({
    commitmentId: '1',
    votes: Array.from({ length: count }, (_, i) => ({ period: 0, address: String(i), kept: true, revision: '5', signature: '0x', delivered: i === 0 })),
  }) as unknown as PromiseView;

const refused = (errorName?: 'BadSignature'): BaseError =>
  new BaseError('refused', {
    cause: new ContractFunctionRevertedError({
      abi: stakeItAbi,
      data: errorName && encodeErrorResult({ abi: stakeItAbi, errorName }),
      functionName: 'submitVotes',
    }),
  });
const refuse = (bad: string, error: Error): void => {
  reader.simulateContract.mockImplementation(async ({ args: [votes] }) => {
    if (votes.some((vote: { referee: string }) => vote.referee === bad)) throw error;
    return { request: votes.map((vote: { referee: string }) => vote.referee) };
  });
};

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_STAKEIT_ADDRESS', `0x${'11'.repeat(20)}`);
  for (const mock of [reader.simulateContract, reader.waitForTransactionReceipt, writeContract]) mock.mockReset();
  reader.waitForTransactionReceipt.mockResolvedValue({ status: 'success' });
});

it('sends the votes that are missing on the contract, at most 40 at a time', async () => {
  refuse('nobody', new Error());
  await deliverVotes(wallet, promise(101));
  expect(writeContract.mock.calls.map(([votes]) => votes.length)).toEqual([40, 40, 20]);
});

it('leaves out only a vote that the contract can never accept', async () => {
  refuse('2', refused('BadSignature'));
  await deliverVotes(wallet, promise(4));
  expect(writeContract.mock.calls).toEqual([[['1', '3']]]);
});

it('stops with an error on any other problem, so that no payout follows', async () => {
  for (const error of [refused(), new Error('network down')]) {
    refuse('2', error);
    await expect(deliverVotes(wallet, promise(4))).rejects.toBe(error);
  }
  expect(writeContract).not.toHaveBeenCalled();
});
