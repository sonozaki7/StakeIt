-- Who can touch the data? Run with: npm run test:db
--
-- The first four checks read the system catalog, so they also cover any table
-- a later migration adds.
begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

select is_empty(
    $$ select c.relname from pg_class c
       where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relrowsecurity $$,
    'every table in public has row level security on'
);

select is_empty(
    $$ select tablename, policyname from pg_policies
       where schemaname = 'public' and roles && array['public', 'anon', 'authenticated']::name[] $$,
    'no policy opens a table to public, anon or authenticated'
);

select is_empty(
    $$ select c.relname, r.rolname, p.priv
       from pg_class c
       cross join (values ('anon'), ('authenticated')) as r (rolname)
       cross join (values ('select'), ('insert'), ('update'), ('delete'), ('truncate')) as p (priv)
       where c.relnamespace = 'public'::regnamespace
         and c.relkind in ('r', 'p', 'v', 'm')
         and has_table_privilege(r.rolname, c.oid, p.priv) $$,
    'anon and authenticated have no privilege on any table or view'
);

select is_empty(
    $$ select p.oid::regprocedure, r.rolname
       from pg_proc p
       cross join (values ('anon'), ('authenticated')) as r (rolname)
       where p.pronamespace = 'public'::regnamespace
         and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
         and has_function_privilege(r.rolname, p.oid, 'execute') $$,
    'anon and authenticated cannot call our functions'
);

create function public.added_by_a_later_migration() returns int language sql as 'select 1';
select ok(
    not has_function_privilege('anon', 'public.added_by_a_later_migration()', 'execute')
    and not has_function_privilege('authenticated', 'public.added_by_a_later_migration()', 'execute'),
    'a new function starts closed'
);

insert into public.goals (id, user_id, user_name, goal_name, stake_amount_thb, duration_weeks, platform)
values ('00000000-0000-0000-0000-000000000001', 'u1', 'Test', 'Read every day', 100, 4, 'web');

set local role anon;
select throws_ok('select * from public.goals', '42501', null, 'anon cannot read goals');
select throws_ok(
    $$ insert into public.goals (user_id, user_name, goal_name, stake_amount_thb, duration_weeks, platform)
       values ('x', 'x', 'x', 1, 1, 'web') $$,
    '42501', null, 'anon cannot add a goal');
select throws_ok($$ update public.goals set status = 'completed' $$, '42501', null, 'anon cannot mark a goal as done');
select throws_ok('delete from public.goals', '42501', null, 'anon cannot delete goals');
select throws_ok('select * from public.payments', '42501', null, 'anon cannot read payments');
reset role;

set local role authenticated;
select throws_ok('select * from public.goals', '42501', null, 'authenticated cannot read goals');
select throws_ok(
    $$ insert into public.goals (user_id, user_name, goal_name, stake_amount_thb, duration_weeks, platform)
       values ('x', 'x', 'x', 1, 1, 'web') $$,
    '42501', null, 'authenticated cannot add a goal');
select throws_ok($$ update public.goals set status = 'completed' $$, '42501', null, 'authenticated cannot mark a goal as done');
select throws_ok('delete from public.goals', '42501', null, 'authenticated cannot delete goals');
select throws_ok('select * from public.payments', '42501', null, 'authenticated cannot read payments');
reset role;

-- The server still works.
set local role service_role;
select lives_ok($$ update public.goals set status = 'active' $$, 'the server can update goals');
select results_eq('select status from public.goals', array['active'], 'the server can read goals');
reset role;

select results_eq(
    $$ select public from storage.buckets where id = 'progress-photos' $$,
    array[false],
    'progress photos are in a private bucket'
);

select * from finish();
rollback;
