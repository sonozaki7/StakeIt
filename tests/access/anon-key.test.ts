// Attacks a running local Supabase the way a stranger would: over HTTP, with the
// public anon key. Start the database first with: npm run db:start
import { execFileSync } from 'node:child_process';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// A complete row for each table, so that only missing permission can stop it.
const ROWS: Record<string, (goalId: string, refereeId: string) => object> = {
  goals: () => ({ user_id: 'x', user_name: 'X', goal_name: 'X', stake_amount_thb: 1, duration_weeks: 1, platform: 'web' }),
  referees: (goal_id) => ({ goal_id, user_id: 'x', user_name: 'X', platform: 'web' }),
  votes: (goal_id, referee_id) => ({ goal_id, referee_id, week_number: 1, vote: true }),
  weekly_results: (goal_id) => ({ goal_id, week_number: 1, total_referees: 1 }),
  payments: (goal_id) => ({ goal_id, amount_thb: 1 }),
  progress_updates: (goal_id) => ({ goal_id, user_id: 'x', week_number: 1 }),
  zk_verifications: (goal_id) => ({ goal_id, week_number: 1, provider_id: 'x', provider_name: 'X' }),
};
const PHOTO = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]);

function localStatus(): Record<string, string> {
  const output = execFileSync('supabase', ['status', '-o', 'env'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const settings: Record<string, string> = {};
  for (const line of output.split('\n')) {
    const match = line.match(/^(\w+)="?([^"]*)"?$/);
    if (match) settings[match[1]] = match[2];
  }
  return settings;
}

let server: SupabaseClient;
let stranger: SupabaseClient;
let goalId: string;
let refereeId: string;
let photoPath: string;

beforeAll(async () => {
  const { API_URL, ANON_KEY, SERVICE_ROLE_KEY } = localStatus();
  if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(API_URL)) throw new Error('This test only runs against a local database');
  server = createClient(API_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  stranger = createClient(API_URL, ANON_KEY, { auth: { persistSession: false } });

  const { data, error } = await server
    .from('goals')
    .insert({ user_id: 'u', user_name: 'U', goal_name: 'Read', stake_amount_thb: 100, duration_weeks: 4, platform: 'web' })
    .select()
    .single();
  if (error) throw error;
  goalId = data.id;
  const referee = await server
    .from('referees')
    .insert({ goal_id: goalId, user_id: 'r', user_name: 'R', platform: 'web' })
    .select()
    .single();
  if (referee.error) throw referee.error;
  refereeId = referee.data.id;
  photoPath = `${goalId}/photo.jpg`;
  const upload = await server.storage.from('progress-photos').upload(photoPath, PHOTO, { contentType: 'image/jpeg' });
  if (upload.error) throw upload.error;
});

afterAll(async () => {
  await server?.storage.from('progress-photos').remove([photoPath]);
  await server?.from('goals').delete().eq('id', goalId);
});

describe.each(Object.keys(ROWS))('a stranger and %s', (table) => {
  it('cannot read', async () => {
    const { data, error } = await stranger.from(table).select('*');
    expect(data).toBeNull();
    expect(error?.code).toBe('42501');
  });

  it('cannot add', async () => {
    const row = ROWS[table](goalId, refereeId);
    expect((await stranger.from(table).insert(row)).error?.code).toBe('42501');
    // The same row is accepted from the server, so the row itself is fine.
    const { data, error } = await server.from(table).insert(row).select('id').single();
    expect(error).toBeNull();
    await server.from(table).delete().eq('id', data!.id);
  });

  it('cannot change', async () => {
    expect((await stranger.from(table).update({ id: goalId }).eq('id', goalId)).error?.code).toBe('42501');
  });

  it('cannot delete', async () => {
    expect((await stranger.from(table).delete().eq('id', goalId)).error?.code).toBe('42501');
  });
});

describe('progress photos', () => {
  it('a stranger cannot download, list or upload', async () => {
    const photos = stranger.storage.from('progress-photos');
    expect((await photos.download(photoPath)).error).not.toBeNull();
    expect((await photos.list(goalId)).data ?? []).toEqual([]);
    expect((await photos.upload(`${goalId}/x.jpg`, PHOTO, { contentType: 'image/jpeg' })).error).not.toBeNull();
    expect((await fetch(photos.getPublicUrl(photoPath).data.publicUrl)).ok).toBe(false);
  });

  it('a link signed by the server works', async () => {
    const { data } = await server.storage.from('progress-photos').createSignedUrl(photoPath, 60);
    expect((await fetch(data!.signedUrl)).status).toBe(200);
  });
});

it('the goal is still there, unchanged', async () => {
  const { data } = await server.from('goals').select('status').eq('id', goalId).single();
  expect(data).toEqual({ status: 'pending_payment' });
});
