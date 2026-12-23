import { NextRequest, NextResponse } from 'next/server';
import { ApiError, handle } from '@/lib/promise/api';
import { runWorker } from '@/lib/promise/worker';
import { safeEqual } from '@/lib/webhook-auth';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** Call this every few minutes from a scheduler, with "Authorization: Bearer $CRON_SECRET". */
export async function GET(request: NextRequest): Promise<NextResponse> {
  return handle(async () => {
    const secret = process.env.CRON_SECRET;
    if (!secret) throw new ApiError('CRON_SECRET is not set', 503);
    if (!safeEqual(request.headers.get('authorization') ?? '', `Bearer ${secret}`)) throw new ApiError('Unauthorized', 401);
    return { report: await runWorker() };
  });
}
