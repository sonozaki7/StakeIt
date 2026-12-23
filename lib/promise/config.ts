import { defineChain, getAddress, type Address, type Chain } from 'viem';
import { baseSepolia, foundry } from 'viem/chains';

// Test networks only. The contract is not audited, so there is no mainnet here.
const CHAINS: Record<number, Chain> = {
  [foundry.id]: defineChain({ ...foundry, name: 'Local demo chain' }),
  [baseSepolia.id]: baseSepolia,
};

export const CHAIN_ID = Number(process.env.NEXT_PUBLIC_CHAIN_ID || baseSepolia.id);

export function getChain(): Chain {
  const chain = CHAINS[CHAIN_ID];
  if (!chain) throw new Error(`Chain ${CHAIN_ID} is not supported. StakeIt runs on test networks only.`);
  return chain;
}

/** True only for the local demo, where the clock can be moved and a test wallet is built in. */
export const IS_DEMO = process.env.NEXT_PUBLIC_DEMO === '1' && CHAIN_ID === foundry.id;

export function getContractAddress(): Address {
  const value = process.env.NEXT_PUBLIC_STAKEIT_ADDRESS;
  if (!value) throw new Error('NEXT_PUBLIC_STAKEIT_ADDRESS is not set');
  return getAddress(value);
}

export const PUBLIC_RPC_URL = process.env.NEXT_PUBLIC_RPC_URL || undefined;
export const MAX_FRIENDS = 9;

export function explorerTx(hash: string): string | null {
  const explorer = getChain().blockExplorers?.default.url;
  return explorer ? `${explorer}/tx/${hash}` : null;
}
