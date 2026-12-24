// Tries to cheat the running demo through its API. Start it first: npm run demo
import { expect, test, type APIRequestContext } from '@playwright/test';
import { createPublicClient, createWalletClient, http, parseEther, type Address, type Hex } from 'viem';
import { generatePrivateKey, mnemonicToAccount, privateKeyToAccount, type PrivateKeyAccount } from 'viem/accounts';
import { stakeItAbi } from '../../lib/promise/abi';
import type { PromiseView } from '../../lib/promise/types';

const RPC = `http://127.0.0.1:${process.env.RPC_PORT ?? '8545'}`;
const WEEK = 604_800;
const chain = createPublicClient({ transport: http(RPC), pollingInterval: 200 });
const staker = createWalletClient({
  account: mnemonicToAccount('test test test test test test test test test test test junk', { addressIndex: 5 }),
  transport: http(RPC),
});

const promise = {
  ownerName: 'Mina',
  title: 'read before bed',
  periodSeconds: WEEK,
  votingSeconds: 259_200,
  periods: 2,
  requiredKept: 2,
  failureKind: 'burn',
  stakeEth: '0.001',
};

interface Made {
  id: string;
  path: string;
  auth: { Authorization: string };
}

async function make(request: APIRequestContext, more: object = {}): Promise<Made> {
  const response = await request.post('/api/promises', { data: { ...promise, ...more } });
  expect(response.status()).toBe(201);
  const { id, ownerToken } = await response.json();
  return { id, path: `/api/promises/${id}`, auth: { Authorization: `Bearer ${ownerToken}` } };
}

const look = async (request: APIRequestContext, made: Made): Promise<PromiseView> =>
  (await (await request.get(made.path, { headers: made.auth })).json()).promise;

async function joinAs(
  request: APIRequestContext,
  made: Made,
  account: PrivateKeyAccount,
  more: { name?: string; inviteCode?: string; signer?: PrivateKeyAccount } = {}
): Promise<number> {
  const name = more.name ?? 'Ana';
  const inviteCode = more.inviteCode ?? (await look(request, made)).owner?.inviteCode;
  const message = `I will judge this StakeIt promise honestly.\n\nPromise: ${made.id}\nName: ${name}`;
  const signature = await (more.signer ?? account).signMessage({ message });
  const response = await request.post(`${made.path}/friends`, {
    data: { inviteCode, name, address: account.address, signature },
  });
  return response.status();
}

let contract: Address;

/** Locks a stake straight on the chain, with any terms. */
async function lockOnChain(view: PromiseView, judges: Address[], changes: object = {}, value = '0.001'): Promise<Hex> {
  const terms = {
    goalHash: view.goalHash,
    failureDestination: '0x000000000000000000000000000000000000dEaD' as Address,
    periodLength: WEEK,
    votingWindow: 259_200,
    lockDuration: 0,
    periods: 2,
    requiredKept: 2,
    ...changes,
  };
  const hash = await staker.writeContract({
    chain: null,
    address: contract,
    abi: stakeItAbi,
    functionName: 'commit',
    args: [terms, judges],
    value: parseEther(value),
  });
  await chain.waitForTransactionReceipt({ hash });
  return hash;
}

/** Signs "week 1 was kept", then sends it with any changes. */
async function sendVote(
  request: APIRequestContext,
  made: Made,
  id: bigint,
  signer: PrivateKeyAccount,
  change: object = {},
  revision = Date.now(),
  kept = true
): Promise<number> {
  const signature = await signer.signTypedData({
    domain: { name: 'StakeIt', version: '1', chainId: 31337, verifyingContract: contract },
    types: {
      Vote: [
        { name: 'commitmentId', type: 'uint256' },
        { name: 'period', type: 'uint8' },
        { name: 'kept', type: 'bool' },
        { name: 'revision', type: 'uint64' },
      ],
    },
    primaryType: 'Vote',
    message: { commitmentId: id, period: 0, kept, revision: BigInt(revision) },
  });
  const data = { address: signer.address, period: 0, kept, revision, signature, ...change };
  return (await request.post(`${made.path}/votes`, { data })).status();
}

const ana = privateKeyToAccount(generatePrivateKey());
const eve = privateKeyToAccount(generatePrivateKey());

