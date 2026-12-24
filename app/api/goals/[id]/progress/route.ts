import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { isTimestampRecent, parseExifFromBuffer } from '@/lib/exif';
import { detectImage, MAX_PHOTO_BYTES } from '@/lib/image';
import { createProgressUpdate, getGoal, uploadProgressPhoto } from '@/lib/supabase';
import { isGoalOwner } from '@/lib/webhook-auth';

const notesSchema = z.string().trim().max(1000);

function fail(error: string, status: number): NextResponse {
  return NextResponse.json({ success: false, error }, { status });
}

/** Form fields: notes, photo, or both. Needs the owner token from goal creation. */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  try {
    const id = z.string().uuid().safeParse((await params).id);
    const goal = id.success ? await getGoal(id.data) : null;
    if (!goal) return fail('Goal not found', 404);
    if (!isGoalOwner(request.headers, goal.owner_token_hash)) {
      return fail('Only the person who made this goal can post progress', 403);
    }
    if (goal.status !== 'active') return fail('Goal is not active', 400);

    const form = await request.formData();
    const notes = notesSchema.safeParse(form.get('notes') ?? '');
    if (!notes.success) return fail('Notes can be up to 1,000 characters', 400);

    const photo = form.get('photo');
    const photoPaths: string[] = [];
    const warnings: string[] = [];
    let takenAt: Date | null = null;

    if (photo instanceof Blob && photo.size > 0) {
      if (photo.size > MAX_PHOTO_BYTES) return fail('Photos can be up to 5 MB', 413);
      const bytes = Buffer.from(await photo.arrayBuffer());
      const kind = detectImage(bytes);
      if (!kind) return fail('Photos must be JPEG, PNG or WebP', 415);

      takenAt = parseExifFromBuffer(bytes).timestamp;
      if (!takenAt) warnings.push('The photo does not say when it was taken');
      else if (!isTimestampRecent(takenAt)) warnings.push('The photo is more than an hour old');
      photoPaths.push(await uploadProgressPhoto(goal.id, bytes, kind));
    }

    if (!notes.data && photoPaths.length === 0) return fail('Add a note or a photo', 400);

    await createProgressUpdate(goal.id, {
      userId: goal.user_id,
      weekNumber: goal.current_week,
      photoUrls: photoPaths,
      notes: notes.data || undefined,
      exifTimestamp: takenAt?.toISOString(),
    });

    return NextResponse.json({ success: true, warnings }, { status: 201 });
  } catch (error) {
    console.error('API Error (POST /api/goals/[id]/progress):', error);
    return fail('Could not save your progress', 500);
  }
}
