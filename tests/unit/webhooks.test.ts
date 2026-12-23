import { NextRequest } from 'next/server';
import twilio from 'twilio';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const omise = vi.hoisted(() => ({ getPaidCharge: vi.fn() }));
const db = vi.hoisted(() => ({ completePayment: vi.fn() }));
const bot = vi.hoisted(() => ({ handleTelegramWebhook: vi.fn(), notifyGoalActivated: vi.fn() }));
const promiseBot = vi.hoisted(() => ({ handleTelegramUpdate: vi.fn() }));
const whatsapp = vi.hoisted(() => ({ handleWhatsAppMessage: vi.fn() }));
vi.mock('@/lib/omise', () => omise);
vi.mock('@/lib/supabase', () => db);
vi.mock('@/lib/telegram', () => bot);
vi.mock('@/lib/promise/telegram', () => promiseBot);
vi.mock('@/lib/whatsapp', () => whatsapp);

import { POST as payments } from '@/app/api/payments/webhook/route';
import { POST as telegram } from '@/app/api/telegram/webhook/route';
import { POST as whatsappHook } from '@/app/api/whatsapp/webhook/route';
import { POST as reclaimCallback } from '@/app/api/verify/reclaim/callback/route';

const post = (body: BodyInit, headers: Record<string, string> = {}): NextRequest =>
  new NextRequest('http://localhost/hook', { method: 'POST', body, headers });
const paidEvent = JSON.stringify({
  key: 'charge.complete',
  data: { id: 'chrg_test_1', status: 'successful', metadata: { goal_id: 'someone-elses-goal' } },
});

beforeEach(() => {
  for (const mock of [...Object.values(omise), ...Object.values(db), ...Object.values(bot), ...Object.values(promiseBot), ...Object.values(whatsapp)]) {
    mock.mockReset();
  }
});

describe('payments webhook', () => {
  it('starts nothing when Omise says the charge is not paid', async () => {
    vi.stubEnv('OMISE_SECRET_KEY', 'test');
    omise.getPaidCharge.mockResolvedValue(null);
    expect((await payments(post(paidEvent))).status).toBe(200);
    expect(omise.getPaidCharge).toHaveBeenCalledWith('chrg_test_1');
    expect(db.completePayment).not.toHaveBeenCalled();
  });

  it('uses what Omise reports, not what the caller sent', async () => {
    vi.stubEnv('OMISE_SECRET_KEY', 'test');
    omise.getPaidCharge.mockResolvedValue({ chargeId: 'chrg_test_1', amountThb: 500 });
    db.completePayment.mockResolvedValue({ platform: 'telegram', group_id: '1' });
    await payments(post(paidEvent));
    expect(db.completePayment).toHaveBeenCalledWith({ chargeId: 'chrg_test_1', amountThb: 500 });
    expect(bot.notifyGoalActivated).toHaveBeenCalledOnce();
  });

  it('announces nothing when the goal was already started', async () => {
    vi.stubEnv('OMISE_SECRET_KEY', 'test');
    omise.getPaidCharge.mockResolvedValue({ chargeId: 'chrg_test_1', amountThb: 500 });
    db.completePayment.mockResolvedValue(null);
    expect((await payments(post(paidEvent))).status).toBe(200);
    expect(bot.notifyGoalActivated).not.toHaveBeenCalled();
  });

  it('asks for a retry when Omise cannot be reached', async () => {
    vi.stubEnv('OMISE_SECRET_KEY', 'test');
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    omise.getPaidCharge.mockRejectedValue(new Error('offline'));
    expect((await payments(post(paidEvent))).status).toBe(500);
  });

  it('ignores junk and refuses to run without a key', async () => {
    vi.stubEnv('OMISE_SECRET_KEY', 'test');
    expect((await payments(post('not json'))).status).toBe(200);
    expect(omise.getPaidCharge).not.toHaveBeenCalled();
    vi.stubEnv('OMISE_SECRET_KEY', '');
    expect((await payments(post(paidEvent))).status).toBe(503);
  });
});

describe('Telegram webhook', () => {
  it('stops forged updates before the bot sees them', async () => {
    vi.stubEnv('TELEGRAM_BOT_TOKEN', 'test');
    vi.stubEnv('TELEGRAM_WEBHOOK_SECRET', 'secret');
    expect((await telegram(post('{}'))).status).toBe(401);
    expect(promiseBot.handleTelegramUpdate).not.toHaveBeenCalled();

    promiseBot.handleTelegramUpdate.mockResolvedValue(new Response(null, { status: 200 }));
    expect((await telegram(post('{}', { 'x-telegram-bot-api-secret-token': 'secret' }))).status).toBe(200);
    expect(promiseBot.handleTelegramUpdate).toHaveBeenCalledOnce();
    expect(bot.handleTelegramWebhook).not.toHaveBeenCalled();
  });

  it('runs the old baht bot only when asked to', async () => {
    vi.stubEnv('TELEGRAM_BOT_TOKEN', 'test');
    vi.stubEnv('TELEGRAM_WEBHOOK_SECRET', 'secret');
    vi.stubEnv('LEGACY_BAHT_BOT', '1');
    bot.handleTelegramWebhook.mockResolvedValue(new Response(null, { status: 200 }));
    await telegram(post('{}', { 'x-telegram-bot-api-secret-token': 'secret' }));
    expect(bot.handleTelegramWebhook).toHaveBeenCalledOnce();
    expect(promiseBot.handleTelegramUpdate).not.toHaveBeenCalled();
  });

  it('stays closed when no secret is set', async () => {
    vi.stubEnv('TELEGRAM_BOT_TOKEN', 'test');
    vi.stubEnv('TELEGRAM_WEBHOOK_SECRET', '');
    expect((await telegram(post('{}'))).status).toBe(503);
  });
});

it('WhatsApp webhook stops unsigned messages', async () => {
  vi.stubEnv('TWILIO_AUTH_TOKEN', 'test');
  vi.stubEnv('NEXT_PUBLIC_BASE_URL', 'https://example.com');
  const form = new URLSearchParams({ From: 'whatsapp:+10000000000', Body: 'status' });
  expect((await whatsappHook(post(form))).status).toBe(401);
  expect(whatsapp.handleWhatsAppMessage).not.toHaveBeenCalled();
});

it('WhatsApp webhook accepts a message that Twilio signed', async () => {
  vi.stubEnv('TWILIO_AUTH_TOKEN', 'test');
  vi.stubEnv('NEXT_PUBLIC_BASE_URL', 'https://example.com');
  whatsapp.handleWhatsAppMessage.mockResolvedValue('ok');
  const fields = { From: 'whatsapp:+10000000000', Body: 'status' };
  const signature = twilio.getExpectedTwilioSignature('test', 'https://example.com/api/whatsapp/webhook', fields);
  const response = await whatsappHook(post(new URLSearchParams(fields), { 'x-twilio-signature': signature }));
  expect(response.status).toBe(200);
  expect(whatsapp.handleWhatsAppMessage).toHaveBeenCalledOnce();
});

it('zkTLS callback is switched off', async () => {
  expect((await reclaimCallback(post('{}'))).status).toBe(503);
});
