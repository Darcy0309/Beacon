-- The appointment managers' bonus by their appointments' dates (Sean, Dec 2026: "The appt bonus plan should be for the
-- # of valid appts that happen (have appt dates) for each week of the given pay period… (appts that already took
-- place)"). David was congratulated on bonuses he hadn't reached: valid appointments were counted by the day their
-- record was made, and every appointment imported from the old system was made on the day it was imported.
--
--   bonus_appointments(user, from, to)   a manager's valid appointments (not invalid, not failed QA, not deleted)
--                                        dated from..to, and only those whose date has come: the count for each
--                                        half of a pay period (its weekly scale) and each month (its tiers)
--   pay_bonuses()                        a month's tiers reached on the date of its Nth appointment dated in it
--   bonus_notify()                       "21 valid appointments 12/5–12/11", not "set"
--
-- And the notices sent under the old count that it no longer reaches are taken back, notification and all, so the
-- congratulations go out when they are reached.
--
-- Safe to run more than once.

create or replace function public.bonus_appointments(p_user bigint, p_from date, p_to date)
returns bigint
language sql stable set search_path = public as $$
  select count(*)
    from public.appointments a
   where a.user_id = p_user and a.deleted_at is null and a.invalid_at is null
     and a.qa_status is distinct from 'failed'
     and a.appt_date between p_from and least(p_to, (now() at time zone public.business_tz())::date);
$$;

create index if not exists appointments_bonus on public.appointments (user_id, appt_date)
  where deleted_at is null and invalid_at is null;

CREATE OR REPLACE FUNCTION public.pay_bonuses(p_from date, p_to date, p_user bigint DEFAULT NULL::bigint)
 RETURNS TABLE(user_id bigint, plan text, label text, from_day date, to_day date, counted numeric, amount numeric, paid_from date, paid_to date)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
declare
  v_rules  jsonb := public.bonus_rules();
  v_first  int   := greatest(coalesce((v_rules->>'first_days')::int, 5), 1);
  v_tz     text  := public.business_tz();
  v_today  date  := (now() at time zone public.business_tz())::date;
  per      record;
  nxt      record;
  q        record;
  u        record;
  h        record;
  m        date;
  t        record;
  v_n      numeric;
  v_amt    numeric;
  v_was    numeric;
  v_prev   numeric;
  v_at     date;
  v_paid   record;
  v_end    timestamptz;
  v_back   public.pay_period_span[];
  v_q0     timestamptz;
  v_q1     timestamptz;
