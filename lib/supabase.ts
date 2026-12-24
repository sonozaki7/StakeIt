import { createClient } from '@supabase/supabase-js';
import type { ClipKind } from '@/lib/clip';
import type { ImageKind } from '@/lib/image';
import type { PaidCharge } from '@/lib/omise';
import {
  Goal,
  GoalWithDetails,
  Referee,
  Vote,
  WeeklyResult,
  Payment,
  ProgressUpdate,
  CreateGoalRequest,
  Platform,
  ZkVerification,
  ZkVerificationStatus,
} from '@/types';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

export const supabase = supabaseUrl && supabaseKey
  ? createClient(supabaseUrl, supabaseKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      // Never let Next.js cache these: old answers would hide new votes and payouts.
      global: { fetch: (input, init) => fetch(input, { ...init, cache: 'no-store' }) },
    })
  : null;

export function getClient() {
  if (!supabase) {
    throw new Error('Supabase not configured. Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
  }
  return supabase;
}

// ============================================================
// GOALS
// ============================================================

export async function createGoal(data: CreateGoalRequest): Promise<Goal> {
  try {
    const { data: goal, error } = await getClient()
      .from('goals')
      .insert({
        user_id: data.userId,
        user_name: data.userName,
        goal_name: data.goalName,
        description: data.description || null,
        stake_amount_thb: data.stakeAmountThb,
        duration_weeks: data.durationWeeks,
        platform: data.platform,
        group_id: data.groupId || null,
        group_name: data.groupName || null,
        status: 'pending_payment',
        penalty_type: data.penaltyType || 'delayed_refund',
        verification_type: data.verificationType || 'manual',
        reclaim_provider_id: data.reclaimProviderId || null,
        reclaim_provider_name: data.reclaimProviderName || null,
        zk_threshold_value: data.zkThresholdValue || null,
        zk_threshold_type: data.zkThresholdType || null,
        hold_months: data.holdMonths || null,
        frozen_balance_thb: data.frozenBalanceThb || 0,
        owner_token_hash: data.ownerTokenHash || null,
      })
      .select()
      .single();

    if (error) throw error;

    // Create referees if provided
    if (data.referees && data.referees.length > 0) {
      for (const ref of data.referees) {
        await createReferee(goal.id, ref.userId, ref.userName, ref.platform);
      }
    }

    return goal as Goal;
  } catch (error) {
    console.error('Error creating goal:', error);
    throw error;
  }
}

export async function getFrozenBalanceForUser(userId: string): Promise<number> {
  try {
    const { data, error } = await getClient()
      .from('goals')
      .select('stake_amount_thb')
      .eq('user_id', userId)
      .eq('status', 'failed')
      .eq('penalty_type', 'delayed_refund')
      .not('frozen_until', 'is', null);

    if (error) throw error;
    if (!data || data.length === 0) return 0;

    return data.reduce((sum: number, g: { stake_amount_thb: number }) => sum + g.stake_amount_thb, 0);
  } catch (error) {
    console.error('Error getting frozen balance for user:', error);
    throw error;
  }
}

export async function getGoal(id: string): Promise<Goal | null> {
  try {
    const { data, error } = await getClient()
      .from('goals')
      .select('*')
      .eq('id', id)
      .single();

    if (error) {
      if (error.code === 'PGRST116') return null;
      throw error;
    }

    return data as Goal;
  } catch (error) {
    console.error('Error getting goal:', error);
    throw error;
  }
}

export async function getGoalWithDetails(id: string): Promise<GoalWithDetails | null> {
  try {
    const goal = await getGoal(id);
    if (!goal) return null;

    const [referees, weeklyResults, votes, progressUpdates] = await Promise.all([
      getReferees(id),
      getWeeklyResults(id),
      getAllVotes(id),
      getProgressUpdates(id),
    ]);

    return {
      ...goal,
      referees,
      weekly_results: weeklyResults,
      votes,
      progress_updates: progressUpdates,
    };
  } catch (error) {
    console.error('Error getting goal with details:', error);
    throw error;
  }
}

export async function updateGoal(id: string, updates: Partial<Goal>): Promise<Goal> {
  try {
    const { data, error } = await getClient()
      .from('goals')
      .update(updates)
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;
    return data as Goal;
  } catch (error) {
    console.error('Error updating goal:', error);
    throw error;
  }
}

export async function getGoalsByUser(userId: string): Promise<Goal[]> {
  try {
    const { data, error } = await getClient()
      .from('goals')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });

    if (error) throw error;
    return (data as Goal[]) || [];
  } catch (error) {
    console.error('Error getting goals by user:', error);
    throw error;
  }
}

