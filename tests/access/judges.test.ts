// The judges on the page must always be the judges in the contract, whatever happens at the same moment.
// Needs the local database: npm run db:start
import { execFileSync } from 'node:child_process';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { getAddress, type Address } from 'viem';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

let store: typeof import('@/lib/promise/store');
let server: SupabaseClient;
const ids: string[] = [];
const judge = (n: number): Address => getAddress(`0x${n.toString(16).padStart(40, '0')}`);
const tx = `0x${'ab'.repeat(32)}` as const;

beforeAll(async () => {
  const status = execFileSync('supabase', ['status', '-o', 'env'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const read = (name: string): string => status.match(new RegExp(`^${name}="?([^"\\n]*)`, 'm'))?.[1] ?? '';
  const url = read('API_URL');
  if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(url)) throw new Error('This test only runs against a local database');
  process.env.NEXT_PUBLIC_SUPABASE_URL = url;
  process.env.SUPABASE_SERVICE_ROLE_KEY = read('SERVICE_ROLE_KEY');
  process.env.NEXT_PUBLIC_CHAIN_ID = '31337';
  process.env.NEXT_PUBLIC_STAKEIT_ADDRESS = `0x${crypto.randomUUID().replaceAll('-', '').padEnd(40, '0')}`;
  server = createClient(url, read('SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
  store = await import('@/lib/promise/store');
});

afterAll(async () => {
  const { error } = await server.from('promises').delete().in('id', ids);
  if (error) throw error;
});

async function newPromise(): Promise<string> {
  const id = crypto.randomUUID();
  ids.push(id);
  await store.insertPromise({
    id,
    owner_token_hash: 'x',
    invite_code: 'x',
    owner_name: 'Mina',
    title: 'run',
    exercise: null,
    reps_target: null, github_name: null, github_days: null,
    salt: '0x00',
    goal_hash: `0x${id}`,
    period_seconds: 604_800,
    voting_seconds: 259_200,
    lock_seconds: 0,
    periods: 4,
    required_kept: 3,
    failure_kind: 'burn',
    failure_address: null,
    stake_wei: '1000',
    telegram_chat_id: null,
  });
  return id;
}

const names = async (id: string): Promise<Address[]> => (await store.listFriends(id)).map((friend) => friend.address);

it('keeps exactly the judges in the contract when others join at the same moment', async () => {
  for (let round = 1; round <= 15; round++) {
    const id = await newPromise();
    await store.addFriend(id, judge(1), 'Ana');
    const [linked, ...joins] = await Promise.all([
      store.markLocked(id, BigInt(round), tx, [judge(1)]),
      ...[2, 3, 4, 5].map((n) => store.addFriend(id, judge(n), 'Late')),
    ]);
    expect(linked).toBe('locked');
    for (const result of joins) expect(['joined', 'locked']).toContain(result);
    expect(await names(id)).toEqual([judge(1)]);
  }
}, 60_000);

it('cannot change the judges after the lock, or lock twice', async () => {
  const id = await newPromise();
  await store.addFriend(id, judge(1), 'Ana');
  expect(await store.markLocked(id, 100n, tx, [judge(1)])).toBe('locked');
  expect(await store.markLocked(id, 101n, tx, [judge(1)])).toBe('already-locked');
  expect(await store.addFriend(id, judge(2), 'Late')).toBe('locked');
  expect(await store.removeFriend(id, judge(1))).toBe(false);
  expect(await names(id)).toEqual([judge(1)]);
});

it('does not link a stake whose judge was removed, and leaves the others alone', async () => {
  const id = await newPromise();
  await store.addFriend(id, judge(1), 'Ana');
  expect(await store.markLocked(id, 200n, tx, [judge(1), judge(9)])).toBe('judge-missing');
  await store.addFriend(id, judge(2), 'Ben');
  expect(await names(id)).toEqual([judge(1), judge(2)]);
  expect((await store.findPromise(id))?.locked_at).toBeNull();
});

it('lets one process at a time use the relayer', async () => {
  const names = Array.from({ length: 8 }, () => crypto.randomUUID());
  const claims = await Promise.all(names.map((name) => store.claimRelayer(name, 60)));
  expect(claims.filter(Boolean)).toHaveLength(1);
  const holder = names[claims.indexOf(true)];
  expect(await store.claimRelayer(holder, 60)).toBe(true);
  await store.claimRelayer(holder, 0);

  // An urgent vote cannot interrupt a transaction, but it goes before the next one.
  const urgent = crypto.randomUUID();
  const worker = crypto.randomUUID();
  expect(await store.claimRelayer(worker, 60)).toBe(true);
  expect(await store.claimRelayer(urgent, 60, true)).toBe(false);
  expect(await store.claimRelayer(worker, 60)).toBe(false);
  await store.claimRelayer(worker, 0);
  expect(await store.claimRelayer(worker, 60)).toBe(false);
  expect(await store.claimRelayer(urgent, 60, true)).toBe(true);
  await store.claimRelayer(worker, 0); // Only the holder can give it back.
  expect(await store.claimRelayer(worker, 60)).toBe(false);
  await store.claimRelayer(urgent, 0);

  const next = crypto.randomUUID();
  expect(await store.claimRelayer(next, 60)).toBe(true);
  await store.claimRelayer(next, 0);
});

it('sends a message again only if the first try stopped halfway', async () => {
  const id = await newPromise();
  expect(await store.claimMessage(id, 'settled')).toBe('claimed');
  expect(await store.claimMessage(id, 'settled')).toBe('busy');
  await server.from('promise_messages').update({ claimed_at: new Date(Date.now() - 600_000).toISOString() }).eq('promise_id', id);
  expect(await store.claimMessage(id, 'settled')).toBe('claimed');
  await store.markMessageSent(id, 'settled');
  await server.from('promise_messages').update({ claimed_at: new Date(0).toISOString() }).eq('promise_id', id);
  expect(await store.claimMessage(id, 'settled')).toBe('sent');
});
