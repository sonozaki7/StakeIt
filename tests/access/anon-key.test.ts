// Attacks a running local Supabase the way a stranger would: over HTTP, with the
// public anon key. Start the database first with: npm run db:start
import { execFileSync } from 'node:child_process';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const TABLES = ['goals', 'referees', 'votes', 'weekly_results', 'payments', 'progress_updates', 'zk_verifications'];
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
  photoPath = `${goalId}/photo.jpg`;
  const upload = await server.storage.from('progress-photos').upload(photoPath, PHOTO, { contentType: 'image/jpeg' });
  if (upload.error) throw upload.error;
});

afterAll(async () => {
  await server?.storage.from('progress-photos').remove([photoPath]);
  await server?.from('goals').delete().eq('id', goalId);
});

describe.each(TABLES)('a stranger and %s', (table) => {
  it('cannot read', async () => {
    const { data, error } = await stranger.from(table).select('*');
    expect(data).toBeNull();
    expect(error?.code).toBe('42501');
  });

  it('cannot add', async () => {
    expect((await stranger.from(table).insert({ goal_id: goalId })).error).not.toBeNull();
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
