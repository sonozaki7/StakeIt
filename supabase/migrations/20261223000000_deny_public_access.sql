-- Close the database to everyone except the server.
--
-- The first version of StakeIt turned row level security on, then added a
-- policy named "Service role access" to every table:
--
--     create policy "Service role access" on goals for all using (true);
--
-- A policy without a TO clause applies to every role, so that one let anybody
-- holding the public anon key read and change every row. It was never needed:
-- the service role skips row level security.
--
-- There are two locks now, and either one is enough on its own:
--   1. Row level security is on and has no policies, so nothing matches.
--   2. anon and authenticated have no privileges on the tables at all.
--
-- supabase/tests/access_test.sql checks both, for every table in public.
--
-- This file is safe to run more than once. If your database was made from the
-- old schema.sql, run only this file in the SQL editor.

do $$
declare
    t regclass;
    p record;
begin
    foreach t in array array[
        'public.goals', 'public.referees', 'public.votes', 'public.weekly_results',
        'public.payments', 'public.progress_updates', 'public.zk_verifications'
    ]::regclass[]
    loop
        execute format('alter table %s enable row level security', t);
        for p in select polname from pg_policy where polrelid = t
        loop
            execute format('drop policy %I on %s', p.polname, t);
        end loop;
    end loop;
end;
$$;

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on function public.update_updated_at_column() from public, anon, authenticated;

grant select, insert, update, delete on all tables in schema public to service_role;

-- Tables added by later migrations start closed too.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from anon, authenticated;
-- Postgres lets everyone call a new function by default. That default is global,
-- so it can only be removed globally: "in schema public" would do nothing here.
alter default privileges revoke execute on functions from public;

-- Proves that a web request comes from the person who made the goal. Only a
-- SHA-256 hash is stored.
alter table public.goals add column if not exists owner_token_hash text;

-- Without a WhatsApp profile name, the phone number was saved as the name, and
-- names are shown to anyone who has the goal link.
update public.goals set user_name = 'WhatsApp user' where user_name like 'whatsapp:%';
update public.referees set user_name = 'WhatsApp user' where user_name like 'whatsapp:%';

-- Automatic checks are switched off, so friends vote on open goals instead.
-- Otherwise those goals could never finish a week.
update public.goals
set verification_type = 'manual', reclaim_provider_id = null, reclaim_provider_name = null
where verification_type = 'zktls' and status in ('pending_payment', 'active');

-- One charge can start one goal, and one proof can count once.
create unique index if not exists payments_omise_charge_id_key on public.payments (omise_charge_id);
drop index if exists public.idx_payments_omise_id;
create unique index if not exists zk_verifications_proof_hash_key on public.zk_verifications (proof_hash);

-- Progress photos can show faces and homes, so the bucket is private. The
-- server hands out links that expire.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('progress-photos', 'progress-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
    set public = false,
        file_size_limit = excluded.file_size_limit,
        allowed_mime_types = excluded.allowed_mime_types;
