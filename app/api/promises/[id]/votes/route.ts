import { NextRequest, NextResponse } from 'next/server';
import { verifyTypedData } from 'viem';
import { z } from 'zod';
import { addressSchema, ApiError, handle, isSignedBy, loadPromise, readJson, signatureSchema } from '@/lib/promise/api';
import { getRelayer, readCommitment } from '@/lib/promise/chain';
import { listFriends, saveVote } from '@/lib/promise/store';
import { finishedPeriods } from '@/lib/promise/terms';
import { voteTypedData } from '@/lib/promise/votes';
import { DELIVER_NOW_SECONDS, deliverNow } from '@/lib/promise/worker';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const CLOCK_DRIFT_MS = 10 * 60 * 1000;

const schema = z.object({
  address: addressSchema,
  period: z.number().int().min(0).max(51),
  kept: z.boolean(),
  revision: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  signature: signatureSchema,
});

/**
 * Saves a signed vote. The worker delivers it to the contract. If there is no time
 * left to wait, this does it at once and says whether it worked. The same vote can
 * be sent again.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  return handle(async () => {
    const row = await loadPromise((await params).id);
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
    const check = (): Promise<boolean> => verifyTypedData({ ...signed, address: vote.address, signature: vote.signature });
    if (!(await isSignedBy(vote.signature, check))) {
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
    if (saved === 'older') throw new ApiError('A newer vote is already saved', 409);
    if (saved === 'limit') throw new ApiError('You have already changed this vote 10 times', 429);

    const relayer = getRelayer();
    if (relayer && chain.now >= chain.votingEndsAt - DELIVER_NOW_SECONDS) {
      const delivered = await deliverNow(relayer, row, { promise_id: row.id, ...vote });
      return { delivered };
    }
    return {};
  }, 201);
}
