import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { toPublicGoal } from '@/lib/public-goal';
import { getGoalWithDetails } from '@/lib/supabase';

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  try {
    const id = z.string().uuid().safeParse((await params).id);
    const goal = id.success ? await getGoalWithDetails(id.data) : null;
    if (!goal) {
      return NextResponse.json({ success: false, error: 'Goal not found' }, { status: 404 });
    }
    return NextResponse.json({ success: true, goal: toPublicGoal(goal) });
  } catch (error) {
    console.error('API Error (GET /api/goals/[id]):', error);
    return NextResponse.json({ success: false, error: 'Could not load the goal' }, { status: 500 });
  }
}