test.beforeAll(async () => {
  // The demo deploys one contract from a new account, so its address is in the first block with a transaction.
  for (let number = 1n; !contract; number++) {
    const block = await chain.getBlock({ blockNumber: number, includeTransactions: true });
    for (const tx of block.transactions) {
      if (!tx.to) contract = (await chain.getTransactionReceipt({ hash: tx.hash })).contractAddress as Address;
    }
  }
});

test('promises that make no sense are refused', async ({ request }) => {
  const bad = [
    { requiredKept: 3 },
    { requiredKept: 0 },
    { title: ' ' },
    { stakeEth: '0' },
    { stakeEth: '-1' },
    { periodSeconds: 1 },
    { failureKind: 'address' },
    { failureKind: 'address', failureAddress: '0x123' },
    { failureKind: 'address', failureAddress: `0x${'00'.repeat(20)}` },
    { failureKind: 'address', failureAddress: contract },
    { stakeEth: '0.0500001' },
    { failureKind: 'lock', lockSeconds: 60 },
    { chatToken: '-100.forged' },
  ];
  for (const change of bad) {
    expect((await request.post('/api/promises', { data: { ...promise, ...change } })).status(), JSON.stringify(change)).toBe(400);
  }
  expect((await request.post('/api/promises', { data: 'not json' })).status()).toBe(400);
});

test('only the invited can join, and only as themselves', async ({ request }) => {
  const made = await make(request);
  expect(await joinAs(request, made, eve, { inviteCode: 'guess' })).toBe(403);
  expect(await joinAs(request, made, ana, { signer: eve })).toBe(403);
  const inviteCode = (await look(request, made)).owner?.inviteCode;
  for (const signature of [`0x${'00'.repeat(65)}`, `0x${'ff'.repeat(65)}`]) {
    const data = { inviteCode, name: 'Ana', address: ana.address, signature };
    expect((await request.post(`${made.path}/friends`, { data })).status()).toBe(403);
  }
  expect(await joinAs(request, made, ana)).toBe(201);

  const judges = Array.from({ length: 12 }, () => privateKeyToAccount(generatePrivateKey()));
  const results = await Promise.all(judges.map((judge) => joinAs(request, made, judge)));
  expect(results.filter((status) => status === 201)).toHaveLength(8);
  expect((await look(request, made)).friends).toHaveLength(9);
});

test('strangers see no secrets and can change nothing', async ({ request }) => {
  const made = await make(request);
  await joinAs(request, made, ana);
  const text = await (await request.get(made.path)).text();
  expect(JSON.parse(text).promise.owner).toBeNull();
  const code = (await look(request, made)).owner?.inviteCode as string;
  for (const secret of [code, made.auth.Authorization.slice(7), 'salt', 'token', 'chat']) expect(text).not.toContain(secret);

  const headers = { Authorization: 'Bearer wrong' };
  expect((await request.delete(`${made.path}/friends`, { headers, data: { address: ana.address } })).status()).toBe(403);
  expect((await request.post(`${made.path}/lock`, { headers, data: { tx: `0x${'00'.repeat(32)}` } })).status()).toBe(403);
  expect((await request.post(`${made.path}/evidence`, { headers, multipart: { note: 'x' } })).status()).toBe(403);
  expect((await request.get('/api/worker')).status()).toBe(401);
  expect((await request.get('/api/worker', { headers })).status()).toBe(401);
  expect((await request.get('/api/promises/not-an-id')).status()).toBe(404);
});

test('a stake counts only if it is exactly what the friends were shown', async ({ request }) => {
  const made = await make(request);
  await joinAs(request, made, ana);
  const view = await look(request, made);
  const link = async (tx: Hex): Promise<number> =>
    (await request.post(`${made.path}/lock`, { headers: made.auth, data: { tx } })).status();

  expect(await link(await lockOnChain(view, [ana.address], { requiredKept: 1 }))).toBe(400);
  expect(await link(await lockOnChain(view, [ana.address], { failureDestination: staker.account.address, lockDuration: 30 * 86_400 }))).toBe(400);
  expect(await link(await lockOnChain(view, [ana.address], {}, '0.0001'))).toBe(400);
  expect(await link(await lockOnChain(view, [eve.address]))).toBe(400);
  const plain = await staker.sendTransaction({ chain: null, to: eve.address, value: 1n });
  expect(await link(plain)).toBe(400);
  expect((await look(request, made)).commitmentId).toBeNull();

  // Somebody joins while the right stake is being locked. They are too late, and nothing gets stuck.
  const tx = await lockOnChain(view, [ana.address]);
  expect(await joinAs(request, made, eve)).toBe(201);
  expect(await link(tx)).toBe(200);
  const locked = await look(request, made);
  expect(locked.friends.map((friend) => friend.address)).toEqual([ana.address]);
  expect(await joinAs(request, made, eve)).toBe(409);
  const removal = await request.delete(`${made.path}/friends`, { headers: made.auth, data: { address: ana.address } });
  expect(removal.status()).toBe(409);
});

