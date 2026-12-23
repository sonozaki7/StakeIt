// ============================================================
// DATABASE ROW TYPES (match Supabase schema exactly)
// ============================================================

export type GoalStatus = 'pending_payment' | 'active' | 'completed' | 'failed' | 'refunded';
export type Platform = 'telegram' | 'whatsapp' | 'web';
export type PaymentStatus = 'pending' | 'completed' | 'failed' | 'refunded';
export type PenaltyType = 'delayed_refund' | 'split_to_group' | 'charity_donation' | 'forfeited';
export type FinalVoteStatus = 'not_started' | 'voting' | 'finalized';
export type VerificationType = 'manual' | 'zktls' | 'hybrid';
export type ZkVerificationStatus = 'pending' | 'verified' | 'failed' | 'expired';

export interface Goal {
  id: string;
  user_id: string;
  user_name: string;
  goal_name: string;
  description: string | null;
  stake_amount_thb: number;
  duration_weeks: number;
  status: GoalStatus;
  platform: Platform;
  group_id: string | null;
  group_name: string | null;
  start_date: string | null;
  end_date: string | null;
  current_week: number;
  weeks_passed: number;
  weeks_failed: number;
  payment_id: string | null;
  payment_qr_url: string | null;
  penalty_type: PenaltyType;
  final_vote_status: FinalVoteStatus;
  verification_type: VerificationType;
  reclaim_provider_id: string | null;
  reclaim_provider_name: string | null;
  zk_threshold_value: number | null;
  zk_threshold_type: string | null;
  hold_months: number | null;
  frozen_balance_thb: number;
  frozen_until: string | null;
  owner_token_hash: string | null;
  created_at: string;
  updated_at: string;
}

export interface Referee {
  id: string;
  goal_id: string;
  user_id: string;
  user_name: string;
  platform: Platform;
  added_at: string;
}

export interface Vote {
  id: string;
  goal_id: string;
  referee_id: string;
  week_number: number;
  vote: boolean;
  voted_at: string;
}

export interface WeeklyResult {
  id: string;
  goal_id: string;
  week_number: number;
  yes_votes: number;
  no_votes: number;
  total_referees: number;
  passed: boolean | null;
  verification_sent_at: string | null;
  finalized_at: string | null;
}

export interface Payment {
  id: string;
  goal_id: string;
  omise_charge_id: string | null;
  amount_thb: number;
  status: PaymentStatus;
  qr_code_url: string | null;
  created_at: string;
  completed_at: string | null;
}

export interface ProgressUpdate {
  id: string;
  goal_id: string;
  user_id: string;
  week_number: number;
  photo_urls: string[];
  location_lat: number | null;
  location_lng: number | null;
  notes: string | null;
  exif_timestamp: string | null;
  submitted_at: string;
}

// ============================================================
// ZKTLS / RECLAIM TYPES
// ============================================================

export interface ZkVerification {
  id: string;
  goal_id: string;
  week_number: number;
  provider_id: string;
  provider_name: string;
  proof_hash: string | null;
  proof_data: Record<string, unknown> | null;
  extracted_value: string | null;
  extracted_parameters: Record<string, unknown> | null;
  status: ZkVerificationStatus;
  chain_tx_hash: string | null;
  chain_block_number: number | null;
  requested_at: string;
  verified_at: string | null;
}

export interface ReclaimProof {
  identifier: string;
  claimData: {
    provider: string;
    parameters: string;
    context: string;
    extractedParameters: Record<string, string>;
  };
  signatures: string[];
  witnesses: Array<{ id: string; url: string }>;
}

export interface ReclaimProvider {
  id: string;
  name: string;
  goalKeywords: string[];
  extractedField: string;
  defaultThreshold?: number;
}

// ============================================================
// API REQUEST/RESPONSE TYPES
// ============================================================

export interface CreateGoalRequest {
  goalName: string;
  description?: string;
  stakeAmountThb: number;
  durationWeeks: number;
  platform: Platform;
  groupId?: string;
  groupName?: string;
  userId: string;
  userName: string;
  penaltyType?: PenaltyType;
  verificationType?: VerificationType;
  reclaimProviderId?: string | null;
  reclaimProviderName?: string | null;
  zkThresholdValue?: number | null;
  zkThresholdType?: string | null;
  holdMonths?: number;
  frozenBalanceThb?: number;
  ownerTokenHash?: string;
  referees?: Array<{
    userId: string;
    userName: string;
    platform: Platform;
  }>;
}

export interface CreateGoalResponse {
  success: boolean;
  goal?: {
    id: string;
    status: GoalStatus;
    paymentQrUrl: string;
    stakeAmountThb: number;
  };
  error?: string;
}

export interface GoalWithDetails extends Goal {
  referees: Referee[];
  weekly_results: WeeklyResult[];
  votes: Vote[];
  progress_updates: ProgressUpdate[];
}

/** What anyone with the goal's link may see. Built by lib/public-goal.ts. */
export interface PublicGoal
  extends Pick<
    Goal,
    | 'id'
    | 'user_name'
    | 'goal_name'
    | 'description'
    | 'stake_amount_thb'
    | 'duration_weeks'
    | 'status'
    | 'start_date'
    | 'end_date'
    | 'current_week'
    | 'weeks_passed'
    | 'weeks_failed'
    | 'payment_qr_url'
    | 'penalty_type'
    | 'final_vote_status'
    | 'verification_type'
    | 'frozen_balance_thb'
    | 'frozen_until'
    | 'created_at'
  > {
  referees: Pick<Referee, 'id' | 'user_name' | 'platform'>[];
  weekly_results: Pick<WeeklyResult, 'week_number' | 'yes_votes' | 'no_votes' | 'passed'>[];
  progress_updates: Pick<ProgressUpdate, 'id' | 'week_number' | 'photo_urls' | 'notes' | 'submitted_at'>[];
}

// ============================================================
// EXTERNAL SERVICE TYPES
// ============================================================

export interface OmiseChargeResponse {
  id: string;
  amount: number;
  currency: string;
  status: string;
  paid: boolean;
  source: {
    type: string;
    scannable_code?: {
      image: {
        download_uri: string;
      };
    };
  };
  metadata: Record<string, string>;
}

export interface TwilioWebhookBody {
  From: string;
  Body: string;
  ProfileName?: string;
  To: string;
}
