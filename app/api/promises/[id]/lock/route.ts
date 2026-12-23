import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { ApiError, handle, loadPromise, readJson, requireOwner } from '@/lib/promise/api';
import { findCommitment, readCommitment, readReferees } from '@/lib/promise/chain';
import { listFriends, markLocked, termsOf } from '@/lib/promise/store';
import { announceLocked } from '@/lib/promise/telegram';
import { sameTerms, toContractTerms } from '@/lib/promise/terms';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const schema = z.object({ tx: z.string().regex(/^0x[0-9a-fA-F]{64}$/).transform((value) => value as `0x${string}`) });

/** Links a promise to its stake, after checking the chain. The caller's word is not enough. */
export async function POST(request: NextRequest, { params }: { params: { id: string } }): Promise<NextResponse> {
  return handle(async () => {
    const row = await loadPromise(params.id);
    requireOwner(request, row);
    if (row.locked_at) return {};
    const { tx } = await readJson(request, schema);

    const commitmentId = await findCommitment(tx, row.goal_hash);
    if (commitmentId === null) throw new ApiError('That transaction did not lock this promise', 400);

    const [chain, referees, friends] = await Promise.all([
      readCommitment(commitmentId),
      readReferees(commitmentId),
      listFriends(row.id),
    ]);
    if (!sameTerms(chain.terms, toContractTerms(termsOf(row), chain.staker)) || chain.amountWei !== BigInt(row.stake_wei)) {
      throw new ApiError('What was locked is not what this promise says', 400);
    }
    const known = new Set(friends.map((friend) => friend.address.toLowerCase()));
    if (referees.length !== known.size || referees.some((referee) => !known.has(referee.toLowerCase()))) {
      throw new ApiError('The judges changed while the stake was being locked', 409);
    }

    if (await markLocked(row.id, commitmentId, tx)) await announceLocked(row);
    return {};
  });
}
