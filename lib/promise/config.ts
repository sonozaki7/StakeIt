import { defineChain, getAddress, type Address, type Chain } from 'viem';

const LOCAL = 31337;
const BASE_SEPOLIA = 84532;

// Test networks only. The contract is not audited, so there is no mainnet here.
const CHAINS: Record<number, Chain> = {
  [LOCAL]: defineChain({
    id: LOCAL,
    name: 'Local demo chain',
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: { default: { http: ['http://127.0.0.1:8545'] } },
    testnet: true,
  }),
  [BASE_SEPOLIA]: defineChain({
    id: BASE_SEPOLIA,
    name: 'Base Sepolia',
    nativeCurrency: { name: 'Sepolia Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: { default: { http: ['https://sepolia.base.org'] } },
    blockExplorers: { default: { name: 'Basescan', url: 'https://sepolia.basescan.org' } },
    testnet: true,
  }),
};

export const CHAIN_ID = Number(process.env.NEXT_PUBLIC_CHAIN_ID || BASE_SEPOLIA);

export function getChain(): Chain {
  const chain = CHAINS[CHAIN_ID];
  if (!chain) throw new Error(`Chain ${CHAIN_ID} is not supported. StakeIt runs on test networks only.`);
  return chain;
}

/** True only for the local demo, where the clock can be moved and a test wallet is built in. */
export const IS_DEMO = process.env.NEXT_PUBLIC_DEMO === '1' && CHAIN_ID === LOCAL;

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