export async function deleteGoal(id: string): Promise<void> {
  try {
    const { error } = await getClient()
      .from('goals')
      .delete()
      .eq('id', id);

    if (error) throw error;
  } catch (error) {
    console.error('Error deleting goal:', error);
    throw error;
  }
}

export async function deleteGoalsByUserInGroup(userId: string, groupId: string): Promise<number> {
  try {
    const { data, error } = await getClient()
      .from('goals')
      .delete()
      .eq('user_id', userId)
      .eq('group_id', groupId)
      .select('id');

    if (error) throw error;
    return data?.length || 0;
  } catch (error) {
    console.error('Error deleting goals by user in group:', error);
    throw error;
  }
}

export async function getGoalsByGroup(platform: string, groupId: string): Promise<Goal[]> {
  try {
    const { data, error } = await getClient()
      .from('goals')
      .select('*')
      .eq('platform', platform)
      .eq('group_id', groupId)
      .order('created_at', { ascending: false });

    if (error) throw error;
    return (data as Goal[]) || [];
  } catch (error) {
    console.error('Error getting goals by group:', error);
    throw error;
  }
}

// ============================================================
// REFEREES
// ============================================================

export async function createReferee(
  goalId: string,
  userId: string,
  userName: string,
  platform: Platform
): Promise<Referee> {
  try {
    const { data, error } = await getClient()
      .from('referees')
      .insert({
        goal_id: goalId,
        user_id: userId,
        user_name: userName,
        platform,
      })
      .select()
      .single();

    if (error) throw error;
    return data as Referee;
  } catch (error) {
    console.error('Error creating referee:', error);
    throw error;
  }
}

export async function getReferees(goalId: string): Promise<Referee[]> {
  try {
    const { data, error } = await getClient()
      .from('referees')
      .select('*')
      .eq('goal_id', goalId);

    if (error) throw error;
    return (data as Referee[]) || [];
  } catch (error) {
    console.error('Error getting referees:', error);
    throw error;
  }
}

export async function getRefereeByUserId(
  goalId: string,
  userId: string,
  platform: string
): Promise<Referee | null> {
  try {
    const { data, error } = await getClient()
      .from('referees')
      .select('*')
      .eq('goal_id', goalId)
      .eq('user_id', userId)
      .eq('platform', platform)
      .single();

    if (error) {
      if (error.code === 'PGRST116') return null;
      throw error;
    }

    return data as Referee;
  } catch (error) {
    console.error('Error getting referee by user ID:', error);
    throw error;
  }
}

// ============================================================
// VOTES
// ============================================================

export async function submitVote(
  goalId: string,
  refereeId: string,
  week: number,
  vote: boolean
): Promise<Vote> {
  try {
    const { data, error } = await getClient()
      .from('votes')
      .insert({
        goal_id: goalId,
        referee_id: refereeId,
        week_number: week,
        vote,
      })
      .select()
      .single();

    if (error) throw error;
    return data as Vote;
  } catch (error) {
    console.error('Error submitting vote:', error);
    throw error;
  }
}