test('votes cannot be forged, early, or from outsiders', async ({ request }) => {
  const made = await make(request);
  await joinAs(request, made, ana);
  const tx = await lockOnChain(await look(request, made), [ana.address]);
  expect((await request.post(`${made.path}/lock`, { headers: made.auth, data: { tx } })).status()).toBe(200);
  const id = BigInt((await look(request, made)).commitmentId as string);

  const vote = (signer: PrivateKeyAccount, change: object = {}, revision = Date.now()): Promise<number> =>
    sendVote(request, made, id, signer, { address: ana.address, ...change }, revision);

  expect(await vote(ana)).toBe(409); // The week is not over.
  await request.post('/api/demo/clock', { data: { seconds: WEEK + 1 } });
  expect(await vote(eve)).toBe(403);
  expect(await vote(eve, { address: eve.address })).toBe(403);
  expect(await vote(ana, { kept: false })).toBe(403);
  expect(await vote(ana, {}, Date.now() + 3_600_000)).toBe(400);
  expect(await vote(ana)).toBe(201);
  expect(await vote(ana, {}, Date.now() - 60_000)).toBe(409); // An older vote cannot replace a newer one.
  const same = Date.now();
  for (let again = 0; again < 12; again++) expect(await vote(ana, {}, same)).toBe(201); // Not a change.
  for (let change = 2; change <= 10; change++) expect(await vote(ana)).toBe(201);
  expect(await vote(ana)).toBe(429); // Every change can cost the relayer a fee.
});

test('a change of mind in the last minutes still counts', async ({ request }) => {
  const made = await make(request, { periods: 1, requiredKept: 1 });
  await joinAs(request, made, ana);
  const tx = await lockOnChain(await look(request, made), [ana.address], { periods: 1, requiredKept: 1 });
  expect((await request.post(`${made.path}/lock`, { headers: made.auth, data: { tx } })).status()).toBe(200);
  const id = BigInt((await look(request, made)).commitmentId as string);
  const outcome = (): Promise<number> =>
    chain.readContract({ address: contract, abi: stakeItAbi, functionName: 'outcome', args: [id] });

  const votingEndsAt = await chain.readContract({ address: contract, abi: stakeItAbi, functionName: 'votingEndsAt', args: [id] });
  const { timestamp } = await chain.getBlock();
  await request.post('/api/demo/clock', { data: { seconds: Number(votingEndsAt - timestamp) - 300 } });

  // Each answer arrives only after the vote is in the contract, so nobody can pay out the old result first.
  expect(await sendVote(request, made, id, ana)).toBe(201);
  expect(await outcome()).toBe(1); // Kept.
  expect(await sendVote(request, made, id, ana, {}, Date.now(), false)).toBe(201);
  expect(await outcome()).toBe(2); // Broken.
});

test('a stake is not stuck when the chosen address refuses it', async ({ request }) => {
  const refuser = privateKeyToAccount(generatePrivateKey()).address;
  await chain.request({ method: 'anvil_setCode' as never, params: [refuser, '0x5f5ffd'] as never }); // Always reverts.
  const terms = { periods: 1, requiredKept: 1 };
  const made = await make(request, { ...terms, failureKind: 'address', failureAddress: refuser });
  await joinAs(request, made, ana);
  const tx = await lockOnChain(await look(request, made), [ana.address], { ...terms, failureDestination: refuser });
  expect((await request.post(`${made.path}/lock`, { headers: made.auth, data: { tx } })).status()).toBe(200);
  const id = BigInt((await look(request, made)).commitmentId as string);
  const skip = (seconds: number) => request.post('/api/demo/clock', { data: { seconds } });
  await skip(WEEK + 1);
  expect(await sendVote(request, made, id, ana, {}, Date.now(), false)).toBe(201);

  await skip(100 * 86_400);
  await expect.poll(async () => (await look(request, made)).chain?.outcome).toBe('broken');
  expect((await look(request, made)).chain?.settled).toBe(false);

  const burned = (): Promise<bigint> => chain.getBalance({ address: '0x000000000000000000000000000000000000dEaD' });
  const before = await burned();
  await skip(90 * 86_400);
  await expect.poll(async () => (await look(request, made)).chain?.settled, { timeout: 15_000 }).toBe(true);
  expect((await burned()) - before).toBe(parseEther('0.001'));
});

