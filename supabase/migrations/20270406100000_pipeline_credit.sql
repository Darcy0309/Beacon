-- The Pipeline Report's "No manager" rows (Sean, Dec 2026: "On the ones that are duplicating and showing 'No Manager', if
-- you look at the far right column, they're showing managers assigned?"). A name nobody holds (an imported list's old
-- results; an appointment once set) was its project's "No manager" row, shared by every manager on it. Now it is
-- credited to whoever worked it there:
--
--   who set its appointment on the project, else who last called it there, else the project's only manager
--
-- and is "No manager" only when none of those says (an imported name never called, on a project with several managers).
-- The Manager filter takes them as credited.
--
-- Safe to run more than once.

CREATE OR REPLACE FUNCTION public.pipeline_report(p_months integer[] DEFAULT NULL::integer[], p_project_ids bigint[] DEFAULT NULL::bigint[], p_company_id bigint DEFAULT NULL::bigint, p_type text DEFAULT NULL::text, p_rep_id bigint DEFAULT NULL::bigint, p_user_ids bigint[] DEFAULT NULL::bigint[])
 RETURNS TABLE(project_id bigint, project text, project_type text, time_zone text, state text, manager_id bigint, manager_first text, manager_last text, last_appt_set date, last_worked timestamp with time zone, calls bigint, months jsonb, total bigint, appts bigint, off_list bigint, viable_left bigint, pay numeric, special_pay numeric, sales_rep_first text, sales_rep_last text, shared_with jsonb, special_goal integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_me     bigint := public.app_user_id();
  v_tz     text := public.business_tz();
  v_today  date := (now() at time zone public.business_tz())::date;
  v_months int[] := p_months;
  v_allowed bigint[];
begin
  if v_me is null or not public.is_staff() then
    raise exception 'The Pipeline Report is for staff' using errcode = '42501';
  end if;
  if v_months is null or cardinality(v_months) = 0 then
    v_months := array(select ((extract(month from v_today)::int - 1 + i) % 12) + 1 from generate_series(1, 3) i);
  end if;
  -- The projects this person may read: every one (an administrator), or those they are assigned to.
  if public.is_admin() then
    v_allowed := p_project_ids;
  else
    v_allowed := array(select pa.project_id from public.project_assignments pa where pa.ae_user_id = v_me
                        and (p_project_ids is null or pa.project_id = any(p_project_ids)));
  end if;

  return query
  with raw as (
    -- Every name renewing in the months, a manager's or nobody's (the manager filter applied once each is credited).
    select x.lead_id, x.project_id as pid, x.user_id, x.month as m, x.bucket
      from public.xdate_names(v_allowed, p_company_id, p_type, p_rep_id, null) x
     where x.month = any(v_months)
  ), credited as (
    -- A name nobody holds, credited to whoever worked it on the project: who set its appointment, else who last called
    -- it, else the project's only manager. Nobody's (uid null) only when none of those says.
    select r.pid, r.m, r.bucket,
           coalesce(r.user_id,
             (select a.user_id from public.appointments a
               where a.lead_id = r.lead_id and coalesce(a.set_project_id, a.project_id) = r.pid and a.deleted_at is null and a.user_id is not null
               order by coalesce(a.appt_create_date, a.created_at) desc limit 1),
             (select cr.user_id from public.call_records cr
               where cr.lead_id = r.lead_id and cr.project_id = r.pid and cr.user_id is not null
               order by cr.call_date desc limit 1),
             (select min(pa.ae_user_id) from public.project_assignments pa join public.users o on o.id = pa.ae_user_id
               where pa.project_id = r.pid and o.status = 'active' and o.deleted_at is null
              having count(*) = 1)) as uid
      from raw r
  ), names as (
    select c.pid, c.uid, c.m, c.bucket from credited c
     where p_user_ids is null or c.uid = any(p_user_ids)
  ), per_month as (
    select n.pid, n.uid, n.m, count(*) as c from names n group by 1, 2, 3
  ), per_row as (
    select n.pid, n.uid, count(*) as total,
           count(*) filter (where n.bucket = 'appointment') as appts,
           count(*) filter (where n.bucket = 'off') as off_list,
           count(*) filter (where n.bucket = 'viable') as viable_left
      from names n group by 1, 2
  )
  select pr.id, pr.name, t.code,
         tz.name, coalesce(nullif(pr.state, ''), c.state),
         u.id, u.first_name, u.last_name,
         (select max((coalesce(a.appt_create_date, a.created_at) at time zone v_tz)::date) from public.appointments a
           where (r.uid is null or a.user_id = r.uid) and coalesce(a.set_project_id, a.project_id) = r.pid and a.deleted_at is null),
         (select max(cr.call_date) from public.call_records cr where (r.uid is null or cr.user_id = r.uid) and cr.project_id = r.pid),
         (select count(*) from public.call_records cr where (r.uid is null or cr.user_id = r.uid) and cr.project_id = r.pid
             and cr.call_date >= (date_trunc('month', v_today)::timestamp at time zone v_tz)),
         (select jsonb_object_agg(pm.m, pm.c) from per_month pm where pm.pid = r.pid and pm.uid is not distinct from r.uid),
         r.total, r.appts, r.off_list, r.viable_left,
         case when t.code = 'DBDV' then pr.lead_rate else pr.appointment_rate end,
         case when t.code = 'DBDV' then pr.special_rate else pr.confirmation_rate end,
         sr.first_name, sr.last_name,
         coalesce((select jsonb_agg(jsonb_build_object('first', o.first_name, 'last', o.last_name) order by o.first_name, o.last_name)
                     from public.project_assignments pa join public.users o on o.id = pa.ae_user_id
                    where pa.project_id = r.pid and pa.ae_user_id is distinct from r.uid and o.status = 'active' and o.deleted_at is null), '[]'::jsonb),
         case when t.code = 'DBDV' then pr.special_goal end
    from per_row r
    join public.projects pr on pr.id = r.pid
    left join public.users u on u.id = r.uid
    left join public.project_types t on t.id = pr.project_type_id
    left join public.companies c on c.id = pr.company_id
    left join public.timezones tz on tz.id = pr.timezone_id
    left join public.users sr on sr.id = c.sales_rep_id;
end $function$;

revoke execute on function public.pipeline_report(int[], bigint[], bigint, text, bigint, bigint[]) from public, anon;
grant execute on function public.pipeline_report(int[], bigint[], bigint, text, bigint, bigint[]) to authenticated;

notify pgrst, 'reload schema';
