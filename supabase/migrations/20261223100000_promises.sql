-- Promises backed by a stake in the smart contract.
--
-- The contract decides who gets the stake. These tables hold only what does not
-- belong on a public chain (the text, names, evidence) and signed votes waiting
-- to be delivered. If this database is lost, no stake is lost with it.

create table public.promises (
    id uuid primary key default gen_random_uuid(),
    owner_token_hash text not null,
    invite_code text not null,
    owner_name text not null check (char_length(owner_name) between 1 and 40),
    title text not null check (char_length(title) between 1 and 140),

    -- The contract stores keccak256(title, salt), so nobody can guess the title.
    salt text not null,
    goal_hash text not null unique,

    period_seconds integer not null check (period_seconds between 60 and 2678400),
    voting_seconds integer not null check (voting_seconds between 60 and 2592000),
    lock_seconds integer not null default 0 check (lock_seconds between 0 and 126144000),
    periods smallint not null check (periods between 1 and 52),
    required_kept smallint not null check (required_kept between 1 and periods),
    failure_kind text not null check (failure_kind in ('address', 'burn', 'lock')),
    failure_address text,
    stake_wei numeric(30, 0) not null check (stake_wei > 0),

    telegram_chat_id text,

    -- Filled in once the stake is locked and the server has checked it on chain.
    chain_id integer,
    contract_address text,
    commitment_id bigint,
    lock_tx text,
    locked_at timestamptz,
    settled_at timestamptz,
    checked_at timestamptz,

    created_at timestamptz not null default now(),
    check ((failure_kind = 'address') = (failure_address is not null)),
    check ((failure_kind = 'lock') = (lock_seconds > 0)),
    unique (chain_id, contract_address, commitment_id)
);

-- The worker looks for promises that are locked and not paid out yet.
create index promises_open_idx on public.promises (checked_at) where locked_at is not null and settled_at is null;

-- Friends who judge. Their voting key stays in their own browser.
create table public.promise_friends (
    promise_id uuid not null references public.promises (id) on delete cascade,
    address text not null,
    name text not null check (char_length(name) between 1 and 40),
    seat smallint not null check (seat between 1 and 9),
    joined_at timestamptz not null default now(),
    primary key (promise_id, address),
    unique (promise_id, seat)
);

-- Once the stake is locked, the judges are fixed. Reading the promise "for share"
-- makes a join wait for a lock that is happening at the same moment.
create function public.keep_judges_after_lock()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
    is_locked boolean;
begin
    select locked_at is not null into is_locked
    from public.promises
    where id = coalesce(new.promise_id, old.promise_id)
    for share;

    if is_locked then
        raise exception 'The judges are fixed' using errcode = 'SI001';
    end if;
    return coalesce(new, old);
end;
$$;

create trigger keep_judges_after_lock
    before insert or update or delete on public.promise_friends
    for each row execute function public.keep_judges_after_lock();

-- Links a promise to its stake and keeps exactly the judges in the contract, in
-- one step. Anyone who joined while the stake was being locked is too late.
create function public.lock_promise(
    p_promise_id uuid, p_chain_id integer, p_contract_address text, p_commitment_id bigint, p_tx text, p_judges text[]
)
returns boolean
language plpgsql
set search_path = ''
as $$
begin
    perform 1 from public.promises where id = p_promise_id and locked_at is null for update;
    if not found then
        return false;
    end if;

    delete from public.promise_friends where promise_id = p_promise_id and address <> all (p_judges);
    if (select count(*) from public.promise_friends where promise_id = p_promise_id) <> cardinality(p_judges) then
        raise exception 'A judge in the contract did not join here' using errcode = 'SI002';
    end if;

    update public.promises
    set chain_id = p_chain_id,
        contract_address = p_contract_address,
        commitment_id = p_commitment_id,
        lock_tx = p_tx,
        locked_at = now()
    where id = p_promise_id;
    return true;
end;
$$;

create table public.promise_votes (
    promise_id uuid not null,
    period smallint not null check (period >= 0),
    address text not null,
    kept boolean not null,
    revision bigint not null check (revision > 0),
    -- Each change can cost the relayer a fee, so the number is limited.
    changes smallint not null default 0 check (changes between 0 and 10),
    signature text not null,
    signed_at timestamptz not null default now(),
    primary key (promise_id, period, address),
    foreign key (promise_id, address) references public.promise_friends (promise_id, address) on delete cascade
);

