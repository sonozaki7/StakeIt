import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createOwnerToken, hashOwnerToken } from '@/lib/webhook-auth';

const db = vi.hoisted(() => ({
  createGoal: vi.fn(),
  createPayment: vi.fn(),
  deleteGoal: vi.fn(),
  getGoal: vi.fn(),
  uploadProgressPhoto: vi.fn(),
  createProgressUpdate: vi.fn(),
}));
const omise = vi.hoisted(() => ({ createPromptPayCharge: vi.fn() }));
vi.mock('@/lib/supabase', () => db);
vi.mock('@/lib/omise', () => omise);

import { POST as createGoal } from '@/app/api/goals/route';
import { POST as postProgress } from '@/app/api/goals/[id]/progress/route';

const id = '00000000-0000-4000-8000-000000000001';

beforeEach(() => {
  for (const mock of [...Object.values(db), ...Object.values(omise)]) mock.mockReset();
  vi.stubEnv('OMISE_SECRET_KEY', 'test');
  vi.stubEnv('OMISE_PUBLIC_KEY', 'test');
});

describe('creating a goal on the web', () => {
  const request = (extra: object = {}): NextRequest =>
    new NextRequest('http://localhost/api/goals', {
      method: 'POST',
      body: JSON.stringify({ goalName: 'Read', stakeAmountThb: 100, durationWeeks: 4, userName: 'A', penaltyType: 'charity_donation', ...extra }),
    });

  it('ignores a claimed Telegram identity and stores only the token hash', async () => {
    db.createGoal.mockResolvedValue({ id, status: 'pending_payment', stake_amount_thb: 100 });
    omise.createPromptPayCharge.mockResolvedValue({ chargeId: 'c', qrCodeUrl: 'q', amount: 100 });
    const response = await createGoal(request({ platform: 'telegram', userId: '42', groupId: '-100' }));
    const body = await response.json();

    expect(response.status).toBe(201);
    const saved = db.createGoal.mock.calls[0][0];
    expect(saved.platform).toBe('web');
    expect(saved.userId).toMatch(/^web_/);
    expect(saved.groupId).toBeUndefined();
    expect(saved.ownerTokenHash).toBe(hashOwnerToken(body.ownerToken));
    expect(JSON.stringify(body)).not.toContain(saved.ownerTokenHash);
  });

  it('refuses to let anybody gain from a failure', async () => {
    for (const penaltyType of ['forfeited', 'split_to_group', undefined]) {
      expect((await createGoal(request({ penaltyType }))).status).toBe(400);
    }
    expect(db.createGoal).not.toHaveBeenCalled();
  });

  it('removes the goal when the charge fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    db.createGoal.mockResolvedValue({ id });
    db.deleteGoal.mockResolvedValue(undefined);
    omise.createPromptPayCharge.mockRejectedValue(new Error('secret detail'));
    const response = await createGoal(request());
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain('secret detail');
    expect(db.deleteGoal).toHaveBeenCalledWith(id);
  });
});

describe('posting progress', () => {
  const owner = createOwnerToken();
  const send = (form: FormData, token?: string): ReturnType<typeof postProgress> =>
    postProgress(
      new NextRequest(`http://localhost/api/goals/${id}/progress`, {
        method: 'POST',
        body: form,
        headers: token ? { authorization: `Bearer ${token}` } : {},
      }),
      { params: Promise.resolve({ id }) }
    );
  const form = (notes: string, photo?: Blob): FormData => {
    const data = new FormData();
    data.append('notes', notes);
    if (photo) data.append('photo', photo, 'photo.jpg');
    return data;
  };

  beforeEach(() => {
    db.getGoal.mockResolvedValue({ id, user_id: 'web_1', status: 'active', current_week: 2, owner_token_hash: owner.hash });
  });

  it('needs the owner token', async () => {
    expect((await send(form('done'))).status).toBe(403);
    expect((await send(form('done'), createOwnerToken().token)).status).toBe(403);
    expect(db.createProgressUpdate).not.toHaveBeenCalled();
    expect((await send(form('done'), owner.token)).status).toBe(201);
    expect(db.createProgressUpdate.mock.calls[0][1]).toMatchObject({ userId: 'web_1', weekNumber: 2, notes: 'done' });
  });

  it('refuses files that only claim to be photos', async () => {
    const page = new Blob(['<script>alert(1)</script>'], { type: 'image/jpeg' });
    expect((await send(form('', page), owner.token)).status).toBe(415);
    expect(db.uploadProgressPhoto).not.toHaveBeenCalled();
  });

  it('refuses an empty update', async () => {
    expect((await send(form('  '), owner.token)).status).toBe(400);
  });
});
