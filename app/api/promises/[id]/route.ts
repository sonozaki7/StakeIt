import { NextRequest, NextResponse } from 'next/server';
import { handle, isOwner, loadPromise } from '@/lib/promise/api';
import { buildView } from '@/lib/promise/view';

export const dynamic = 'force-dynamic';

interface Context {
  params: Promise<{ id: string }>;
}

export async function GET(request: NextRequest, { params }: Context): Promise<NextResponse> {
  return handle(async () => {
    const row = await loadPromise((await params).id);
    return { promise: await buildView(row, isOwner(request, row)) };
  });
}
