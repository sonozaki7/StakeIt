import {
  createPublicClient,
  createWalletClient,
  custom,
  http,
  UserRejectedRequestError,
  BaseError,
  InsufficientFundsError,
  type Account,
  type Address,
  type Chain,
  type EIP1193Provider,
  type Hex,
  type Transport,
  type WalletClient,
} from 'viem';
import { mnemonicToAccount } from 'viem/accounts';
import { stakeItAbi } from './abi';
import { getChain, getContractAddress, IS_DEMO, PUBLIC_RPC_URL } from './config';
import { isHopelessVote, prepareSettle, refusal } from './settle';
import type { ContractTerms } from './terms';
import type { PromiseView } from './types';

declare global {
  interface Window {
    ethereum?: EIP1193Provider;
  }
}

type Wallet = WalletClient<Transport, Chain, Account>;

/** Asks the browser wallet to connect. The local demo has a built-in test wallet instead. */
export async function connectWallet(): Promise<Wallet> {
  const chain = getChain();
  if (IS_DEMO) {
    // Foundry's public test phrase. Everyone knows it, so it must never hold real coins.
    const account = mnemonicToAccount('test test test test test test test test test test test junk', { addressIndex: 3 });
    return createWalletClient({ account, chain, transport: http(PUBLIC_RPC_URL) });
  }

  const provider = window.ethereum;
  if (!provider) throw new Error('You need a browser wallet, such as MetaMask, to do this.');
  const [address] = await createWalletClient({ chain, transport: custom(provider) }).requestAddresses();
  const wallet = createWalletClient({ account: address, chain, transport: custom(provider) });
  if ((await wallet.getChainId()) !== chain.id) {
    try {
      await wallet.switchChain({ id: chain.id });
    } catch (error) {
      if (error instanceof UserRejectedRequestError) throw error;
      await wallet.addChain({ chain });
      await wallet.switchChain({ id: chain.id });
    }
  }
  return wallet as Wallet;
}

const reader = () => createPublicClient({ chain: getChain(), transport: http(PUBLIC_RPC_URL) });

async function confirm(hash: Hex): Promise<Hex> {
  const receipt = await reader().waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') throw new Error('The network refused the transaction. Nothing changed.');
  return hash;
}

const contract = () => ({ address: getContractAddress(), abi: stakeItAbi }) as const;

/** Sends the stake to the contract. `onSent` gets the transaction before it is confirmed. */
export async function lockStake(
  wallet: Wallet,
  terms: ContractTerms,
  judges: Address[],
  stakeWei: bigint,
  onSent: (tx: Hex) => void
): Promise<Hex> {
  const { request } = await reader().simulateContract({
    ...contract(),
    functionName: 'commit',
    args: [terms, judges],
    value: stakeWei,
    account: wallet.account,
  });
  const hash = await wallet.writeContract(request);
  onSent(hash);
  return confirm(hash);
}

const VOTES_PER_TRANSACTION = 40;

/** Sends all votes that the contract does not have yet. Only votes that it can never accept are left out. */
export async function deliverVotes(wallet: Wallet, promise: PromiseView): Promise<void> {
  const votes = promise.votes
    .filter((vote) => !vote.delivered)
    .map((vote) => ({
      referee: vote.address,
      commitmentId: BigInt(promise.commitmentId as string),
      period: vote.period,
      kept: vote.kept,
      revision: BigInt(vote.revision),
      signature: vote.signature,
    }));
  const prepare = async (batch: typeof votes) =>
    (
      await reader().simulateContract({
        ...contract(),
        functionName: 'submitVotes',
        args: [batch],
        account: wallet.account,
      })
    ).request;

  for (let i = 0; i < votes.length; i += VOTES_PER_TRANSACTION) {
    let batch = votes.slice(i, i + VOTES_PER_TRANSACTION);
    try {
      await prepare(batch);
    } catch (error) {
      if (!refusal(error)) throw error;
      const hopeless = await Promise.all(
        batch.map((vote) =>
          prepare([vote]).then(
            () => false,
            (voteError) => {
              if (isHopelessVote(voteError)) return true;
              throw voteError;
            }
          )
        )
      );
      batch = batch.filter((_, n) => !hopeless[n]);
    }
    if (batch.length > 0) await confirm(await wallet.writeContract(await prepare(batch)));
  }
}

export async function settle(wallet: Wallet, commitmentId: string): Promise<Hex> {
  const request = await prepareSettle(reader(), getContractAddress(), wallet.account, BigInt(commitmentId));
  return confirm(await wallet.writeContract(request as Parameters<Wallet['writeContract']>[0]));
}

const REASONS: Record<string, string> = {
  InvalidStake: 'This stake is larger than the contract allows.',
  InvalidDestination: 'The stake cannot go to that address.',
  InvalidReferee: 'A judge cannot be you, or the address that gets the stake.',
  AlreadySettled: 'This promise is already paid out.',
  TooEarly: 'It is too early for that.',
  VotingClosed: 'Voting is closed.',
  PaymentFailed: 'The receiving address refused the payment. If it still does 180 days after voting closed, a stake that was lost can be burned.',
  InvalidTerms: 'The contract does not allow these terms.',
  BadSignature: 'One of the votes has a signature that does not match.',
  NotAReferee: 'One of the votes is not from a judge.',
  PeriodNotOver: 'One of the votes is too early.',
  RevisionInFuture: 'One of the votes comes from a device with the wrong date.',
  NotEnoughGas: 'Your wallet offered too little gas. Raise the gas limit to 6 million and try again.',
};

/** Turns wallet and contract errors into something a person can act on. */
export function explainError(error: unknown): string {
  if (error instanceof BaseError) {
    if (error.walk((e) => e instanceof UserRejectedRequestError)) return 'You cancelled it in your wallet.';
    if (error.walk((e) => e instanceof InsufficientFundsError)) return 'Your wallet does not have enough test ETH.';
    const reason = refusal(error);
    if (reason) return REASONS[reason] ?? 'The contract refused this.';
    return error.shortMessage;
  }
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.';
}
