import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { detectClip, MAX_CLIP_BYTES } from '@/lib/clip';
import { detectImage, MAX_PHOTO_BYTES } from '@/lib/image';
import { MAX_SET_REPS } from '@/lib/reps/counter';
import { ApiError, handle, loadPromise, requireOwner } from '@/lib/promise/api';
import { readCommitment } from '@/lib/promise/chain';
import { addEvidence } from '@/lib/promise/store';
import { finishedPeriods } from '@/lib/promise/terms';

export const dynamic = 'force-dynamic';

/** Nobody does a full squat or pull-up faster than this. */
const FASTEST_REP_SECONDS = 0.6;

const schema = z
  .object({
    note: z.string().trim().max(1000, 'Notes can be up to 1,000 characters').default(''),
    reps: z.coerce.number().int().min(1).max(MAX_SET_REPS, `One set can have up to ${MAX_SET_REPS} repetitions`).optional(),
    seconds: z.coerce.number().int().min(1).max(3600).optional(),
  })
  .refine((set) => (set.reps === undefined) === (set.seconds === undefined), 'Send the count and the time together')
  .refine((set) => !set.reps || !set.seconds || set.reps * FASTEST_REP_SECONDS <= set.seconds + 1, 'Nobody is that fast');

async function readFile<Kind>(
  value: FormDataEntryValue | null,
  maxBytes: number,
  detect: (bytes: Buffer) => Kind | null,
  errors: { size: string; kind: string }
): Promise<{ bytes: Buffer; kind: Kind } | null> {
  if (value === null) return null;
  if (!(value instanceof Blob)) throw new ApiError('Send photos and clips as files', 400);
  if (value.size === 0) return null;
  if (value.size > maxBytes) throw new ApiError(errors.size, 413);
  const bytes = Buffer.from(await value.arrayBuffer());
  const kind = detect(bytes);
  if (!kind) throw new ApiError(errors.kind, 415);
  return { bytes, kind };
}

/**
 * Form fields: note, photo, or a set of repetitions (reps and seconds, with a
 * photo or clip if the owner wants). They count for the current period.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  return handle(async () => {
    const row = await loadPromise((await params).id);
    requireOwner(request, row);
    if (row.commitment_id === null) throw new ApiError('Lock the stake first', 409);

    const form = await request.formData().catch(() => {
      throw new ApiError('Send a form with a note, a photo or a set', 400);
    });
    const fields = schema.safeParse({
      note: form.get('note') ?? undefined,
      reps: form.get('reps') ?? undefined,
      seconds: form.get('seconds') ?? undefined,
    });
    if (!fields.success) throw new ApiError(fields.error.issues[0].message, 400);
    const { note, reps, seconds } = fields.data;
    if (reps && !row.exercise) throw new ApiError('This promise is not about an exercise', 400);

    const photo = await readFile(form.get('photo'), MAX_PHOTO_BYTES, detectImage, {
      size: 'Photos can be up to 5 MB',
      kind: 'Photos must be JPEG, PNG or WebP',
    });
    const clip = await readFile(form.get('clip'), MAX_CLIP_BYTES, detectClip, {
      size: 'Clips can be up to 4 MB',
      kind: 'Clips must be MP4 or WebM',
    });
    if (clip && !reps) throw new ApiError('A clip needs a count', 400);
    if (!note && !photo && !reps) throw new ApiError('Add a note or a photo', 400);

    const chain = await readCommitment(BigInt(row.commitment_id));
    if (chain.now >= chain.votingEndsAt) throw new ApiError('This promise is over', 409);
    const current = finishedPeriods(chain.now, chain.startedAt, row.period_seconds, row.periods);
    await addEvidence(row.id, Math.min(current, row.periods - 1), {
      note,
      photo,
      set: reps && seconds ? { reps, seconds, clip } : null,
    });
    return {};
  }, 201);
}