create table public.promise_evidence (
    id uuid primary key default gen_random_uuid(),
    promise_id uuid not null references public.promises (id) on delete cascade,
    period smallint not null check (period >= 0),
    note text not null default '' check (char_length(note) <= 1000),
    photo_path text,
    created_at timestamptz not null default now(),
    check (note <> '' or photo_path is not null)
);

create index promise_evidence_promise_idx on public.promise_evidence (promise_id, period);

-- One row per Telegram message, so that nothing is announced twice. A row that is
-- not sent after a few minutes was left behind by a process that stopped halfway.
create table public.promise_messages (
    promise_id uuid not null references public.promises (id) on delete cascade,
    kind text not null check (kind in ('invite', 'locked', 'vote', 'settled')),
    period smallint not null default 0,
    claimed_at timestamptz not null default now(),
    sent boolean not null default false,
    primary key (promise_id, kind, period)
);

-- Keeps the newest version of a vote, even when two arrive at once.
-- Returns 'saved', 'older' (a newer one is already here) or 'limit' (changed too often).
create function public.save_vote(
    p_promise_id uuid, p_period smallint, p_address text, p_kept boolean, p_revision bigint, p_signature text
)
returns text
language plpgsql
set search_path = ''
as $$
begin
    insert into public.promise_votes as v (promise_id, period, address, kept, revision, signature)
    values (p_promise_id, p_period, p_address, p_kept, p_revision, p_signature)
    on conflict (promise_id, period, address) do update
        set kept = excluded.kept,
            revision = excluded.revision,
            signature = excluded.signature,
            changes = v.changes + 1,
            signed_at = now()
        where excluded.revision > v.revision and v.changes < 10;
    if found then
        return 'saved';
    end if;

    -- Sending the same vote again is fine, and does not count as a change.
    return (
        select case
            when v.revision = p_revision and v.kept = p_kept then 'saved'
            when v.revision >= p_revision then 'older'
            else 'limit'
        end
        from public.promise_votes as v
        where v.promise_id = p_promise_id and v.period = p_period and v.address = p_address
    );
end;
$$;

-- The relayer sends one transaction at a time, so only one server process may use
-- it at once. A claim ends by itself, in case that process stops halfway.
create table public.relayer_claim (
    only_row boolean primary key default true check (only_row),
    holder uuid,
    until timestamptz not null default '-infinity',
    urgent_until timestamptz not null default '-infinity'
);
insert into public.relayer_claim default values;

-- Claims the relayer, or extends a claim. Zero seconds gives it back.
-- A late vote is urgent: while one waits, nobody else gets or extends a claim.
create function public.claim_relayer(p_holder uuid, p_seconds integer, p_urgent boolean default false)
returns boolean
language plpgsql
set search_path = ''
as $$
begin
    if p_seconds = 0 then
        update public.relayer_claim set until = '-infinity' where holder = p_holder;
        return found;
    end if;

    update public.relayer_claim
    set holder = p_holder,
        until = clock_timestamp() + make_interval(secs => p_seconds),
        urgent_until = case when p_urgent then '-infinity' else urgent_until end
    where (until <= clock_timestamp() or holder = p_holder)
        and (p_urgent or urgent_until <= clock_timestamp());
    if found then
        return true;
    end if;

    if p_urgent then
        update public.relayer_claim set urgent_until = clock_timestamp() + interval '5 seconds' where only_row;
    end if;
    return false;
end;
$$;

-- New functions can be called by everyone unless we say otherwise.
revoke all on function public.save_vote(uuid, smallint, text, boolean, bigint, text) from public, anon, authenticated;
revoke all on function public.lock_promise(uuid, integer, text, bigint, text, text[]) from public, anon, authenticated;
revoke all on function public.keep_judges_after_lock() from public, anon, authenticated;
grant execute on function public.lock_promise(uuid, integer, text, bigint, text, text[]) to service_role;
revoke all on function public.claim_relayer(uuid, integer, boolean) from public, anon, authenticated;
grant execute on function public.claim_relayer(uuid, integer, boolean) to service_role;
grant execute on function public.save_vote(uuid, smallint, text, boolean, bigint, text) to service_role;

alter table public.promises enable row level security;
alter table public.promise_friends enable row level security;
alter table public.promise_votes enable row level security;
alter table public.promise_evidence enable row level security;
alter table public.promise_messages enable row level security;
alter table public.relayer_claim enable row level security;

revoke all on public.promises, public.promise_friends, public.promise_votes, public.promise_evidence, public.promise_messages,
        public.relayer_claim
    from anon, authenticated;
grant select, insert, update, delete
    on public.promises, public.promise_friends, public.promise_votes, public.promise_evidence, public.promise_messages,
        public.relayer_claim
    to service_role;
