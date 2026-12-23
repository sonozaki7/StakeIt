import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAddress, isAddress, zeroAddress, type Hex } from 'viem';
import { isGoalOwner } from '@/lib/webhook-auth';
import { getChain, getContractAddress } from './config';
import { findPromise, type PromiseRow } from './store';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
  }
}

export const addressSchema = z
  .string()
  .refine((value) => isAddress(value, { strict: false }) && value !== zeroAddress, 'Not an address')
  .transform((value) => getAddress(value));
export const signatureSchema = z.string().regex(/^0x[0-9a-fA-F]{130}$/).transform((value) => value as Hex);
// The contract accepts only the standard form of a signature: a low "s", and 27 or 28 at the end.
const HALF_ORDER = 0x7fffffffffffffffffffffffffffffff5d576e7357a4501ddfe92f46681b20a0n;

/**
 * Checks a signature as strictly as the contract does, so that every vote we
 * save can be delivered. `check` is allowed to throw on nonsense.
 */
export async function isSignedBy(signature: Hex, check: () => Promise<boolean>): Promise<boolean> {
  const s = BigInt(`0x${signature.slice(66, 130)}`);
  if (s === 0n || s > HALF_ORDER || !/(1b|1c)$/i.test(signature)) return false;
  return check().catch(() => false);
}

export const nameSchema = z.string().trim().min(1).max(40);

export async function readJson<T extends z.ZodType>(request: NextRequest, schema: T): Promise<z.infer<T>> {
  const result = schema.safeParse(await request.json().catch(() => null));
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new ApiError(`${issue.path.join('.') || 'Request'}: ${issue.message}`, 400);
  }
  return result.data;
}

export async function loadPromise(id: string): Promise<PromiseRow> {
  const row = z.string().uuid().safeParse(id).success ? await findPromise(id) : null;
  if (!row) throw new ApiError('Promise not found', 404);
  // After a new deployment, the numbers on the new contract mean other promises.
  if (row.commitment_id !== null && (row.chain_id !== getChain().id || row.contract_address !== getContractAddress())) {
    throw new ApiError(`This promise is held by an earlier contract, ${row.contract_address}`, 410);
  }
  return row;
}

export const isOwner = (request: NextRequest, row: PromiseRow): boolean =>
  isGoalOwner(request.headers, row.owner_token_hash);

export function requireOwner(request: NextRequest, row: PromiseRow): void {
  if (!isOwner(request, row)) throw new ApiError('Only the person who made this promise can do that', 403);
}

/** Runs a route and turns errors into JSON. Unexpected ones are logged, not shown. */
export async function handle(run: () => Promise<object>, status = 200): Promise<NextResponse> {
  try {
    return NextResponse.json({ success: true, ...(await run()) }, { status, headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (error instanceof ApiError) {
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    }
    console.error('API error:', error);
    return NextResponse.json({ success: false, error: 'Something went wrong. Please try again.' }, { status: 500 });
  }
}
