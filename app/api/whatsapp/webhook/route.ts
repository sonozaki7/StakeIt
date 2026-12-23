import { NextRequest, NextResponse } from 'next/server';
import { handleWhatsAppMessage } from '@/lib/whatsapp';
import { isFromTwilio } from '@/lib/webhook-auth';

export async function POST(request: NextRequest): Promise<NextResponse> {
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL;
  if (!authToken || !baseUrl) {
    return NextResponse.json({ success: false, error: 'WhatsApp is not set up' }, { status: 503 });
  }

  try {
    const formData = await request.formData();
    const fields: Record<string, string> = {};
    formData.forEach((value, key) => {
      if (typeof value === 'string') fields[key] = value;
    });
    // Twilio signs the address it called, which behind a proxy is not request.url.
    const publicUrl = new URL('/api/whatsapp/webhook', baseUrl).toString();
    if (!isFromTwilio(request.headers, authToken, publicUrl, fields)) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const from = formData.get('From') as string;
    const MAX_BODY_LENGTH = 1000;
    const rawBody = formData.get('Body') as string;
    const body = rawBody ? rawBody.slice(0, MAX_BODY_LENGTH) : rawBody;
    const profileName = formData.get('ProfileName') as string | undefined;

    if (!from || !body) {
      return new NextResponse(
        `<?xml version="1.0" encoding="UTF-8"?><Response><Message>Invalid request</Message></Response>`,
        { headers: { 'Content-Type': 'text/xml' } }
      );
    }

    const response = await handleWhatsAppMessage(from, body, profileName || undefined);

    return new NextResponse(
      `<?xml version="1.0" encoding="UTF-8"?><Response><Message>${escapeXml(response)}</Message></Response>`,
      { headers: { 'Content-Type': 'text/xml' } }
    );
  } catch (error) {
    console.error('WhatsApp webhook error:', error);
    return new NextResponse(
      `<?xml version="1.0" encoding="UTF-8"?><Response><Message>An error occurred. Please try again.</Message></Response>`,
      { headers: { 'Content-Type': 'text/xml' } }
    );
  }
}

export async function GET(): Promise<NextResponse> {
  return NextResponse.json({
    status: 'ok',
    endpoint: 'WhatsApp Bot Webhook',
  });
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
