import { BaseError, ContractFunctionRevertedError, type Account, type Address, type PublicClient } from 'viem';
import { stakeItAbi } from './abi';

/** The name of the contract's reason for refusing a call, or null if something else went wrong. */
export function refusal(error: unknown): string | null {
  const revert = error instanceof BaseError ? error.walk((e) => e instanceof ContractFunctionRevertedError) : null;
  return revert instanceof ContractFunctionRevertedError ? revert.data?.errorName ?? 'unknown' : null;
}

const NEVER_ACCEPTED = ['BadSignature', 'NotAReferee', 'InvalidTerms', 'UnknownCommitment'];

/**
 * True only if the contract will never accept this vote. Anything else, such as a
 * network problem, must stop what we are doing: a payout now could ignore a good vote.
 */
export const isHopelessVote = (error: unknown): boolean => NEVER_ACCEPTED.includes(refusal(error) ?? '');

/**
 * Prepares the payout. If the chosen address refuses the stake, this prepares
 * the way out instead, which the contract allows 180 days after voting closes.
 */
export async function prepareSettle(client: PublicClient, address: Address, account: Account, id: bigint) {
  const call = { address, abi: stakeItAbi, args: [id], account } as const;
  try {
    return (await client.simulateContract({ ...call, functionName: 'settle' })).request;
  } catch (error) {
    if (refusal(error) !== 'PaymentFailed') throw error;
    const other = await client.simulateContract({ ...call, functionName: 'settleUnpayable' }).catch(() => null);
    if (!other) throw error;
    return other.request;
  }
}
