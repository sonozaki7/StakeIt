import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createGoal, createPayment, deleteGoal } from '@/lib/supabase';
import { createPromptPayCharge } from '@/lib/omise';
import { createOwnerToken } from '@/lib/webhook-auth';

// There is no userId, platform or groupId here on purpose. A caller could claim
// to be anyone, and the bot would post in a group they are not part of.
const createGoalSchema = z.object({
  goalName: z.string().trim().min(1).max(200),
  description: z.string().max(1000).optional(),
  stakeAmountThb: z.number().int().min(20).max(150_000),
  durationWeeks: z.number().int().min(1).max(52),
  userName: z.string().trim().min(1).max(60),
  penaltyType: z.enum(['delayed_refund', 'split_to_group', 'charity_donation', 'forfeited']).optional(),
  holdMonths: z.number().int().min(1).max(12).optional(),
});

export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!process.env.OMISE_SECRET_KEY || !process.env.OMISE_PUBLIC_KEY) {
    return NextResponse.json({ success: false, error: 'Payments are not set up' }, { status: 503 });
  }

  try {
    const validation = createGoalSchema.safeParse(await request.json().catch(() => null));
    if (!validation.success) {
      return NextResponse.json(
        { success: false, error: 'Validation failed', details: validation.error.flatten() },
        { status: 400 }
      );
    }

    const data = validation.data;
    const userId = `web_${crypto.randomUUID()}`;
    const owner = createOwnerToken();
    const goal = await createGoal({ ...data, platform: 'web', userId, ownerTokenHash: owner.hash });

    let charge;
    try {
      charge = await createPromptPayCharge(data.stakeAmountThb, goal.id, userId, `StakeIt: ${data.goalName}`);
      await createPayment(goal.id, data.stakeAmountThb, charge.qrCodeUrl, charge.chargeId);
    } catch (chargeError) {
      await deleteGoal(goal.id).catch((error) => console.error('Could not remove the unpaid goal:', error));
      throw chargeError;
    }

    return NextResponse.json(
      {
        success: true,
        // Shown once. The browser keeps it to post progress later.
        ownerToken: owner.token,
        goal: {
          id: goal.id,
          status: goal.status,
          paymentQrUrl: charge.qrCodeUrl,
          stakeAmountThb: goal.stake_amount_thb,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('API Error (POST /api/goals):', error);
    return NextResponse.json({ success: false, error: 'Could not create the goal' }, { status: 500 });
  }
}
