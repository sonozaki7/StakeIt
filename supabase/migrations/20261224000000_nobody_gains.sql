-- The first prototype could give a failed stake to StakeIt itself, or split it
-- among the group. Both let somebody gain when a person fails, so they are gone.
alter table public.goals drop constraint goals_penalty_type_check;
update public.goals set penalty_type = 'delayed_refund', hold_months = coalesce(hold_months, 1)
where penalty_type is null or penalty_type not in ('delayed_refund', 'charity_donation');
alter table public.goals alter column penalty_type set default 'delayed_refund';
alter table public.goals add constraint goals_penalty_type_check
    check (penalty_type in ('delayed_refund', 'charity_donation'));
