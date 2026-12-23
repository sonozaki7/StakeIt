import { createHmac } from 'crypto';
import { describe, expect, it } from 'vitest';
import { createOwnerToken, isFromTelegram, isFromTwilio, isGoalOwner, safeEqual } from '@/lib/webhook-auth';

describe('Telegram webhook', () => {
  const header = (value: string): Headers => new Headers({ 'x-telegram-bot-api-secret-token': value });

  it('accepts only the secret we registered', () => {
    expect(isFromTelegram(header('right'), 'right')).toBe(true);
    expect(isFromTelegram(header('wrong'), 'right')).toBe(false);
    expect(isFromTelegram(new Headers(), 'right')).toBe(false);
  });

  it('never accepts an empty secret', () => {
    expect(isFromTelegram(header(''), '')).toBe(false);
  });
});

describe('Twilio webhook', () => {
  const url = 'https://example.com/api/whatsapp/webhook';
  const fields = { From: 'whatsapp:+10000000000', Body: 'status' };
  // Written out from Twilio's documented scheme, not taken from their library.
  const sign = (key: string, data: Record<string, string>): string =>
    createHmac('sha1', key)
      .update(url + Object.keys(data).sort().map((name) => name + data[name]).join(''))
      .digest('base64');

  it('accepts a correct signature', () => {
    const headers = new Headers({ 'x-twilio-signature': sign('token', fields) });
    expect(isFromTwilio(headers, 'token', url, fields)).toBe(true);
  });

  it('rejects changed fields, another key, another address and no signature', () => {
    const headers = new Headers({ 'x-twilio-signature': sign('token', fields) });
    expect(isFromTwilio(headers, 'token', url, { ...fields, From: 'whatsapp:+19999999999' })).toBe(false);
    expect(isFromTwilio(headers, 'other', url, fields)).toBe(false);
    expect(isFromTwilio(headers, 'token', 'https://evil.example/', fields)).toBe(false);
    expect(isFromTwilio(new Headers(), 'token', url, fields)).toBe(false);
  });
});

describe('goal owner token', () => {
  const bearer = (token: string): Headers => new Headers({ authorization: `Bearer ${token}` });

  it('accepts the token that was issued and nothing else', () => {
    const mine = createOwnerToken();
    const other = createOwnerToken();
    expect(isGoalOwner(bearer(mine.token), mine.hash)).toBe(true);
    expect(isGoalOwner(bearer(other.token), mine.hash)).toBe(false);
    expect(isGoalOwner(bearer(mine.hash), mine.hash)).toBe(false);
    expect(isGoalOwner(new Headers(), mine.hash)).toBe(false);
  });

  it('refuses goals that never had a token', () => {
    expect(isGoalOwner(bearer(createOwnerToken().token), null)).toBe(false);
  });
});

it('safeEqual handles different lengths', () => {
  expect(safeEqual('a', 'a')).toBe(true);
  expect(safeEqual('a', 'aaaa')).toBe(false);
});
