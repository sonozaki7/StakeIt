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
    // Loaded here because creating the bot needs a token.
    const { handleTelegramWebhook } = await import('@/lib/telegram');
    return await handleTelegramWebhook(request);
  } catch (error) {
    console.error('Telegram webhook error:', error);
    return NextResponse.json({ success: false, error: 'Webhook failed' }, { status: 500 });
  }
}

export async function GET(): Promise<NextResponse> {
  return NextResponse.json({ status: 'ok', endpoint: 'Telegram Bot Webhook' });
}
