-- Contracts & Profit, counted from Lighthouse (Sean, Dec 2026: "it has appts going back a couple of years imported. Is
-- there a way we make the baseline from when we import to the new system"). The pay it is set against is only what was
-- paid here, so work done in the old system counted as delivered with no cost.
--
--   profit_figures(from, to, old)   { pay: [...], delivered: [...] }: profit_pay()'s rows added up by project and person,
--                                   and the leads and appointments delivered; without `old`, those that came in with an
--                                   import, already developed or already set, left out:
--     an appointment   made by no call here, and entered as its name was imported (within 15 minutes of it)
--     a lead           its name imported, and never called here on database development since
--   One value rather than rows: the API gives at most 1,000 rows, and a long range of them has more.
--   Administrators only. Safe to run more than once.

create or replace function public.profit_figures(p_from date, p_to date, p_old boolean default false)
returns jsonb
language plpgsql stable security definer set search_path = public set statement_timeout = '120s' as $$
begin
  if not public.is_admin() then
    raise exception 'Reports are for administrators' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'pay', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from (
      select p.project_id, p.user_id, sum(p.production) as production, sum(p.other) as other, sum(p.minutes) as minutes, sum(p.calls) as calls
        from public.profit_pay(p_from, p_to) p group by 1, 2) t),
    'delivered', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from (
      select e.project_id, e.user_id,
             count(*) filter (where e.kind = 'lead') as leads,
             count(*) filter (where e.kind = 'appointment') as appts
        from public.report_events(p_from, p_to) e
        join public.leads l on l.id = e.lead_id
        left join public.appointments a on a.id = e.appointment_id
       where e.project_id is not null and not coalesce(e.invalid, false)
         and (p_old or l.import_date is null
              or (e.kind = 'appointment' and (a.call_record_id is not null or a.created_at > l.import_date + interval '15 minutes'))
              or (e.kind = 'lead' and exists (select 1 from public.call_records cr
                                               where cr.lead_id = l.id and cr.stage = 'dbdev' and cr.call_date >= l.import_date)))
       group by 1, 2) t));
end $$;
revoke execute on function public.profit_figures(date, date, boolean) from public, anon;
grant execute on function public.profit_figures(date, date, boolean) to authenticated;

notify pgrst, 'reload schema';
