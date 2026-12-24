import { NextRequest, NextResponse } from 'next/server';
import { detectImage, MAX_PHOTO_BYTES } from '@/lib/image';
import { ApiError, handle, loadPromise, requireOwner } from '@/lib/promise/api';
import { readCommitment } from '@/lib/promise/chain';
import { addEvidence } from '@/lib/promise/store';
import { finishedPeriods } from '@/lib/promise/terms';

export const dynamic = 'force-dynamic';

/** Form fields: note, photo, or both. They count for the current period. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  return handle(async () => {
    const row = await loadPromise((await params).id);
    requireOwner(request, row);
    if (row.commitment_id === null) throw new ApiError('Lock the stake first', 409);

    const form = await request.formData().catch(() => {
      throw new ApiError('Send a form with a note or a photo', 400);
    });
    const note = String(form.get('note') ?? '').trim();
    if (note.length > 1000) throw new ApiError('Notes can be up to 1,000 characters', 400);

    const file = form.get('photo');
    let photo: Parameters<typeof addEvidence>[3] = null;
    if (file instanceof Blob && file.size > 0) {
      if (file.size > MAX_PHOTO_BYTES) throw new ApiError('Photos can be up to 5 MB', 413);
      const bytes = Buffer.from(await file.arrayBuffer());
      const kind = detectImage(bytes);
      if (!kind) throw new ApiError('Photos must be JPEG, PNG or WebP', 415);
      photo = { bytes, kind };
    }
    if (!note && !photo) throw new ApiError('Add a note or a photo', 400);

    const chain = await readCommitment(BigInt(row.commitment_id));
    if (chain.now >= chain.votingEndsAt) throw new ApiError('This promise is over', 409);
    const current = finishedPeriods(chain.now, chain.startedAt, row.period_seconds, row.periods);
    await addEvidence(row.id, Math.min(current, row.periods - 1), note, photo);
    return {};
  }, 201);
}
