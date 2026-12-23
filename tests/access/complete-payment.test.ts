// Omise can send the same event more than once. A goal must start only once.
// Needs the local database: npm run db:start
import { execFileSync } from 'node:child_process';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

let db: typeof import('@/lib/supabase');
let server: SupabaseClient;
const goalIds: string[] = [];

beforeAll(async () => {
  const status = execFileSync('supabase', ['status', '-o', 'env'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const read = (name: string): string => status.match(new RegExp(`^${name}="?([^"\\n]*)`, 'm'))?.[1] ?? '';
  const url = read('API_URL');
  if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(url)) throw new Error('This test only runs against a local database');
  process.env.NEXT_PUBLIC_SUPABASE_URL = url;
  process.env.SUPABASE_SERVICE_ROLE_KEY = read('SERVICE_ROLE_KEY');
  server = createClient(url, read('SERVICE_ROLE_KEY'), { auth: { persistSession: false } });
  db = await import('@/lib/supabase');
});

afterAll(async () => {
  await server?.from('goals').delete().in('id', goalIds);
});

async function unpaidGoal(chargeId: string): Promise<void> {
  const { data, error } = await server
    .from('goals')
    .insert({ user_id: 'u', user_name: 'U', goal_name: 'Read', stake_amount_thb: 100, duration_weeks: 4, platform: 'web' })
    .select('id')
    .single();
  if (error) throw error;
  goalIds.push(data.id);
  const payment = await server.from('payments').insert({ goal_id: data.id, omise_charge_id: chargeId, amount_thb: 100 });
  if (payment.error) throw payment.error;
}

it('starts a goal once when the same payment arrives five times together', async () => {
  const chargeId = `chrg_test_${crypto.randomUUID()}`;
  await unpaidGoal(chargeId);
  const charge = { chargeId, amountThb: 100 };
  const started = await Promise.all(Array.from({ length: 5 }, () => db.completePayment(charge)));
  expect(started.filter(Boolean)).toHaveLength(1);
  expect(await db.completePayment(charge)).toBeNull();
});

it('does not start a goal when the amount is wrong', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const chargeId = `chrg_test_${crypto.randomUUID()}`;
  await unpaidGoal(chargeId);
  expect(await db.completePayment({ chargeId, amountThb: 1 })).toBeNull();
});
