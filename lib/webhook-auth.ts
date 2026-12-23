import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import twilio from 'twilio';

function sha256(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}

/** Compares two strings without leaking, through timing, how much of them matched. */
export function safeEqual(a: string, b: string): boolean {
  return timingSafeEqual(sha256(a), sha256(b));
}

/**
 * Telegram sends back the secret we gave it in setWebhook with every update.
 * https://core.telegram.org/bots/api#setwebhook
 */
export function isFromTelegram(headers: Headers, secret: string): boolean {
  const sent = headers.get('x-telegram-bot-api-secret-token');
  return Boolean(secret) && sent !== null && safeEqual(sent, secret);
}

/**
 * Twilio signs the public URL plus every form field.
 * https://www.twilio.com/docs/usage/webhooks/webhooks-security
 */
export function isFromTwilio(
  headers: Headers,
  authToken: string,
  publicUrl: string,
  fields: Record<string, string>
): boolean {
  const signature = headers.get('x-twilio-signature');
  return Boolean(authToken) && signature !== null && twilio.validateRequest(authToken, signature, publicUrl, fields);
}

/**
 * The web app has no accounts. Whoever creates a goal gets a random token, kept
 * in their browser, and must send it to post progress. We store only its hash.
 */
export function createOwnerToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashOwnerToken(token) };
}

export function hashOwnerToken(token: string): string {
  return sha256(token).toString('hex');
}

export function isGoalOwner(headers: Headers, storedHash: string | null): boolean {
  const match = headers.get('authorization')?.match(/^Bearer ([\w-]{20,100})$/);
  return Boolean(storedHash && match && safeEqual(hashOwnerToken(match[1]), storedHash));
}
