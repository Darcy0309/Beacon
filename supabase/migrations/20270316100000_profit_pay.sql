-- What delivering each project cost in pay, for Contracts & Profit (Sean, Dec 2026: "what's been paid out to deliver the
-- work to managers, profitability total and by project… Hourly time too… the managers that are on hourly and not
-- producing will end up killing us and we'll need to see that").
--
--   profit_pay(from, to)   each person's pay over the days, as Pay & Hours works it out (pay_report(), a pay period at a
--                          time, so a hybrid's hourly against commission is weighed per period as they are paid), split
--                          by project:
--     production   the pay earned on that project (pay_events: leads, appointments, confirmations, Special Pay, dec
--                  sheets…), net of any charged back
--     other        the rest of their pay (a hybrid's hourly above their commission, bonuses), shared across the projects
--                  by the calls they made on each; with no calls in the period, on no project (project_id null)
--     minutes      their paid minutes, shared the same way
--     calls        the calls they made on it
--   Administrators only. Two minutes, for a long range.
--
-- Safe to run more than once.

create or replace function public.profit_pay(p_from date, p_to date)
returns table (project_id bigint, user_id bigint, production numeric, other numeric, minutes numeric, calls bigint)
language plpgsql stable security definer set search_path = public set statement_timeout = '120s' as $$
#variable_conflict use_column
declare
  v_tz text := public.business_tz();
  per  record;
  a    date;
  b    date;
begin
  if not public.is_admin() then
    raise exception 'Reports are for administrators' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from then
    raise exception 'Choose a start date on or before the end date' using errcode = '22023';
  end if;
  if p_to - p_from > 3660 then
    raise exception 'Choose a range of ten years or less' using errcode = '22023';
  end if;

  for per in select * from public.pay_periods_in(p_from, p_to) loop
    a := greatest(per.s, p_from);
    b := least(per.e, p_to);
    return query
    with pr as (
      select r.user_id as uid, coalesce(r.pay, 0) as pay, coalesce(r.paid_minutes, 0) as mins
        from public.pay_report(a, b) r
    ), ev as (
      select pe.user_id as uid, pe.project_id as pid, sum(pe.amount) as amt
        from public.pay_events pe
       where pe.created_at >= (a::timestamp at time zone v_tz) and pe.created_at < ((b + 1)::timestamp at time zone v_tz)
         and pe.user_id is not null and pe.project_id is not null
       group by 1, 2
    ), cl as (
      select cr.user_id as uid, cr.project_id as pid, count(*) as n
        from public.call_records cr
       where cr.call_date >= (a::timestamp at time zone v_tz) and cr.call_date < ((b + 1)::timestamp at time zone v_tz)
         and cr.user_id is not null and cr.project_id is not null
       group by 1, 2
    ), ct as (
      select cl.uid, sum(cl.n) as tot from cl group by 1
    ), rest as (
      select pr.uid, pr.pay - coalesce((select sum(ev.amt) from ev where ev.uid = pr.uid), 0) as other, pr.mins
        from pr
    ), keys as (
      select ev.uid, ev.pid from ev union select cl.uid, cl.pid from cl
    )
    select k.pid, k.uid,
           round(coalesce(ev.amt, 0), 2),
           coalesce(round(coalesce(r.other, 0) * coalesce(cl.n, 0) / nullif(ct.tot, 0), 2), 0),
           coalesce(round(coalesce(r.mins, 0) * coalesce(cl.n, 0) / nullif(ct.tot, 0), 1), 0),
           coalesce(cl.n, 0)::bigint
      from keys k
      left join ev on ev.uid = k.uid and ev.pid = k.pid
      left join cl on cl.uid = k.uid and cl.pid = k.pid
      left join ct on ct.uid = k.uid
      left join rest r on r.uid = k.uid
    union all
    -- Pay with no calls in the period to share it by: on no project.
    select null::bigint, r.uid, 0::numeric, round(r.other, 2), round(r.mins::numeric, 1), 0::bigint
      from rest r
     where not exists (select 1 from ct where ct.uid = r.uid)
       and (r.other <> 0 or r.mins > 0);
  end loop;
end $$;
revoke execute on function public.profit_pay(date, date) from public, anon;
grant execute on function public.profit_pay(date, date) to authenticated;

/**
 * What was delivered over the days, by project and by who: the leads (not invalid) and appointments (not invalid),
 * counted as billing counts them (report_events()). Administrators only.
 */
create or replace function public.profit_delivered(p_from date, p_to date)
returns table (project_id bigint, user_id bigint, leads bigint, appts bigint)
language sql stable security definer set search_path = public set statement_timeout = '120s' as $$
  select e.project_id, e.user_id,
         count(*) filter (where e.kind = 'lead' and not coalesce(e.invalid, false)),
         count(*) filter (where e.kind = 'appointment' and not coalesce(e.invalid, false))
    from public.report_events(p_from, p_to) e
   where public.is_admin() and e.project_id is not null
   group by 1, 2;
$$;
revoke execute on function public.profit_delivered(date, date) from public, anon;
grant execute on function public.profit_delivered(date, date) to authenticated;

notify pgrst, 'reload schema';
