import 'server-only';
import type { Address, Hex } from 'viem';
import type { ClipKind } from '@/lib/clip';
import type { ImageKind } from '@/lib/image';
import type { Exercise } from '@/lib/reps/counter';
import { getClient, signPhotos, uploadProgressPhoto } from '@/lib/supabase';
import { getContractAddress, getChain, MAX_FRIENDS } from './config';
import type { FailureKind, PromiseTerms } from './terms';

export interface PromiseRow {
  id: string;
  owner_token_hash: string;
  invite_code: string;
  owner_name: string;
  title: string;
  exercise: Exercise | null;
  reps_target: number | null;
  github_name: string | null;
  github_days: number | null;
  salt: Hex;
  goal_hash: Hex;
  period_seconds: number;
  voting_seconds: number;
  lock_seconds: number;
  periods: number;
  required_kept: number;
  failure_kind: FailureKind;
  failure_address: Address | null;
  stake_wei: string;
  telegram_chat_id: string | null;
  chain_id: number | null;
  contract_address: string | null;
  commitment_id: number | null;
  lock_tx: Hex | null;
  locked_at: string | null;
  settled_at: string | null;
  checked_at: string | null;
  created_at: string;
}

export interface FriendRow {
  promise_id: string;
  address: Address;
  name: string;
  seat: number;
}

export interface VoteRow {
  promise_id: string;
  period: number;
  address: Address;
  kept: boolean;
  revision: number;
  signature: Hex;
}

export interface EvidenceRow {
  id: string;
  promise_id: string;
  period: number;
  note: string;
  photo_path: string | null;
  reps: number | null;
  seconds: number | null;
  clip_path: string | null;
  created_at: string;
}

export type MessageKind = 'invite' | 'locked' | 'vote' | 'settled';

const UNIQUE_VIOLATION = '23505';
// Raised by our own database functions.
const JUDGES_FIXED = 'SI001';
const JUDGE_MISSING = 'SI002';
// numeric and bigint columns are read as text, so no digits are lost.
const PROMISE_COLUMNS = '*, stake_wei::text';

export function termsOf(row: PromiseRow): PromiseTerms {
  return {
    goalHash: row.goal_hash,
    periodSeconds: row.period_seconds,
    votingSeconds: row.voting_seconds,
    lockSeconds: row.lock_seconds,
    periods: row.periods,
    requiredKept: row.required_kept,
    failureKind: row.failure_kind,
    failureAddress: row.failure_address,
  };
}

export type NewPromise = Omit<
  PromiseRow,
  'chain_id' | 'contract_address' | 'commitment_id' | 'lock_tx' | 'locked_at' | 'settled_at' | 'checked_at' | 'created_at'
>;

export async function insertPromise(row: NewPromise): Promise<void> {
  const { error } = await getClient().from('promises').insert(row);
  if (error) throw error;
}

export async function findPromise(id: string): Promise<PromiseRow | null> {
  const { data, error } = await getClient().from('promises').select(PROMISE_COLUMNS).eq('id', id).maybeSingle();
  if (error) throw error;
  return data as unknown as PromiseRow | null;
}

/** Locked promises that are not paid out yet, starting with those that waited longest for a check. */
export async function listOpenPromises(limit: number): Promise<PromiseRow[]> {
  const { data, error } = await getClient()
    .from('promises')
    .select(PROMISE_COLUMNS)
    .not('locked_at', 'is', null)
    .is('settled_at', null)
    .eq('chain_id', getChain().id)
    .eq('contract_address', getContractAddress())
    .order('checked_at', { ascending: true, nullsFirst: true })
    .limit(limit);
  if (error) throw error;
  return data as unknown as PromiseRow[];
}

export type LockResult = 'locked' | 'already-locked' | 'judge-missing';

/** Links the stake and fixes the judges in one step. */
export async function markLocked(id: string, commitmentId: bigint, tx: Hex, judges: Address[]): Promise<LockResult> {
  const { data, error } = await getClient().rpc('lock_promise', {
    p_promise_id: id,
    p_chain_id: getChain().id,
    p_contract_address: getContractAddress(),
    p_commitment_id: Number(commitmentId),
    p_tx: tx,
    p_judges: judges,
  });
  if (error?.code === JUDGE_MISSING) return 'judge-missing';
  if (error) throw error;
  return data ? 'locked' : 'already-locked';
}

/** Promises from the last day that wait for judges in a Telegram group. */
export async function listNewInvites(): Promise<PromiseRow[]> {
  const { data, error } = await getClient()
    .from('promises')
    .select(PROMISE_COLUMNS)
    .is('locked_at', null)
    .not('telegram_chat_id', 'is', null)
    .gt('created_at', new Date(Date.now() - 86_400_000).toISOString())
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) throw error;
  return data as unknown as PromiseRow[];
}

/**
 * Only one process may use the relayer at a time. Claiming again with the same
 * name extends the claim, and zero seconds gives it back. An urgent claim goes
 * before the next step of whoever has the relayer now.
 */
export async function claimRelayer(holder: string, seconds: number, urgent = false): Promise<boolean> {
  const { data, error } = await getClient().rpc('claim_relayer', {
    p_holder: holder,
    p_seconds: seconds,
    p_urgent: urgent,
  });
  if (error) throw error;
  return data as boolean;
}

export async function markChecked(id: string): Promise<void> {
  const { error } = await getClient().from('promises').update({ checked_at: new Date().toISOString() }).eq('id', id);
  if (error) throw error;
}

export async function markSettled(id: string): Promise<void> {
  const { error } = await getClient()
    .from('promises')
    .update({ settled_at: new Date().toISOString() })
    .eq('id', id)
    .is('settled_at', null);
  if (error) throw error;
}

