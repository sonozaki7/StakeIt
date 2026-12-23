-- StakeIt: tables, constraints and indexes.
--
-- Access rules are in the next migration. In short: the browser never talks to
-- the database. Only the Next.js server does, with the service role key.

create table public.goals (
    id uuid primary key default gen_random_uuid(),

    -- Who made the promise. user_id is a Telegram ID, a phone number, or a
    -- random web_<uuid>, so treat it as personal data.
    user_id text not null,
    user_name text not null,

    goal_name text not null,
    description text,

    stake_amount_thb integer not null check (stake_amount_thb > 0),
    duration_weeks integer not null check (duration_weeks between 1 and 52),

    status text not null default 'pending_payment'
        check (status in ('pending_payment', 'active', 'completed', 'failed', 'refunded')),

    platform text not null check (platform in ('telegram', 'whatsapp', 'web')),
    group_id text,
    group_name text,

    start_date timestamptz,
    end_date timestamptz,
    current_week integer default 0,      -- 0 = not started
    weeks_passed integer default 0,
    weeks_failed integer default 0,

    payment_id text,
    payment_qr_url text,

    penalty_type text default 'forfeited'
        check (penalty_type in ('delayed_refund', 'split_to_group', 'charity_donation', 'forfeited')),
    final_vote_status text default 'not_started'
        check (final_vote_status in ('not_started', 'voting', 'finalized')),
    hold_months integer,
    frozen_balance_thb integer default 0,
    frozen_until timestamptz,

    verification_type text default 'manual'
        check (verification_type in ('manual', 'zktls', 'hybrid')),
    reclaim_provider_id text,
    reclaim_provider_name text,
    zk_threshold_value integer,
    zk_threshold_type text,

    created_at timestamptz default now(),
    updated_at timestamptz default now()
);

create index idx_goals_status on public.goals (status);
create index idx_goals_user_id on public.goals (user_id);
create index idx_goals_platform_group on public.goals (platform, group_id);

-- Friends who may vote on a goal.
create table public.referees (
    id uuid primary key default gen_random_uuid(),
    goal_id uuid not null references public.goals (id) on delete cascade,
    user_id text not null,
    user_name text not null,
    platform text not null check (platform in ('telegram', 'whatsapp', 'web')),
    added_at timestamptz default now(),
    unique (goal_id, user_id, platform)
);

create index idx_referees_user_id on public.referees (user_id);

-- One vote per friend, per week.
create table public.votes (
    id uuid primary key default gen_random_uuid(),
    goal_id uuid not null references public.goals (id) on delete cascade,
    referee_id uuid not null references public.referees (id) on delete cascade,
    week_number integer not null check (week_number >= 1),
    vote boolean not null,               -- true = kept the promise
    voted_at timestamptz default now(),
    unique (goal_id, referee_id, week_number)
);

create index idx_votes_goal_week on public.votes (goal_id, week_number);
create index idx_votes_referee_id on public.votes (referee_id);

-- The tally for each week. passed is null while voting is open.
create table public.weekly_results (
    id uuid primary key default gen_random_uuid(),
    goal_id uuid not null references public.goals (id) on delete cascade,
    week_number integer not null check (week_number >= 1),
    yes_votes integer default 0,
    no_votes integer default 0,
    total_referees integer not null,
    passed boolean,
    verification_sent_at timestamptz,
    finalized_at timestamptz,
    unique (goal_id, week_number)
);

create table public.payments (
    id uuid primary key default gen_random_uuid(),
    goal_id uuid not null references public.goals (id) on delete cascade,
    omise_charge_id text,
    amount_thb integer not null,
    status text not null default 'pending'
        check (status in ('pending', 'completed', 'failed', 'refunded')),
    qr_code_url text,
    created_at timestamptz default now(),
    completed_at timestamptz
);

create index idx_payments_goal on public.payments (goal_id);
create index idx_payments_omise_id on public.payments (omise_charge_id);

-- Evidence posted by the person who made the promise.
create table public.progress_updates (
    id uuid primary key default gen_random_uuid(),
    goal_id uuid not null references public.goals (id) on delete cascade,
    user_id text not null,
    week_number integer not null check (week_number >= 1),
    photo_urls text[] default '{}',
    location_lat double precision,
    location_lng double precision,
    notes text,
    exif_timestamp timestamptz,
    submitted_at timestamptz default now()
);

create index idx_progress_goal_week on public.progress_updates (goal_id, week_number);

create table public.zk_verifications (
    id uuid primary key default gen_random_uuid(),
    goal_id uuid not null references public.goals (id) on delete cascade,
    week_number integer not null check (week_number >= 1),
    provider_id text not null,
    provider_name text not null,
    proof_hash text,
    proof_data jsonb,
    extracted_value text,
    extracted_parameters jsonb,
    status text not null default 'pending'
        check (status in ('pending', 'verified', 'failed', 'expired')),
    chain_tx_hash text,
    chain_block_number integer,
    requested_at timestamptz default now(),
    verified_at timestamptz,
    unique (goal_id, week_number)
);

create index idx_zk_verifications_status on public.zk_verifications (status);

create function public.update_updated_at_column()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    new.updated_at = now();
    return new;
end;
$$;

create trigger update_goals_updated_at
    before update on public.goals
    for each row
    execute function public.update_updated_at_column();