test('only real photos are stored', async ({ request }) => {
  const made = await make(request);
  await joinAs(request, made, ana);
  const send = async (multipart: Record<string, string | { name: string; mimeType: string; buffer: Buffer }>): Promise<number> =>
    (await request.post(`${made.path}/evidence`, { headers: made.auth, multipart })).status();
  expect(await send({ note: 'too soon' })).toBe(409);

  const tx = await lockOnChain(await look(request, made), [ana.address]);
  await request.post(`${made.path}/lock`, { headers: made.auth, data: { tx } });
  const page = { name: 'x.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('<script>alert(1)</script>') };
  expect(await send({ photo: page })).toBe(415);
  expect(await send({ photo: { ...page, buffer: Buffer.alloc(5 * 1024 * 1024 + 1, 0xff) } })).toBe(413);
  expect(await send({ note: ' ' })).toBe(400);
  expect(await send({ note: 'Read 20 pages' })).toBe(201);
});

test('a counted set has to be possible, and only fits a promise about an exercise', async ({ request }) => {
  type Part = string | { name: string; mimeType: string; buffer: Buffer };
  const send = async (made: Made, multipart: Record<string, Part>, headers: object = made.auth): Promise<number> =>
    (await request.post(`${made.path}/evidence`, { headers: headers as Record<string, string>, multipart })).status();
  const lock = async (made: Made): Promise<void> => {
    await joinAs(request, made, ana);
    const tx = await lockOnChain(await look(request, made), [ana.address]);
    expect((await request.post(`${made.path}/lock`, { headers: made.auth, data: { tx } })).status()).toBe(200);
  };

  for (const more of [{ exercise: 'squat' }, { repsTarget: 5 }, { exercise: 'pushup', repsTarget: 5 }, { exercise: 'squat', repsTarget: 0 }]) {
    expect((await request.post('/api/promises', { data: { ...promise, ...more } })).status()).toBe(400);
  }

  // The title cannot say something else than what the camera counts.
  const squats = await make(request, { title: 'do 500 squats', exercise: 'squat', repsTarget: 20 });
  expect((await look(request, squats)).title).toBe('do 20 squats every week');
  await lock(squats);

  const clip = { name: 'set', mimeType: 'video/webm', buffer: Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(100)]) };
  expect(await send(squats, { reps: '10', seconds: '30' }, {})).toBe(403);
  expect(await send(squats, { reps: '10' })).toBe(400);
  expect(await send(squats, { reps: '100', seconds: '20' })).toBe(400);
  expect(await send(squats, { reps: '-5', seconds: '20' })).toBe(400);
  expect(await send(squats, { reps: '5000', seconds: '3600' })).toBe(400);
  expect(await send(squats, { reps: 'many', seconds: '20' })).toBe(400);
  expect(await send(squats, { note: 'look', clip })).toBe(400);
  expect(await send(squats, { reps: '10', seconds: '30', clip: 'not a file' })).toBe(400);
  expect(await send(squats, { reps: '10', seconds: '30', clip: { ...clip, buffer: Buffer.from('<script>alert(1)</script>') } })).toBe(415);
  expect(await send(squats, { reps: '10', seconds: '30', clip: { ...clip, buffer: Buffer.alloc(4 * 1024 * 1024 + 1, 0x1a) } })).toBe(413);
  expect((await look(request, squats)).evidence).toEqual([]);
  expect(await send(squats, { reps: '10', seconds: '30', clip })).toBe(201);
  const [{ set }] = (await look(request, squats)).evidence;
  expect(set).toMatchObject({ reps: 10, seconds: 30, clipUrl: expect.stringContaining('/progress-photos/') });

  const reading = await make(request);
  await lock(reading);
  expect(await send(reading, { reps: '10', seconds: '30' })).toBe(400);
});
