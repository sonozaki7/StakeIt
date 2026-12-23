import { describe, expect, it } from 'vitest';
import { parseDuration } from '@/lib/duration';
import { detectImage } from '@/lib/image';
import { toPaidCharge } from '@/lib/omise';
import { toPublicGoal } from '@/lib/public-goal';
import { isReclaimUrl } from '@/lib/reclaim-url';
import { GoalWithDetails, OmiseChargeResponse } from '@/types';

describe('parseDuration', () => {
  it.each([
    ['3 days', 1], ['7d', 1], ['8d', 2], ['4', 4], ['6w', 6], ['2mon', 8], ['1 month', 4], ['52w', 52],
  ])('%s is %i weeks, and the label says so', (input, weeks) => {
    expect(parseDuration(input)).toEqual({ weeks, label: `${weeks} week${weeks === 1 ? '' : 's'}` });
  });

  it.each(['', '0', '0d', '53w', '14mon', '-1w', 'soon', '3 fortnights'])('rejects %j', (input) => {
    expect(parseDuration(input)).toBeNull();
  });
});

describe('toPaidCharge', () => {
  const charge = { id: 'chrg_1', status: 'successful', paid: true, currency: 'THB', amount: 50_000 } as OmiseChargeResponse;

  it('reads a paid charge in baht', () => {
    expect(toPaidCharge(charge)).toEqual({ chargeId: 'chrg_1', amountThb: 500 });
  });

  it('rejects unpaid charges and other currencies', () => {
    expect(toPaidCharge({ ...charge, status: 'pending' })).toBeNull();
    expect(toPaidCharge({ ...charge, paid: false })).toBeNull();
    expect(toPaidCharge({ ...charge, currency: 'JPY' })).toBeNull();
  });
});

it('toPublicGoal leaves private fields out', () => {
  const goal = {
    id: 'g', user_name: 'A', user_id: 'PRIVATE', group_id: 'PRIVATE', group_name: 'PRIVATE', payment_id: 'PRIVATE',
    owner_token_hash: 'PRIVATE', status: 'active', payment_qr_url: 'PRIVATE', column_added_later: 'PRIVATE',
    referees: [{ id: 'r', user_name: 'B', platform: 'web', user_id: 'PRIVATE' }],
    votes: [{ referee_id: 'PRIVATE' }],
    weekly_results: [],
    progress_updates: [{ id: 'p', user_id: 'PRIVATE', location_lat: 'PRIVATE', photo_urls: [], notes: 'n' }],
  } as unknown as GoalWithDetails;
  expect(JSON.stringify(toPublicGoal(goal))).not.toContain('PRIVATE');
});

it('isReclaimUrl allows only Reclaim over https', () => {
  expect(isReclaimUrl('https://share.reclaimprotocol.org/verifier/?template=x')).toBe(true);
  for (const bad of [
    'javascript:alert(1)', 'http://share.reclaimprotocol.org/', 'https://evil.example/',
    'https://share.reclaimprotocol.org.evil.example/', 'https://share.reclaimprotocol.org@evil.example/', '//evil.example',
  ]) {
    expect(isReclaimUrl(bad), bad).toBe(false);
  }
});

it('detectImage looks at the content', () => {
  expect(detectImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))?.extension).toBe('jpg');
  expect(detectImage(Buffer.from('RIFF0000WEBP'))?.extension).toBe('webp');
  expect(detectImage(Buffer.from('<svg onload="alert(1)">'))).toBeNull();
  expect(detectImage(Buffer.alloc(0))).toBeNull();
});
