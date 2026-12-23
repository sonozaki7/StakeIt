import { getContractAddress, getChain } from './config';

/** What a friend signs. It must match VOTE_TYPEHASH in the contract. */
export interface VoteMessage {
  commitmentId: bigint;
  period: number;
  kept: boolean;
  revision: bigint;
}

export const VOTE_TYPES = {
  Vote: [
    { name: 'commitmentId', type: 'uint256' },
    { name: 'period', type: 'uint8' },
    { name: 'kept', type: 'bool' },
    { name: 'revision', type: 'uint64' },
  ],
} as const;

export function voteTypedData(message: VoteMessage) {
  return {
    domain: { name: 'StakeIt', version: '1', chainId: getChain().id, verifyingContract: getContractAddress() },
    types: VOTE_TYPES,
    primaryType: 'Vote',
    message,
  } as const;
}

/** Signed when joining, to prove that the friend's browser holds the key. */
export function joinMessage(promiseId: string, name: string): string {
  return `I will judge this StakeIt promise honestly.\n\nPromise: ${promiseId}\nName: ${name}`;
}
