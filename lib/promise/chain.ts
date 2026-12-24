import 'server-only';
import {
  createPublicClient,
  createWalletClient,
  http,
  parseEventLogs,
  type Account,
  type Address,
  type Hex,
  type PublicClient,
  type WalletClient,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { stakeItAbi } from './abi';
import { getChain, getContractAddress, PUBLIC_RPC_URL } from './config';
import { prepareSettle } from './settle';
import type { ContractTerms } from './terms';

const transport = () =>
  http(process.env.RPC_URL || PUBLIC_RPC_URL, {
    batch: true,
    // Never let Next.js cache these: old answers would hide new votes and payouts.
    fetchOptions: { cache: 'no-store' },
  });

let publicClient: PublicClient | undefined;
export function getPublicClient(): PublicClient {
  publicClient ??= createPublicClient({ chain: getChain(), transport: transport(), pollingInterval: 1_000 }) as PublicClient;
  return publicClient;
}

/**
 * Pays the network fee for delivering votes and payouts. This account has no
 * special rights in the contract: it can only do what anyone else can.
 *
 * It sends one transaction at a time (see claimRelayer), and asks the network for
 * each number. A local counter would leave a gap, and block everything after it,
 * if a transaction was never sent.
 */
export function getRelayer(): WalletClient | null {
  const key = process.env.RELAYER_PRIVATE_KEY;
  if (!key) return null;
  const account = privateKeyToAccount(key as Hex);
  return createWalletClient({ account, chain: getChain(), transport: transport() });
}

const contract = () => ({ address: getContractAddress(), abi: stakeItAbi }) as const;

export type Outcome = 'undecided' | 'kept' | 'broken';
const OUTCOMES: Outcome[] = ['undecided', 'kept', 'broken'];

export interface OnChain {
  now: number;
  staker: Address;
  amountWei: bigint;
  startedAt: number;
  settled: boolean;
  outcome: Outcome;
  votingEndsAt: number;
  releaseTime: number;
  keptPeriods: number;
  missedPeriods: number;
  terms: ContractTerms;
  tallies: { kept: number; missed: number }[];
}

export async function readCommitment(id: bigint): Promise<OnChain> {
  const client = getPublicClient();
  const call = { ...contract(), args: [id] } as const;
  const [block, c, outcome, votingEndsAt, releaseTime] = await Promise.all([
    client.getBlock(),
    client.readContract({ ...call, functionName: 'getCommitment' }),
    client.readContract({ ...call, functionName: 'outcome' }),
    client.readContract({ ...call, functionName: 'votingEndsAt' }),
    client.readContract({ ...call, functionName: 'releaseTime' }),
  ]);
  const tallies = await Promise.all(
    Array.from({ length: c.terms.periods }, (_, period) =>
      client.readContract({ ...contract(), functionName: 'tallies', args: [id, period] })
    )
  );

  return {
    now: Number(block.timestamp),
    staker: c.staker,
    amountWei: c.amount,
    startedAt: Number(c.startedAt),
    settled: c.settled,
    outcome: OUTCOMES[outcome],
    votingEndsAt: Number(votingEndsAt),
    releaseTime: Number(releaseTime),
    keptPeriods: c.keptPeriods,
    missedPeriods: c.missedPeriods,
    terms: c.terms,
    tallies: tallies.map(([kept, missed]) => ({ kept, missed })),
  };
}

export async function readMaxStake(): Promise<bigint> {
  return getPublicClient().readContract({ ...contract(), functionName: 'maxStake' });
}

export async function readReferees(id: bigint): Promise<readonly Address[]> {
  return getPublicClient().readContract({ ...contract(), functionName: 'getReferees', args: [id] });
}

/** The revision already on chain for a vote, or 0. */
export async function readRevision(id: bigint, period: number, referee: Address): Promise<bigint> {
  const [revision] = await getPublicClient().readContract({
    ...contract(),
    functionName: 'ballots',
    args: [id, period, referee],
  });
  return revision;
}

/** Finds the commitment that a transaction created in our contract. */
export async function findCommitment(hash: Hex, goalHash: Hex): Promise<bigint | null> {
  const receipt = await getPublicClient().waitForTransactionReceipt({ hash, timeout: 60_000 });
  if (receipt.status !== 'success') return null;
  const ours = receipt.logs.filter((log) => log.address.toLowerCase() === getContractAddress().toLowerCase());
  const event = parseEventLogs({ abi: stakeItAbi, eventName: 'Committed', logs: ours }).find(
    (log) => log.args.goalHash.toLowerCase() === goalHash.toLowerCase()
  );
  return event?.args.id ?? null;
}

export interface DeliverableVote {
  referee: Address;
  commitmentId: bigint;
  period: number;
  kept: boolean;
  revision: bigint;
  signature: Hex;
}

/** Simulates first, so a call that would fail costs nothing. */
export async function relayVotes(relayer: WalletClient, votes: DeliverableVote[]): Promise<Hex> {
  const { request } = await getPublicClient().simulateContract({
    ...contract(),
    functionName: 'submitVotes',
    args: [votes],
    account: relayer.account,
  });
  return relayer.writeContract(request);
}

export async function relaySettle(relayer: WalletClient, id: bigint): Promise<Hex> {
  const request = await prepareSettle(getPublicClient(), getContractAddress(), relayer.account as Account, id);
  return relayer.writeContract(request as Parameters<WalletClient['writeContract']>[0]);
}
