import type { Update } from 'grammy/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const store = vi.hoisted(() => ({ claimMessage: vi.fn(), markMessageSent: vi.fn(), releaseMessage: vi.fn() }));
vi.mock('@/lib/promise/store', () => store);
const sendMessage = vi.hoisted(() => vi.fn());
vi.mock('grammy', async (original) => ({
  ...(await original<typeof import('grammy')>()),
  Api: class {
    sendMessage = sendMessage;
  },
}));

import { announceInvite, createBot, createChatToken, readChatToken } from '@/lib/promise/telegram';

beforeEach(() => {
  vi.stubEnv('TELEGRAM_WEBHOOK_SECRET', 'secret');
  vi.stubEnv('TELEGRAM_BOT_TOKEN', '1:test');
  vi.stubEnv('NEXT_PUBLIC_BASE_URL', 'https://example.com');
  for (const mock of [...Object.values(store), sendMessage]) mock.mockReset();
});

describe('group links', () => {
  it('only accepts a chat that the bot signed', () => {
    const token = createChatToken('-100123');
    expect(readChatToken(token)).toBe('-100123');
    expect(readChatToken(token.replace('-100123', '-100124'))).toBeNull();
    expect(readChatToken('-100123.')).toBeNull();
    vi.stubEnv('TELEGRAM_WEBHOOK_SECRET', 'other');
    expect(readChatToken(token)).toBeNull();
    vi.stubEnv('TELEGRAM_WEBHOOK_SECRET', '');
    expect(readChatToken(token)).toBeNull();
  });
});

describe('announcements', () => {
  const invite = { id: 'p1', telegram_chat_id: '-1', owner_name: 'Mina', title: 'run', invite_code: 'a b' };

  it('sends a message once', async () => {
    store.claimMessage.mockResolvedValueOnce('claimed').mockResolvedValueOnce('sent');
    await announceInvite(invite);
    await announceInvite(invite);
    expect(sendMessage).toHaveBeenCalledOnce();
    expect(store.markMessageSent).toHaveBeenCalledOnce();
    expect(JSON.stringify(sendMessage.mock.calls[0])).toContain('https://example.com/join/p1?code=a%20b');
  });

  it('can be sent again after Telegram was down, and never stops the caller', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    store.claimMessage.mockResolvedValue('claimed');
    sendMessage.mockRejectedValueOnce(new Error('down'));
    await expect(announceInvite(invite)).resolves.toBeUndefined();
    expect(store.releaseMessage).toHaveBeenCalledWith('p1', 'invite', 0);
    await announceInvite(invite);
    expect(sendMessage).toHaveBeenCalledTimes(2);
    expect(store.releaseMessage).toHaveBeenCalledOnce();
  });
});

it('/promise answers with a link that is tied to the group', async () => {
  const bot = createBot('1:test');
  bot.botInfo = { id: 1, is_bot: true, first_name: 'S', username: 's_bot' } as typeof bot.botInfo;
  const sent: unknown[] = [];
  bot.api.config.use(async (_next, method, payload) => {
    sent.push({ method, ...payload });
    return { ok: true, result: true } as never;
  });
  const text = '/promise';
  await bot.handleUpdate({
    update_id: 1,
    message: {
      message_id: 1,
      date: 0,
      text,
      chat: { id: -100123, type: 'supergroup', title: 'Friends' },
      from: { id: 2, is_bot: false, first_name: 'Mina' },
      entities: [{ type: 'bot_command', offset: 0, length: text.length }],
    },
  } as Update);
  const url = JSON.stringify(sent).match(/https:\/\/example\.com\/new\?chat=([^"]+)/);
  expect(readChatToken(decodeURIComponent(url?.[1] ?? ''))).toBe('-100123');
});
