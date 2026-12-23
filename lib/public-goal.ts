import { GoalWithDetails, PublicGoal } from '@/types';

/**
 * What anyone with a goal's link may see. Built field by field, so a new
 * database column stays private until someone adds it here on purpose.
 *
 * Left out: Telegram IDs and phone numbers, chat IDs, exact locations, payment
 * references and the owner token hash.
 */
export function toPublicGoal(goal: GoalWithDetails): PublicGoal {
  return {
    id: goal.id,
    user_name: goal.user_name,
    goal_name: goal.goal_name,
    description: goal.description,
    stake_amount_thb: goal.stake_amount_thb,
    duration_weeks: goal.duration_weeks,
    status: goal.status,
    start_date: goal.start_date,
    end_date: goal.end_date,
    current_week: goal.current_week,
    weeks_passed: goal.weeks_passed,
    weeks_failed: goal.weeks_failed,
    payment_qr_url: goal.status === 'pending_payment' ? goal.payment_qr_url : null,
    penalty_type: goal.penalty_type,
    final_vote_status: goal.final_vote_status,
    verification_type: goal.verification_type,
    frozen_balance_thb: goal.frozen_balance_thb,
    frozen_until: goal.frozen_until,
    created_at: goal.created_at,
    referees: goal.referees.map(({ id, user_name, platform }) => ({ id, user_name, platform })),
    weekly_results: goal.weekly_results.map(({ week_number, yes_votes, no_votes, passed }) => ({
      week_number,
      yes_votes,
      no_votes,
      passed,
    })),
    progress_updates: goal.progress_updates.map(({ id, week_number, photo_urls, notes, submitted_at }) => ({
      id,
      week_number,
      photo_urls,
      notes,
      submitted_at,
    })),
  };
}
