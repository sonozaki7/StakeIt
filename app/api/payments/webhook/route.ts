import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getPaidCharge } from '@/lib/omise';
import { completePayment } from '@/lib/supabase';
import { Goal } from '@/types';

// Only the charge ID is used. Everything else is looked up at Omise.
const eventSchema = z.object({
  key: z.literal('charge.complete'),
  data: z.object({ id: z.string().regex(/^chrg_[a-z0-9_]+$/).max(100) }),
});

async function notifyActivation(goal: Goal): Promise<void> {
  try {
    if (goal.platform === 'telegram' && goal.group_id) {
      const { notifyGoalActivated } = await import('@/lib/telegram');
      await notifyGoalActivated(goal);
    } else if (goal.platform === 'whatsapp') {
      const { notifyWhatsAppGoalActivated } = await import('@/lib/whatsapp');
      await notifyWhatsAppGoalActivated(goal);
    }
  } catch (error) {
    // The goal has started. A failed message must not make Omise send this again.
    console.error('Could not announce the goal:', error);
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!process.env.OMISE_SECRET_KEY) {
    return NextResponse.json({ success: false, error: 'Payments are not set up' }, { status: 503 });
  }

  try {
    const event = eventSchema.safeParse(await request.json().catch(() => null));
    if (!event.success) {
      // Omise sends many event types. Accept the ones we don't use.
      return NextResponse.json({ received: true });
    }

    const charge = await getPaidCharge(event.data.data.id);
    const goal = charge && (await completePayment(charge));
    if (goal) await notifyActivation(goal);

    return NextResponse.json({ received: true });
  } catch (error) {
    console.error('Payment webhook error:', error);
    // Not a 200, so that Omise tries again.
    return NextResponse.json({ success: false, error: 'Could not confirm the payment' }, { status: 500 });
  }
}
