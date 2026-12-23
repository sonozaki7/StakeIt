import { NextRequest, NextResponse } from 'next/server';
import { verifyTypedData } from 'viem';
import { z } from 'zod';
import { addressSchema, ApiError, handle, loadPromise, readJson, signatureSchema } from '@/lib/promise/api';
import { readCommitment } from '@/lib/promise/chain';
import { listFriends, saveVote } from '@/lib/promise/store';
import { finishedPeriods } from '@/lib/promise/terms';
import { voteTypedData } from '@/lib/promise/votes';

export const dynamic = 'force-dynamic';

const CLOCK_DRIFT_MS = 10 * 60 * 1000;

const schema = z.object({
  address: addressSchema,
  period: z.number().int().min(0).max(51),
  kept: z.boolean(),
  revision: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  signature: signatureSchema,
});

/** Saves a signed vote. The worker delivers it to the contract. */
export async function POST(request: NextRequest, { params }: { params: { id: string } }): Promise<NextResponse> {
  return handle(async () => {
    const row = await loadPromise(params.id);
    if (row.commitment_id === null) throw new ApiError('The stake is not locked yet', 409);
    const vote = await readJson(request, schema);

    const friends = await listFriends(row.id);
    if (!friends.some((friend) => friend.address === vote.address)) {
      throw new ApiError('You are not a judge of this promise', 403);
    }
    // A vote from the far future could never be corrected.
    if (vote.revision > Date.now() + CLOCK_DRIFT_MS) throw new ApiError('Your device clock is wrong', 400);

    const commitmentId = BigInt(row.commitment_id);
    const signed = voteTypedData({
      commitmentId,
      period: vote.period,
      kept: vote.kept,
      revision: BigInt(vote.revision),
    });
    if (!(await verifyTypedData({ ...signed, address: vote.address, signature: vote.signature }))) {
      throw new ApiError('The signature does not match', 403);
    }

    const chain = await readCommitment(commitmentId);
    if (vote.period >= finishedPeriods(chain.now, chain.startedAt, row.period_seconds, row.periods)) {
      throw new ApiError('This one is not over yet', 409);
    }
    if (chain.settled || (chain.now >= chain.votingEndsAt && chain.outcome !== 'undecided')) {
      throw new ApiError('Voting is closed', 409);
    }

    const saved = await saveVote({ promise_id: row.id, ...vote });
    if (!saved) throw new ApiError('A newer vote is already saved', 409);
    return {};
  }, 201);
}