begin
  for per in select pp.s, pp.e from public.pay_periods_in(p_from - 70, p_to) pp loop
    -- As things stood when the period closed (or now, while it is open).
    v_end := least(now(), (per.e + 1)::timestamp at time zone v_tz);
    for h in
      select per.s as hs, least(per.s + v_first - 1, per.e) as he, 1 as half
      union all
      select per.s + v_first, per.e, 2 where per.s + v_first <= per.e
    loop
      -- A lead manager's units, paid the same period.
      if per.e between p_from and p_to then
        for u in select pp.user_id as uid from public.pay_profiles pp
                  where pp.bonus_plan = 'lead' and (p_user is null or pp.user_id = p_user) loop
          v_n := public.bonus_units(u.uid, h.hs, h.he, v_end);
          if public.bonus_tier(v_rules->'lead_weekly', v_n) > 0 then
            user_id := u.uid; plan := 'lead'; label := 'Units'; from_day := h.hs; to_day := h.he;
            counted := v_n; amount := public.bonus_tier(v_rules->'lead_weekly', v_n); paid_from := per.s; paid_to := per.e;
            return next;
          end if;
        end loop;
      end if;
      -- An appointment manager's half, on the scale, paid the period after.
      select * into nxt from public.pay_period_of(per.e + 1);
      if nxt.ends_on between p_from and p_to then
        for u in select pp.user_id as uid from public.pay_profiles pp
                  where pp.bonus_plan = 'appointment' and (p_user is null or pp.user_id = p_user) loop
          v_n := public.bonus_appointments(u.uid, h.hs, h.he);
          v_amt := public.bonus_scale(v_rules->'appt_weekly_scale', v_n);
          if v_amt > 0 then
            user_id := u.uid; plan := 'appt_weekly'; label := 'Valid appointments'; from_day := h.hs; to_day := h.he;
            counted := v_n; amount := v_amt; paid_from := nxt.starts_on; paid_to := nxt.ends_on;
            return next;
          end if;
        end loop;
      end if;
    end loop;
  end loop;

  -- An earlier half's units bonus taken back: leads found invalid during period q, from a half paid before it.
  -- The periods worked out once (not a lookup a day for every period), and a period q looked into only for
  -- a manager with a lead, appointment or dec sheet taken back during it: nothing else lowers an earlier half.
  v_back := array(select row(pp.s, pp.e)::public.pay_period_span from public.pay_periods_in(p_from - 31 - 180 - 62, p_to) pp);
  for q in select pp.s, pp.e from public.pay_periods_in(p_from - 31, p_to) pp loop
    continue when q.e < p_from or q.e > p_to or q.s > v_today;
    v_q0 := q.s::timestamp at time zone v_tz;
    v_q1 := least(now(), (q.e + 1)::timestamp at time zone v_tz);
    for u in select pp.user_id as uid from public.pay_profiles pp
              where pp.bonus_plan = 'lead' and (p_user is null or pp.user_id = p_user)
                and exists (select 1 from public.pay_events pe
                             where pe.user_id = pp.user_id and pe.kind in ('lead', 'appointment', 'dec_sheet')
                               and (pe.is_chargeback or pe.reverses_id is not null)
                               and pe.created_at > v_q0 and pe.created_at <= v_q1) loop
      for per in
        select b.s, b.e from unnest(v_back) b where b.e < q.s and b.e >= q.s - 180 order by b.s
      loop
        for h in
          select per.s as hs, least(per.s + v_first - 1, per.e) as he
          union all
          select per.s + v_first, per.e where per.s + v_first <= per.e
        loop
          v_was := public.bonus_tier(v_rules->'lead_weekly', public.bonus_units(u.uid, h.hs, h.he, q.s::timestamp at time zone v_tz));
          continue when v_was = 0;
          v_n := public.bonus_units(u.uid, h.hs, h.he, least(now(), (q.e + 1)::timestamp at time zone v_tz));
          v_amt := public.bonus_tier(v_rules->'lead_weekly', v_n);
          if v_amt < v_was then
            user_id := u.uid; plan := 'lead_adjust'; label := 'Units bonus taken back'; from_day := h.hs; to_day := h.he;
            counted := v_n; amount := v_amt - v_was; paid_from := q.s; paid_to := q.e;
            return next;
          end if;
        end loop;
      end loop;
    end loop;
  end loop;

  -- An appointment manager's month (its valid appointments' dates in it): each tier paid in the period its last appointment's date passes.
  for m in select generate_series(date_trunc('month', p_from - 150)::date, date_trunc('month', p_to)::date, interval '1 month')::date loop
    for u in select pp.user_id as uid from public.pay_profiles pp
              where pp.bonus_plan = 'appointment' and (p_user is null or pp.user_id = p_user) loop
      v_n := public.bonus_appointments(u.uid, m, (m + interval '1 month')::date - 1);
      v_prev := 0;
      for t in select (x->>'at')::int as at_n, (x->>'amount')::numeric as amt
                 from jsonb_array_elements(v_rules->'appt_monthly') x order by 1 loop
        exit when v_n < t.at_n;
        -- The date the tier is reached: the month over, and the t.at_n-th appointment's date passed.
        -- Counted by their dates in the month (Dec 2026), as bonus_appointments() counts them.
        select greatest((m + interval '1 month')::date, a.appt_date + 1) into v_at
          from public.appointments a
         where a.user_id = u.uid and a.deleted_at is null and a.invalid_at is null and a.qa_status is distinct from 'failed'
           and a.appt_date between m and (m + interval '1 month')::date - 1
         order by a.appt_date, a.id
         offset t.at_n - 1 limit 1;
        if v_at is not null and v_at <= v_today then
          select * into v_paid from public.pay_period_of(v_at);
          if v_paid.ends_on between p_from and p_to then
            user_id := u.uid; plan := 'appt_monthly'; label := to_char(m, 'FMMonth') || ' valid appointments';
            from_day := m; to_day := (m + interval '1 month')::date - 1; counted := t.at_n;
            amount := case when coalesce((v_rules->>'monthly_total')::boolean, true) then t.amt - v_prev else t.amt end;
            paid_from := v_paid.starts_on; paid_to := v_paid.ends_on;
            if amount > 0 then return next; end if;
          end if;
        end if;
        v_prev := t.amt;
      end loop;
    end loop;
  end loop;
