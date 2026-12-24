import { randomBytes } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { bytesToHex, formatEther, parseEther } from 'viem';
import { z } from 'zod';
import { daysIn, GITHUB_NAME, githubTitle } from '@/lib/github';
import { addressSchema, ApiError, handle, nameSchema, readJson } from '@/lib/promise/api';
import { readMaxStake } from '@/lib/promise/chain';
import { getContractAddress } from '@/lib/promise/config';
import { insertPromise } from '@/lib/promise/store';
import { announceInvite, readChatToken } from '@/lib/promise/telegram';
import { hashGoal, periodName } from '@/lib/promise/terms';
import { repsTitle } from '@/lib/reps/words';
import { createOwnerToken } from '@/lib/webhook-auth';

export const dynamic = 'force-dynamic';

const DAY = 86_400;

const schema = z
  .object({
    ownerName: nameSchema,
    // For an exercise or GitHub the server writes the title, so that it always says what is counted.
    title: z.string().trim().max(140).default(''),
    exercise: z.enum(['squat', 'pullup']).nullable().default(null),
    repsTarget: z.number().int().min(1).max(10_000).nullable().default(null),
    github: z
      .object({
        name: z.string().trim().regex(GITHUB_NAME, 'This is not a GitHub name'),
        days: z.number().int().min(1).max(31),
      })
      .nullable()
      .default(null),
    periodSeconds: z.number().int().min(60).max(31 * DAY),
    votingSeconds: z.number().int().min(60).max(30 * DAY),
    periods: z.number().int().min(1).max(52),
    requiredKept: z.number().int().min(1).max(52),
    failureKind: z.enum(['address', 'burn', 'lock']),
    failureAddress: addressSchema.nullable().default(null),
    lockSeconds: z.number().int().min(0).max(4 * 365 * DAY).default(0),
    stakeEth: z.string().regex(/^\d{1,3}(\.\d{1,18})?$/, 'Enter an amount such as 0.001'),
    chatToken: z.string().max(200).optional(),
  })
  .refine((p) => p.exercise !== null || p.github !== null || p.title !== '', { path: ['title'], message: 'Write down your promise' })
  .refine((p) => (p.exercise === null) === (p.repsTarget === null), {
    path: ['repsTarget'],
    message: 'Say how many you will do',
  })
  .refine((p) => p.exercise === null || p.github === null, { path: ['github'], message: 'Choose one kind of promise' })
  .refine((p) => p.github === null || p.github.days <= daysIn(p.periodSeconds), {
    path: ['github'],
    message: 'There are not that many days',
  })
  .refine((p) => p.requiredKept <= p.periods, { path: ['requiredKept'], message: 'Cannot be more than the total' })
  .refine((p) => (p.failureKind === 'address') === (p.failureAddress !== null), {
    path: ['failureAddress'],
    message: 'Enter the address that gets the stake',
  })
  .refine((p) => (p.failureKind === 'lock' ? p.lockSeconds >= 30 * DAY : p.lockSeconds === 0), {
    path: ['lockSeconds'],
    message: 'Must be at least 30 days',
  });

export async function POST(request: NextRequest): Promise<NextResponse> {
  return handle(async () => {
    const input = await readJson(request, schema);
    const stakeWei = parseEther(input.stakeEth);
    if (stakeWei === 0n) throw new ApiError('The stake must be more than zero', 400);
    // The contract refuses these too, but by then the promise could no longer be changed.
    const maxStake = await readMaxStake();
    if (stakeWei > maxStake) throw new ApiError(`The most you can stake is ${formatEther(maxStake)} ETH`, 400);
    if (input.failureAddress === getContractAddress()) {
      throw new ApiError('The stake cannot go to the StakeIt contract itself', 400);
    }

    const chatId = input.chatToken ? readChatToken(input.chatToken) : null;
    if (input.chatToken && !chatId) throw new ApiError('This Telegram link is not valid. Send /promise again.', 400);

    const id = crypto.randomUUID();
    const owner = createOwnerToken();
    const salt = bytesToHex(randomBytes(32));
    let { title } = input;
    if (input.exercise && input.repsTarget) title = repsTitle(input.exercise, input.repsTarget, periodName(input.periodSeconds));
    if (input.github) title = githubTitle(input.github, input.periodSeconds);
    const inviteCode = randomBytes(12).toString('base64url');

    const row = {
      id,
      owner_token_hash: owner.hash,
      invite_code: inviteCode,
      owner_name: input.ownerName,
      title,
      exercise: input.exercise,
      reps_target: input.repsTarget,
      github_name: input.github?.name ?? null,
      github_days: input.github?.days ?? null,
      salt,
      goal_hash: hashGoal(title, salt),
      period_seconds: input.periodSeconds,
      voting_seconds: input.votingSeconds,
      lock_seconds: input.lockSeconds,
      periods: input.periods,
      required_kept: input.requiredKept,
      failure_kind: input.failureKind,
      failure_address: input.failureAddress,
      stake_wei: stakeWei.toString(),
      telegram_chat_id: chatId,
    };
    await insertPromise(row);

    await announceInvite(row);
    return { id, ownerToken: owner.token };
  }, 201);
}