export async function hasVoted(
  goalId: string,
  refereeId: string,
  week: number
): Promise<boolean> {
  try {
    const { data, error } = await getClient()
      .from('votes')
      .select('id')
      .eq('goal_id', goalId)
      .eq('referee_id', refereeId)
      .eq('week_number', week)
      .single();

    if (error) {
      if (error.code === 'PGRST116') return false;
      throw error;
    }

    return !!data;
  } catch (error) {
    console.error('Error checking vote:', error);
    throw error;
  }
}

export async function getVotesForWeek(goalId: string, week: number): Promise<Vote[]> {
  try {
    const { data, error } = await getClient()
      .from('votes')
      .select('*')
      .eq('goal_id', goalId)
      .eq('week_number', week);

    if (error) throw error;
    return (data as Vote[]) || [];
  } catch (error) {
    console.error('Error getting votes for week:', error);
    throw error;
  }
}

async function getAllVotes(goalId: string): Promise<Vote[]> {
  try {
    const { data, error } = await getClient()
      .from('votes')
      .select('*')
      .eq('goal_id', goalId);

    if (error) throw error;
    return (data as Vote[]) || [];
  } catch (error) {
    console.error('Error getting all votes:', error);
    throw error;
  }
}

// ============================================================
// WEEKLY RESULTS
// ============================================================

