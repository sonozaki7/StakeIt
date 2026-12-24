import { NextRequest, NextResponse } from 'next/server';
import { verifyMessage } from 'viem';
import { z } from 'zod';
import { addressSchema, ApiError, handle, isSignedBy, loadPromise, nameSchema, readJson, requireOwner, signatureSchema } from '@/lib/promise/api';
import { addFriend, removeFriend } from '@/lib/promise/store';
import { joinMessage } from '@/lib/promise/votes';
import { safeEqual } from '@/lib/webhook-auth';

export const dynamic = 'force-dynamic';

interface Context {
  params: Promise<{ id: string }>;
}

const judgesFixed = (): ApiError => new ApiError('The stake is already locked, so the judges cannot change', 409);

const joinSchema = z.object({
  inviteCode: z.string().min(1).max(64),
  name: nameSchema,
  address: addressSchema,
  signature: signatureSchema,
});

/** A friend joins with the invite link. The signature proves they hold the key. */
export async function POST(request: NextRequest, { params }: Context): Promise<NextResponse> {
  return handle(async () => {
    const row = await loadPromise((await params).id);
    const { inviteCode, name, address, signature } = await readJson(request, joinSchema);
    if (!safeEqual(inviteCode, row.invite_code)) throw new ApiError('This invite link is not valid', 403);
    if (row.locked_at) throw judgesFixed();
    if (address === row.failure_address) throw new ApiError('A judge cannot be the one who gets the stake', 400);
    if (!(await isSignedBy(signature, () => verifyMessage({ address, message: joinMessage(row.id, name), signature })))) {
      throw new ApiError('The signature does not match', 403);
    }

    const result = await addFriend(row.id, address, name);
    if (result === 'locked') throw judgesFixed();
    if (result === 'full') throw new ApiError('This promise already has 9 judges', 409);
    return { result };
  }, 201);
}

/** The owner can remove a judge until the stake is locked. */
export async function DELETE(request: NextRequest, { params }: Context): Promise<NextResponse> {
  return handle(async () => {
    const row = await loadPromise((await params).id);
    requireOwner(request, row);
    if (row.locked_at) throw judgesFixed();
    const { address } = await readJson(request, z.object({ address: addressSchema }));
    if (!(await removeFriend(row.id, address))) throw judgesFixed();
    return {};
  });
}
