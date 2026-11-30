-- The Account Managers page, opened up (Sean, Nov 2026: "for the Leads, Appointments, Projects not worked in 7 days
-- columns… can a list open up for that data by clicking on the #s?"; "a great stat would be the # of projects a
-- manager has that haven't been worked in more than 7 days"). For administrators, read with the server's own rights
-- after checking (as manager_period_stats is).
--
--   manager_stale_projects(p_days)   each manager's active projects (assigned to them, the project Active) they
--                                    haven't called on in more than p_days days, or ever: the last call theirs
--   manager_list(p_user, p_kind, p_from, p_to)
--                                    what one manager's figure counts, a row each, as the page counts it:
--     developed     leads they developed (DB dev): their lead pay events, less chargebacks (production_report)
--     appts         appointments they set: their appointment pay events, less chargebacks (production_report)
--     called        leads at appointment setting they called, each once, on the last day they did
--     invalidAppts  appointments they set marked invalid in the days
--     invalidLeads  leads they developed marked invalid (a Lead-Invalid result) in the days
--     held          leads at appointment setting assigned to them now (user_workload's leads_held)
--   Days are the business's, both ends kept; at most 1,000 rows, newest first.
--
-- Safe to run more than once.

create or replace function public.manager_stale_projects(p_days int default 7)
returns table (user_id bigint, project_id bigint, project text, client text, last_worked timestamptz)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not public.is_admin() then
    raise exception 'Only an administrator can see the team''s figures' using errcode = '42501';
  end if;
  return query
  select pa.ae_user_id, p.id, p.name, c.name, w.last_worked
    from public.project_assignments pa
    join public.users u on u.id = pa.ae_user_id and u.role = 'manager' and u.deleted_at is null
    join public.projects p on p.id = pa.project_id
    join public.project_statuses s on s.id = p.status_id and s.name = 'Active'
    left join public.companies c on c.id = p.company_id
    left join lateral (
      select max(cr.call_date) as last_worked from public.call_records cr
       where cr.project_id = p.id and cr.user_id = pa.ae_user_id
    ) w on true
   where w.last_worked is null or w.last_worked < now() - make_interval(days => greatest(coalesce(p_days, 7), 1))
   order by pa.ae_user_id, w.last_worked nulls first, p.name;
end $$;

revoke execute on function public.manager_stale_projects(int) from public, anon;
grant execute on function public.manager_stale_projects(int) to authenticated;

create or replace function public.manager_list(p_user bigint, p_kind text, p_from date, p_to date)
returns table (lead_id bigint, company text, project_id bigint, project text, day date, note text)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_tz    text := public.business_tz();
  v_start timestamptz := (p_from::timestamp at time zone v_tz);
  v_end   timestamptz := ((p_to + 1)::timestamp at time zone v_tz);
begin
  if not public.is_admin() then
    raise exception 'Only an administrator can see the team''s figures' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 400 then
    raise exception 'Choose up to a year of days' using errcode = '22023';
  end if;

  if p_kind in ('developed', 'appts') then
    return query
    select pe.lead_id, l.company_name, pe.project_id, p.name, (pe.created_at at time zone v_tz)::date, null::text
      from public.pay_events pe
      left join public.leads l on l.id = pe.lead_id
      left join public.projects p on p.id = pe.project_id
     where pe.user_id = p_user and pe.kind = case p_kind when 'developed' then 'lead' else 'appointment' end
       and not pe.is_chargeback and pe.created_at >= v_start and pe.created_at < v_end
     order by pe.created_at desc
     limit 1000;
  elsif p_kind = 'called' then
    return query
    select x.lead_id, l.company_name, x.project_id, p.name, (x.last_call at time zone v_tz)::date, r.name
      from (
        select distinct on (c.lead_id) c.lead_id, c.project_id, c.call_date as last_call, c.result_id
          from public.call_records c
         where c.user_id = p_user and c.stage = 'appt' and c.call_date >= v_start and c.call_date < v_end
         order by c.lead_id, c.call_date desc
      ) x
      left join public.leads l on l.id = x.lead_id
      left join public.projects p on p.id = x.project_id
      left join public.call_results r on r.id = x.result_id
     order by x.last_call desc
     limit 1000;
  elsif p_kind = 'invalidAppts' then
    return query
    select a.lead_id, l.company_name, coalesce(a.set_project_id, a.project_id), p.name, (a.invalid_at at time zone v_tz)::date,
           'Appointment ' || to_char(a.appt_date, 'FMMM/FMDD/YYYY')
      from public.appointments a
      left join public.leads l on l.id = a.lead_id
      left join public.projects p on p.id = coalesce(a.set_project_id, a.project_id)
     where a.user_id = p_user and a.deleted_at is null and a.invalid_at >= v_start and a.invalid_at < v_end
     order by a.invalid_at desc
     limit 1000;
  elsif p_kind = 'invalidLeads' then
    return query
    select c.lead_id, l.company_name, c.project_id, p.name, (c.call_date at time zone v_tz)::date, r.name
      from public.call_records c
      join public.call_results r on r.id = c.result_id and r.effect = 'lead_invalid'
      join public.leads l on l.id = c.lead_id
      left join public.projects p on p.id = c.project_id
     where l.dbdv_user_id = p_user and c.call_date >= v_start and c.call_date < v_end
     order by c.call_date desc
     limit 1000;
  elsif p_kind = 'held' then
    return query
    select l.id, l.company_name, l.project_id, p.name, (l.date_last_worked at time zone v_tz)::date, r.name
      from public.leads l
      join public.call_results r on r.id = l.result_id
      left join public.projects p on p.id = l.project_id
     where l.assigned_user_id = p_user and l.stage = 'appt'
     order by l.date_last_worked desc nulls last, l.company_name
     limit 1000;
  else
    raise exception 'Unknown list: %', p_kind using errcode = '22023';
  end if;
end $$;

revoke execute on function public.manager_list(bigint, text, date, date) from public, anon;
grant execute on function public.manager_list(bigint, text, date, date) to authenticated;

notify pgrst, 'reload schema';
