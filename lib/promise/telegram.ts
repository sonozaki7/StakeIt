import 'server-only';
import { createHmac } from 'crypto';
import { Api, Bot, InlineKeyboard, webhookCallback } from 'grammy';
import { formatEther } from 'viem';
import { safeEqual } from '@/lib/webhook-auth';
import { claimMessage, markMessageSent, releaseMessage, type MessageKind, type PromiseRow } from './store';
import { periodName, plural } from './terms';

const baseUrl = (): string => process.env.NEXT_PUBLIC_BASE_URL || 'http://localhost:3000';

// ------------------------------------------------------------ group links

function signChat(chatId: string, secret: string): string {
  return createHmac('sha256', secret).update(`chat:${chatId}`).digest('base64url').slice(0, 32);
}

/** Ties the web form to a group. Signed, so nobody can make the bot post in a group they are not in. */
export function createChatToken(chatId: string): string {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!secret) throw new Error('TELEGRAM_WEBHOOK_SECRET is not set');
  return `${chatId}.${signChat(chatId, secret)}`;
}

export function readChatToken(token: string): string | null {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  const match = token.match(/^(-?\d{1,20})\.([\w-]{32})$/);
  return secret && match && safeEqual(match[2], signChat(match[1], secret)) ? match[1] : null;
}

// --------------------------------------------------------------- messages

/**
 * Sends a message once. Returns false if it is not sent yet. The worker calls this again
 * on every run, so a failed message goes out later.
 */
async function announce(
  promiseId: string,
  chatId: string | null,
  kind: MessageKind,
  period: number,
  text: string,
  button: { label: string; path: string }
): Promise<boolean> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token || !chatId) return true;
  try {
    const claim = await claimMessage(promiseId, kind, period);
    if (claim !== 'claimed') return claim === 'sent';
    try {
      const keyboard = new InlineKeyboard().url(button.label, `${baseUrl()}${button.path}`);
      await new Api(token).sendMessage(chatId, text, { reply_markup: keyboard });
    } catch (error) {
      await releaseMessage(promiseId, kind, period);
      throw error;
    }
    await markMessageSent(promiseId, kind, period);
    return true;
  } catch (error) {
    console.error(`Could not send the "${kind}" message for ${promiseId}:`, error);
    return false;
  }
}

type Invite = Pick<PromiseRow, 'id' | 'telegram_chat_id' | 'owner_name' | 'title' | 'invite_code'>;

export async function announceInvite(row: Invite): Promise<void> {
  await announce(
    row.id,
    row.telegram_chat_id,
    'invite',
    0,
    `🚩 ${row.owner_name} wants to make a promise:\n\n“${row.title}”\n\nWill you judge it? You need no wallet and no money.`,
    { label: 'Be a judge', path: `/join/${row.id}?code=${encodeURIComponent(row.invite_code)}` }
  );
}

export async function announceLocked(row: PromiseRow): Promise<void> {
  const unit = periodName(row.period_seconds);
  await announce(
    row.id,
    row.telegram_chat_id,
    'locked',
    0,
    `🔒 ${row.owner_name} locked ${formatEther(BigInt(row.stake_wei))} test ETH behind “${row.title}”.\n\n` +
      `${plural(row.periods, unit)}, and at least ${row.required_kept} must be kept. Nobody can take the stake out early.`,
    { label: 'See the promise', path: `/p/${row.id}` }
  );
}

export async function askForVotes(row: PromiseRow, period: number): Promise<void> {
  const unit = periodName(row.period_seconds);
  await announce(
    row.id,
    row.telegram_chat_id,
    'vote',
    period,
    `🚩 ${unit[0].toUpperCase()}${unit.slice(1)} ${period + 1} of ${row.periods} is over.\n\nDid ${row.owner_name} keep this promise?\n“${row.title}”`,
    { label: 'Vote', path: `/p/${row.id}` }
  );
}

export async function announceSettled(row: PromiseRow, outcome: 'kept' | 'broken' | 'undecided'): Promise<boolean> {
  const text = {
    kept: `🚩 ${row.owner_name} kept the promise “${row.title}”. The whole stake went back.`,
    broken: `${row.owner_name} did not keep the promise “${row.title}”. The stake went where ${row.owner_name} chose at the start.`,
    undecided: `The judges did not decide on “${row.title}”, so the whole stake went back to ${row.owner_name}.`,
  }[outcome];
  return announce(row.id, row.telegram_chat_id, 'settled', 0, text, { label: 'See the result', path: `/p/${row.id}` });
}

// -------------------------------------------------------------------- bot

const HELP =
  'StakeIt puts something real behind a promise you make to yourself.\n\n' +
  '/promise – make a promise in this group\n\n' +
  '1. Write your promise and pick a stake.\n' +
  '2. Friends in this group join as judges.\n' +
  '3. You lock the stake in a smart contract.\n' +
  '4. I ask the judges after every round, and the contract pays out at the end.\n\n' +
  'Test network only. The coins have no value.';

export function createBot(token: string): Bot {
  const bot = new Bot(token);
  bot.command(['start', 'help'], (ctx) => ctx.reply(HELP));
  bot.command('promise', async (ctx) => {
    const url = `${baseUrl()}/new?chat=${encodeURIComponent(createChatToken(String(ctx.chat.id)))}`;
    const where = ctx.chat.type === 'private' ? 'Your judges can join with a link.' : 'Your judges will be asked here.';
    await ctx.reply(`What will you promise? ${where}`, {
      reply_markup: new InlineKeyboard().url('Make a promise', url),
    });
  });
  bot.catch((error) => console.error('Telegram bot error:', error));
  return bot;
}

export function handleTelegramUpdate(request: Request, token: string): Promise<Response> {
  return webhookCallback(createBot(token), 'std/http')(request);
}
