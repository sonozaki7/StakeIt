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

const judgeMissing = (): ApiError =>
  new ApiError('A judge of that stake is not on this page. Ask them to open the invite link again, in the same browser.', 400);

/** Links a promise to its stake, after checking the chain. The caller's word is not enough. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  return handle(async () => {
    const row = await loadPromise((await params).id);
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
    const judges = new Set(referees.map((referee) => referee.toLowerCase()));
    const known = friends.filter((friend) => judges.has(friend.address.toLowerCase()));
    if (known.length !== judges.size) throw judgeMissing();

    // The contract has the final list. This also drops anyone who joined while it was being locked.
    const result = await markLocked(row.id, commitmentId, tx, known.map((friend) => friend.address));
    if (result === 'judge-missing') throw judgeMissing();
    if (result === 'locked') await announceLocked(row);
    return {};
  });
}