export async function getOrCreateWeeklyResult(
  goalId: string,
  week: number,
  totalReferees: number
): Promise<WeeklyResult> {
  try {
    // Try to get existing
    const { data: existing, error: getError } = await getClient()
      .from('weekly_results')
      .select('*')
      .eq('goal_id', goalId)
      .eq('week_number', week)
      .single();

    if (existing && !getError) return existing as WeeklyResult;

    // Create new
    const { data, error } = await getClient()
      .from('weekly_results')
      .insert({
        goal_id: goalId,
        week_number: week,
        total_referees: totalReferees,
        verification_sent_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) throw error;
    return data as WeeklyResult;
  } catch (error) {
    console.error('Error getting/creating weekly result:', error);
    throw error;
  }
}

export async function updateWeeklyResult(
  goalId: string,
  week: number,
  updates: Partial<WeeklyResult>
): Promise<WeeklyResult> {
  try {
    const { data, error } = await getClient()
      .from('weekly_results')
      .update(updates)
      .eq('goal_id', goalId)
      .eq('week_number', week)
      .select()
      .single();

    if (error) throw error;
    return data as WeeklyResult;
  } catch (error) {
    console.error('Error updating weekly result:', error);
    throw error;
  }
}

async function getWeeklyResults(goalId: string): Promise<WeeklyResult[]> {
  try {
    const { data, error } = await getClient()
      .from('weekly_results')
      .select('*')
      .eq('goal_id', goalId)
      .order('week_number', { ascending: true });

    if (error) throw error;
    return (data as WeeklyResult[]) || [];
  } catch (error) {
    console.error('Error getting weekly results:', error);
    throw error;
  }
}

// ============================================================
// PAYMENTS
// ============================================================

export async function createPayment(
  goalId: string,
  amountThb: number,
  qrUrl: string,
  chargeId: string
): Promise<Payment> {
  try {
    const { data, error } = await getClient()
      .from('payments')
      .insert({
        goal_id: goalId,
        amount_thb: amountThb,
        qr_code_url: qrUrl,
        omise_charge_id: chargeId,
        status: 'pending',
      })
      .select()
      .single();

    if (error) throw error;

    // Update goal with payment info
    await updateGoal(goalId, {
      payment_id: data.id,
      payment_qr_url: qrUrl,
    } as Partial<Goal>);

    return data as Payment;
  } catch (error) {
    console.error('Error creating payment:', error);
    throw error;
  }
}

// ============================================================
// PROGRESS UPDATES
// ============================================================

export async function getActiveGoalCountForUserInGroup(
  userId: string,
  groupId: string
): Promise<number> {
  try {
    const { count, error } = await getClient()
      .from('goals')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('group_id', groupId)
      .in('status', ['active', 'pending_payment']);

    if (error) throw error;
    return count || 0;
  } catch (error) {
    console.error('Error getting active goal count:', error);
    throw error;
  }
}

export async function createProgressUpdate(
  goalId: string,
  data: {
    userId: string;
    weekNumber: number;
    photoUrls?: string[];
    locationLat?: number;
    locationLng?: number;
    notes?: string;
    exifTimestamp?: string;
  }
): Promise<ProgressUpdate> {
  try {
    const { data: update, error } = await getClient()
      .from('progress_updates')
      .insert({
        goal_id: goalId,
        user_id: data.userId,
        week_number: data.weekNumber,
        photo_urls: data.photoUrls || [],
        location_lat: data.locationLat || null,
        location_lng: data.locationLng || null,
        notes: data.notes || null,
        exif_timestamp: data.exifTimestamp || null,
      })
      .select()
      .single();

    if (error) throw error;
    return update as ProgressUpdate;
  } catch (error) {
    console.error('Error creating progress update:', error);
    throw error;
  }
}

export async function getProgressUpdates(goalId: string): Promise<ProgressUpdate[]> {
  try {
    const { data, error } = await getClient()
      .from('progress_updates')
      .select('*')
      .eq('goal_id', goalId)
      .order('submitted_at', { ascending: true });

    if (error) throw error;
    return await Promise.all(((data as ProgressUpdate[]) || []).map(withSignedPhotos));
  } catch (error) {
    console.error('Error getting progress updates:', error);
    throw error;
  }
}

export async function getLatestProgressUpdate(
  goalId: string,
  userId: string
): Promise<ProgressUpdate | null> {
  try {
    const { data, error } = await getClient()
      .from('progress_updates')
      .select('*')
      .eq('goal_id', goalId)
      .eq('user_id', userId)
      .order('submitted_at', { ascending: false })
      .limit(1)
      .single();

    if (error) {
      if (error.code === 'PGRST116') return null;
      throw error;
    }

    return data as ProgressUpdate;
  } catch (error) {
    console.error('Error getting latest progress update:', error);
    throw error;
  }
}

export async function updateProgressUpdate(
  id: string,
  updates: Partial<ProgressUpdate>
): Promise<ProgressUpdate> {
  try {
    const { data, error } = await getClient()
      .from('progress_updates')
      .update(updates)
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;
    return data as ProgressUpdate;
  } catch (error) {
    console.error('Error updating progress update:', error);
    throw error;
  }
}

const PHOTO_BUCKET = 'progress-photos';
const PHOTO_LINK_SECONDS = 60 * 60;

/** Saves a photo in the private bucket and returns its path, not a link. */
export async function uploadProgressPhoto(goalId: string, photo: Buffer, kind: ImageKind | ClipKind): Promise<string> {
  const path = `${goalId}/${crypto.randomUUID()}.${kind.extension}`;
  const { error } = await getClient()
    .storage
    .from(PHOTO_BUCKET)
    .upload(path, photo, { contentType: kind.mime, upsert: false });

  if (error) {
    console.error('Error uploading progress photo:', error);
    throw error;
  }
  return path;
}

/** Links that expire after an hour, by stored path. A photo that cannot be signed is left out. */
export async function signPhotos(paths: string[]): Promise<Map<string, string>> {
  if (paths.length === 0) return new Map();
  const { data, error } = await getClient().storage.from(PHOTO_BUCKET).createSignedUrls(paths, PHOTO_LINK_SECONDS);
  if (error) {
    console.error('Error signing photo links:', error);
    return new Map();
  }
  return new Map(data.flatMap((link) => (link.path && link.signedUrl ? [[link.path, link.signedUrl] as const] : [])));
}

async function withSignedPhotos(update: ProgressUpdate): Promise<ProgressUpdate> {
  // Rows from before the bucket was private hold a full public link.
  const paths = update.photo_urls.map((stored) => stored.split(`/${PHOTO_BUCKET}/`).pop() as string);
  const links = await signPhotos(paths);
  return { ...update, photo_urls: paths.flatMap((path) => links.get(path) ?? []) };
}

// ============================================================
// ZK VERIFICATIONS
// ============================================================

export async function createZkVerification(data: {
  goalId: string;
  weekNumber: number;
  providerId: string;
  providerName: string;
  status: ZkVerificationStatus;
}): Promise<ZkVerification> {
  try {
    const { data: verification, error } = await getClient()
      .from('zk_verifications')
      .upsert({
        goal_id: data.goalId,
        week_number: data.weekNumber,
        provider_id: data.providerId,
        provider_name: data.providerName,
        status: data.status,
      }, { onConflict: 'goal_id,week_number' })
      .select()
      .single();

    if (error) throw error;
    return verification as ZkVerification;
  } catch (error) {
    console.error('Error creating ZK verification:', error);
    throw error;
  }
}

export async function updateZkVerification(
  goalId: string,
  weekNumber: number,
  updates: Partial<ZkVerification>
): Promise<void> {
  try {
    const { error } = await getClient()
      .from('zk_verifications')
      .update(updates)
      .eq('goal_id', goalId)
      .eq('week_number', weekNumber);

    if (error) throw error;
  } catch (error) {
    console.error('Error updating ZK verification:', error);
    throw error;
  }
}

export async function getZkVerifications(goalId: string): Promise<ZkVerification[]> {
  try {
    const { data, error } = await getClient()
      .from('zk_verifications')
      .select('*')
      .eq('goal_id', goalId)
      .order('week_number', { ascending: true });

    if (error) throw error;
    return (data as ZkVerification[]) || [];
  } catch (error) {
    console.error('Error getting ZK verifications:', error);
    throw error;
  }
}

export async function getZkVerification(
  goalId: string,
  weekNumber: number
): Promise<ZkVerification | null> {
  try {
    const { data, error } = await getClient()
      .from('zk_verifications')
      .select('*')
      .eq('goal_id', goalId)
      .eq('week_number', weekNumber)
      .single();

    if (error && error.code !== 'PGRST116') throw error;
    return (data as ZkVerification) || null;
  } catch (error) {
    console.error('Error getting ZK verification:', error);
    throw error;
  }
}

// ============================================================
// PAYMENTS
// ============================================================

/**
 * Starts the goal that a confirmed charge paid for. Returns the goal only when
 * this call started it, so a repeated webhook does nothing.
 */
export async function completePayment(charge: PaidCharge): Promise<Goal | null> {
  try {
    const { data: payment, error: paymentError } = await getClient()
      .from('payments')
      .select('*')
      .eq('omise_charge_id', charge.chargeId)
      .maybeSingle();

    if (paymentError) throw paymentError;
    if (!payment) {
      console.error(`Paid charge ${charge.chargeId} does not belong to any goal`);
      return null;
    }
    if (payment.amount_thb !== charge.amountThb) {
      console.error(`Charge ${charge.chargeId} paid ${charge.amountThb} THB, expected ${payment.amount_thb}`);
      return null;
    }

    const { error: updateError } = await getClient()
      .from('payments')
      .update({ status: 'completed', completed_at: new Date().toISOString() })
      .eq('id', payment.id)
      .eq('status', 'pending');
    if (updateError) throw updateError;

    const goal = await getGoal(payment.goal_id);
    if (!goal) return null;

    const start = new Date();
    const end = new Date(start);
    end.setDate(end.getDate() + 7 * goal.duration_weeks);

    // Matching on the status lets only one of two simultaneous calls start the goal.
    const { data: started, error: goalError } = await getClient()
      .from('goals')
      .update({
        status: 'active',
        start_date: start.toISOString(),
        end_date: end.toISOString(),
        current_week: 1,
      })
      .eq('id', goal.id)
      .eq('status', 'pending_payment')
      .select()
      .maybeSingle();
    if (goalError) throw goalError;

    return (started as Goal) || null;
  } catch (error) {
    console.error('Error completing payment:', error);
    throw error;
  }
}
