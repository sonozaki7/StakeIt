import { NextRequest, NextResponse } from 'next/server';
import { isFromTelegram } from '@/lib/webhook-auth';

export async function POST(request: NextRequest): Promise<Response> {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!process.env.TELEGRAM_BOT_TOKEN || !secret) {
    return NextResponse.json({ success: false, error: 'Telegram is not set up' }, { status: 503 });
  }
  if (!isFromTelegram(request.headers, secret)) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    if (process.env.LEGACY_BAHT_BOT === '1') {
      // The first prototype's bot, with PromptPay stakes. Off unless you ask for it.
      const { handleTelegramWebhook } = await import('@/lib/telegram');
      return await handleTelegramWebhook(request);
    }
    const { handleTelegramUpdate } = await import('@/lib/promise/telegram');
    return await handleTelegramUpdate(request, process.env.TELEGRAM_BOT_TOKEN);
  } catch (error) {
    console.error('Telegram webhook error:', error);
    return NextResponse.json({ success: false, error: 'Webhook failed' }, { status: 500 });
  }
}

export async function GET(): Promise<NextResponse> {
  return NextResponse.json({ status: 'ok', endpoint: 'Telegram Bot Webhook' });
}