end $function$
;

CREATE OR REPLACE FUNCTION public.bonus_notify(p_user bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_rules jsonb := public.bonus_rules();
  v_first int   := greatest(coalesce((v_rules->>'first_days')::int, 5), 1);
  v_today date  := (now() at time zone public.business_tz())::date;
  v_plan  text;
  per     record;
  v_hs    date;
  v_he    date;
  v_n     numeric;
  t       record;
  v_new   boolean;
  v_days  text;
begin
  select bonus_plan into v_plan from public.pay_profiles where user_id = p_user;
  if v_plan is null then return; end if;
  select * into per from public.pay_period_of(v_today);
  if v_today < per.starts_on + v_first then
    v_hs := per.starts_on; v_he := least(per.starts_on + v_first - 1, per.ends_on);
  else
    v_hs := per.starts_on + v_first; v_he := per.ends_on;
  end if;
  v_days := to_char(v_hs, 'FMMM/FMDD') || '–' || to_char(v_he, 'FMMM/FMDD');
  if v_plan = 'lead' then
    v_n := public.bonus_units(p_user, v_hs, v_he);
    for t in select (x->>'at')::numeric as at_n, (x->>'amount')::numeric as amt
               from jsonb_array_elements(v_rules->'lead_weekly') x order by 1 loop
      continue when v_n < t.at_n;
      insert into public.bonus_notices (user_id, key) values (p_user, 'lead:' || v_hs || ':' || t.at_n)
      on conflict do nothing returning true into v_new;
      if v_new then
        -- Written straight in: notify_users() leaves out whoever is acting, and here that is the manager themselves.
        insert into public.notifications (user_id, kind, title, body, link)
        values (p_user, 'system', 'Congrats! You hit your ' || to_char(t.amt, 'FM$999,990') || ' bonus',
          t.at_n || ' units ' || v_days || ' · on this pay period''s check', '/reports/pay');
      end if;
      v_new := null;
    end loop;
  else
    v_n := public.bonus_appointments(p_user, v_hs, v_he);
    for t in select (x->>'from')::numeric as at_n, (x->>'each')::numeric as each_
               from jsonb_array_elements(v_rules->'appt_weekly_scale') x order by 1 loop
      continue when v_n < t.at_n;
      insert into public.bonus_notices (user_id, key) values (p_user, 'appointment:' || v_hs || ':' || t.at_n)
      on conflict do nothing returning true into v_new;
      if v_new then
        insert into public.notifications (user_id, kind, title, body, link)
        values (p_user, 'system',
          'Congrats! You hit your ' || to_char(public.bonus_scale(v_rules->'appt_weekly_scale', t.at_n), 'FM$999,990') || ' bonus',
          t.at_n || ' valid appointments ' || v_days || ' · ' || to_char(t.each_, 'FM$999,990') || ' more for each one after this · on next pay period''s check, if they stay valid',
          '/reports/pay');
      end if;
      v_new := null;
    end loop;
  end if;
end $function$
;

-- Notices sent under the old count that the new one doesn't reach: the notice, and its notification, taken back.
do $$
declare
  v_first int := greatest(coalesce((public.bonus_rules()->>'first_days')::int, 5), 1);
  n record;
  v_hs date;
  v_he date;
  v_at numeric;
  per record;
begin
  for n in select bn.user_id, bn.key from public.bonus_notices bn
            where bn.key like 'appointment:%' and bn.created_at > now() - interval '60 days' loop
    v_hs := split_part(n.key, ':', 2)::date;
    v_at := split_part(n.key, ':', 3)::numeric;
    select * into per from public.pay_period_of(v_hs);
    v_he := case when v_hs = per.starts_on then least(per.starts_on + v_first - 1, per.ends_on) else per.ends_on end;
    continue when public.bonus_appointments(n.user_id, v_hs, v_he) >= v_at;
    delete from public.bonus_notices where user_id = n.user_id and key = n.key;
    delete from public.notifications
     where user_id = n.user_id and kind = 'system' and title like 'Congrats! You hit your%'
       and body like v_at || ' valid appointments set ' || to_char(v_hs, 'FMMM/FMDD') || '–' || to_char(v_he, 'FMMM/FMDD') || '%';
  end loop;
end $$;

notify pgrst, 'reload schema';
