// Plays two short promises against a deployed contract, in real time (about 3 minutes):
// one is kept and one is broken. Use a throwaway wallet with test coins.
//
//   CHECK_PRIVATE_KEY=0x... STAKEIT_ADDRESS=0x... RPC_URL=https://sepolia.base.org node scripts/check-network.mjs
import { readFileSync } from 'node:fs';
import { createPublicClient, createWalletClient, defineChain, http, keccak256, parseEventLogs, toHex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';

const { CHECK_PRIVATE_KEY, STAKEIT_ADDRESS: address, RPC_URL } = process.env;
if (!CHECK_PRIVATE_KEY || !address || !RPC_URL) throw new Error('Set CHECK_PRIVATE_KEY, STAKEIT_ADDRESS and RPC_URL');

const source = readFileSync(new URL('../lib/promise/abi.ts', import.meta.url), 'utf8');
const abi = JSON.parse(source.slice(source.indexOf('['), source.lastIndexOf(']') + 1));

const transport = http(RPC_URL);
const id = await createPublicClient({ transport }).getChainId();
if (![31337, 84532].includes(id)) throw new Error('Test networks only');
const chain = defineChain({
  id,
  name: 'test network',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] } },
});
const reader = createPublicClient({ chain, transport });
const account = privateKeyToAccount(CHECK_PRIVATE_KEY);
const wallet = createWalletClient({ account, chain, transport });

const STAKE = 1_000_000_000_000n; // 0.000001 test ETH
const read = (functionName, args) => reader.readContract({ address, abi, functionName, args });
async function send(functionName, args, value) {
  const { request } = await reader.simulateContract({ account, address, abi, functionName, args, value });
  const receipt = await reader.waitForTransactionReceipt({ hash: await wallet.writeContract(request) });
  if (receipt.status !== 'success') throw new Error(`${functionName} failed`);
  console.log(`  ${functionName}: ${receipt.transactionHash}`);
  return receipt;
}
async function waitUntil(time) {
  while (Number((await reader.getBlock()).timestamp) < Number(time)) await new Promise((r) => setTimeout(r, 3_000));
}
function check(what, ok) {
  console.log(`${ok ? '✓' : '✗'} ${what}`);
  if (!ok) process.exitCode = 1;
}

const judges = [1, 2, 3].map(() => privateKeyToAccount(generatePrivateKey()));
const charity = privateKeyToAccount(generatePrivateKey()).address;

async function lock(goal) {
  const terms = {
    goalHash: keccak256(toHex(goal)),
    failureDestination: charity,
    periodLength: 60,
    votingWindow: 60,
    lockDuration: 0,
    periods: 1,
    requiredKept: 1,
  };
  const receipt = await send('commit', [terms, judges.map((judge) => judge.address)], STAKE);
  return parseEventLogs({ abi, eventName: 'Committed', logs: receipt.logs })[0].args.id;
}

async function sign(judge, commitmentId, kept) {
  const message = { commitmentId, period: 0, kept, revision: BigInt(Date.now()) };
  const signature = await judge.signTypedData({
    domain: { name: 'StakeIt', version: '1', chainId: id, verifyingContract: address },
    types: {
      Vote: [
        { name: 'commitmentId', type: 'uint256' },
        { name: 'period', type: 'uint8' },
        { name: 'kept', type: 'bool' },
        { name: 'revision', type: 'uint64' },
      ],
    },
    primaryType: 'Vote',
    message,
  });
  return { referee: judge.address, ...message, signature };
}

const refused = (functionName, args) =>
  reader.simulateContract({ account, address, abi, functionName, args }).then(() => false, () => true);

console.log(`Network ${id}, contract ${address}, wallet ${account.address}`);
const kept = await lock('kept');
const broken = await lock('broken');
check('the stake cannot be taken out early', await refused('settle', [kept]));

const { startedAt } = await read('getCommitment', [broken]);
await waitUntil(startedAt + 60n);
const votes = await Promise.all([
  sign(judges[0], kept, true),
  sign(judges[1], kept, true),
  sign(judges[0], broken, false),
  sign(judges[2], broken, false),
]);
const forged = { ...votes[0], kept: false };
check('a changed vote is refused', await refused('submitVotes', [[forged]]));
await send('submitVotes', [votes]);
check('still locked while judges can change their minds', await refused('settle', [kept]));

await waitUntil(await read('votingEndsAt', [broken]));
const held = await reader.getBalance({ address });
const paid = parseEventLogs({ abi, eventName: 'Settled', logs: (await send('settle', [kept])).logs })[0].args;
check('the kept promise paid all of it back', paid.paidTo === account.address && paid.amount === STAKE);
await send('settle', [broken]);
check('the broken promise paid the chosen address', (await reader.getBalance({ address: charity })) === STAKE);
check('the contract paid out exactly two stakes', held - (await reader.getBalance({ address })) === 2n * STAKE);
check('nothing can be paid twice', await refused('settle', [kept]));
