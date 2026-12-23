import { NextRequest, NextResponse } from 'next/server';
import { createTestClient, http } from 'viem';
import { z } from 'zod';
import { ApiError, handle, readJson } from '@/lib/promise/api';
import { getPublicClient } from '@/lib/promise/chain';
import { getChain, IS_DEMO, PUBLIC_RPC_URL } from '@/lib/promise/config';
import { runWorker } from '@/lib/promise/worker';

export const dynamic = 'force-dynamic';

/** Local demo only: moves the clock of the local chain, so a month takes a second. */
export async function POST(request: NextRequest): Promise<NextResponse> {
  return handle(async () => {
    if (!IS_DEMO || (await getPublicClient().getChainId()) !== getChain().id) throw new ApiError('Not found', 404);
    const { seconds } = await readJson(request, z.object({ seconds: z.number().int().min(0).max(5 * 365 * 86_400) }));
    const chain = createTestClient({ chain: getChain(), mode: 'anvil', transport: http(PUBLIC_RPC_URL, { fetchOptions: { cache: 'no-store' } }) });
    if (seconds > 0) await chain.increaseTime({ seconds });
    await chain.mine({ blocks: 1 });
    return { report: await runWorker() };
  });
}