export async function listFriends(promiseId: string): Promise<FriendRow[]> {
  const { data, error } = await getClient().from('promise_friends').select('*').eq('promise_id', promiseId).order('seat');
  if (error) throw error;
  return data as FriendRow[];
}

export type JoinResult = 'joined' | 'already-joined' | 'full' | 'locked';

/** The database allows one friend per seat, so two people joining at once cannot overfill it. */
export async function addFriend(promiseId: string, address: Address, name: string): Promise<JoinResult> {
  for (let attempt = 0; attempt < MAX_FRIENDS; attempt++) {
    const friends = await listFriends(promiseId);
    if (friends.some((friend) => friend.address === address)) return 'already-joined';
    const taken = new Set(friends.map((friend) => friend.seat));
    const seat = Array.from({ length: MAX_FRIENDS }, (_, i) => i + 1).find((n) => !taken.has(n));
    if (!seat) return 'full';
    const { error } = await getClient().from('promise_friends').insert({ promise_id: promiseId, address, name, seat });
    if (!error) return 'joined';
    if (error.code === JUDGES_FIXED) return 'locked';
    if (error.code !== UNIQUE_VIOLATION) throw error;
  }
  return 'full';
}

/** Returns false if the stake is locked, because the judges are fixed then. */
export async function removeFriend(promiseId: string, address: Address): Promise<boolean> {
  const { error } = await getClient().from('promise_friends').delete().eq('promise_id', promiseId).eq('address', address);
  if (error && error.code !== JUDGES_FIXED) throw error;
  return !error;
}

export async function listVotes(promiseId: string): Promise<VoteRow[]> {
  const { data, error } = await getClient().from('promise_votes').select('*').eq('promise_id', promiseId).order('period');
  if (error) throw error;
  return data as VoteRow[];
}

export type SaveVoteResult = 'saved' | 'older' | 'limit';

/** Keeps the newest version of a vote. Each vote can be changed 10 times. */
export async function saveVote(vote: VoteRow): Promise<SaveVoteResult> {
  const { data, error } = await getClient().rpc('save_vote', {
    p_promise_id: vote.promise_id,
    p_period: vote.period,
    p_address: vote.address,
    p_kept: vote.kept,
    p_revision: vote.revision,
    p_signature: vote.signature,
  });
  if (error) throw error;
  return data as SaveVoteResult;
}

export interface Evidence {
  id: string;
  period: number;
  note: string;
  photoUrl: string | null;
  /** One set, counted by the owner's phone. */
  set: { reps: number; seconds: number; clipUrl: string | null } | null;
  createdAt: string;
}

export async function listEvidence(promiseId: string): Promise<Evidence[]> {
  const { data, error } = await getClient()
    .from('promise_evidence')
    .select('*')
    .eq('promise_id', promiseId)
    .order('created_at');
  if (error) throw error;
  const rows = data as EvidenceRow[];
  const links = await signPhotos(rows.flatMap((row) => [row.photo_path, row.clip_path].filter((path) => path !== null)));
  return rows.map((row) => ({
    id: row.id,
    period: row.period,
    note: row.note,
    photoUrl: row.photo_path ? links.get(row.photo_path) ?? null : null,
    set:
      row.reps && row.seconds
        ? { reps: row.reps, seconds: row.seconds, clipUrl: row.clip_path ? links.get(row.clip_path) ?? null : null }
        : null,
    createdAt: row.created_at,
  }));
}

export interface NewEvidence {
  note: string;
  photo: { bytes: Buffer; kind: ImageKind } | null;
  set: { reps: number; seconds: number; clip: { bytes: Buffer; kind: ClipKind } | null } | null;
}

export async function addEvidence(promiseId: string, period: number, { note, photo, set }: NewEvidence): Promise<void> {
  const [photoPath, clipPath] = await Promise.all(
    [photo, set?.clip].map((file) => (file ? uploadProgressPhoto(promiseId, file.bytes, file.kind) : null))
  );
  const { error } = await getClient().from('promise_evidence').insert({
    promise_id: promiseId,
    period,
    note,
    photo_path: photoPath,
    reps: set?.reps ?? null,
    seconds: set?.seconds ?? null,
    clip_path: clipPath,
  });
  if (error) throw error;
}

export type ClaimResult = 'claimed' | 'sent' | 'busy';
const CLAIM_ENDS_MS = 5 * 60_000;

/** Claims a message before sending it, so that two workers never send the same one. */
export async function claimMessage(promiseId: string, kind: MessageKind, period = 0): Promise<ClaimResult> {
  const key = { promise_id: promiseId, kind, period };
  const { error } = await getClient().from('promise_messages').insert(key);
  if (!error) return 'claimed';
  if (error.code !== UNIQUE_VIOLATION) throw error;

  const stale = new Date(Date.now() - CLAIM_ENDS_MS).toISOString();
  const taken = await getClient()
    .from('promise_messages')
    .update({ claimed_at: new Date().toISOString() })
    .match({ ...key, sent: false })
    .lt('claimed_at', stale)
    .select('kind');
  if (taken.error) throw taken.error;
  if (taken.data.length === 1) return 'claimed';

  const row = await getClient().from('promise_messages').select('sent').match(key).maybeSingle();
  if (row.error) throw row.error;
  return row.data?.sent ? 'sent' : 'busy';
}

export async function markMessageSent(promiseId: string, kind: MessageKind, period = 0): Promise<void> {
  const { error } = await getClient()
    .from('promise_messages')
    .update({ sent: true })
    .match({ promise_id: promiseId, kind, period });
  if (error) throw error;
}

export async function releaseMessage(promiseId: string, kind: MessageKind, period = 0): Promise<void> {
  await getClient().from('promise_messages').delete().match({ promise_id: promiseId, kind, period });
}
