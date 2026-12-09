-- Query speed: the appointment lists, the client appointment read, and
-- missing foreign-key indexes. No data changes; safe to re-run.

-- 1. business_tz(): it checked the saved zone against pg_timezone_names,
--    which reads the whole time zone list (about 24 ms) on every call, and
--    the appointment lists call it once per row. Now it asks Postgres to use
--    the zone and falls back to America/Phoenix if Postgres refuses it.
create or replace function public.business_tz()
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v text;
begin
  select s.value->>'name' into v from public.app_settings s where s.key = 'business_timezone';
  if v is null or v !~ '^[A-Za-z][A-Za-z0-9_+-]*(/[A-Za-z0-9_+-]+)*$'
     or v ~ '^(posix|right)/' or v = 'Factory' then
    return 'America/Phoenix';
  end if;
  perform now() at time zone v;
  return v;
exception when others then
  return 'America/Phoenix';
end;
$$;

-- 2. Small per-row helpers: a SET search_path stops Postgres from inlining a
--    SQL function, so every row paid a full function call (about 0.3 ms each
--    on a 2,000-row list). Their bodies name every table and function with
--    public., and none is SECURITY DEFINER, so the setting isn't needed.
alter function public.appointment_starts_at(date, text) reset search_path;
alter function public.appointment_update_status(text, date, text) reset search_path;
alter function public.appointment_update_label(text) reset search_path;
alter function public.update_due_on(date) reset search_path;

-- 3. client_appointments(): is_staff() and app_user_id() ran once per row
--    (now once per call), and the CASE on p_lead_id hid the appt_date index.
CREATE OR REPLACE FUNCTION public.client_appointments(p_from date, p_to date, p_project_id bigint DEFAULT NULL::bigint, p_status text DEFAULT NULL::text, p_company_id bigint DEFAULT NULL::bigint, p_lead_id bigint DEFAULT NULL::bigint)
 RETURNS TABLE(id bigint, lead_id bigint, company text, city text, state text, project_id bigint, project text, agent text, developed_at timestamp with time zone, appt_date date, appt_time text, status text, xdate date, manager text, manager_id bigint, update_status text, update_label text, update_at timestamp with time zone, update_by text, potential_premium numeric, total_premium numeric, sold_lines jsonb, due_on date, last_note text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with mine as (
    select p.id from public.projects p
     where p.deleted_at is null
       and (case when (select public.is_staff()) then (p_company_id is null or p.company_id = p_company_id)
                 else p.id in (select public.client_project_ids()) end)
       and (p_project_id is null or p.id = p_project_id)
  ), rows as (
    select ap.*, public.appointment_update_status(ap.client_result, ap.appt_date, ap.appt_time) as shown
      from public.appointments ap
     where (select public.app_user_id()) is not null
       and ap.deleted_at is null
       and coalesce(ap.project_id, ap.set_project_id) in (select id from mine)
       and ((select public.is_staff()) or coalesce(ap.qa_status, 'passed') = 'passed')
       and (ap.lead_id = p_lead_id or (p_lead_id is null and ap.appt_date between p_from and p_to))
  )
  select r.id, l.id, l.company_name, l.city, l.state, pr.id, pr.name,
         coalesce(nullif(btrim(r.rep_name), ''), nullif(btrim(pr.contact_name), '')),
         coalesce((select min(e.created_at) from public.pay_events e where e.appointment_id = r.id and e.kind = 'appointment' and not e.is_chargeback),
                  r.appt_create_date, r.created_at),
         r.appt_date, r.appt_time,
         case when r.invalid_at is not null then 'Appointment-Invalid'
              when r.confirmed_at is not null then 'Appointment-Confirmed' else 'Appointment' end,
         (select min(coalesce(i.ultimate_xdate, least(i.pkg_xdate, i.wc_xdate, i.auto_xdate, i.health_xdate, i.dental_xdate,
                                                      i.vision_xdate, i.prof_liab_xdate, i.do_xdate, i.eo_xdate)))
            from public.insurance_details i where i.lead_id = l.id),
         nullif(btrim(concat_ws(' ', u.first_name, u.last_name)), ''), u.id,
         r.shown, public.appointment_update_label(r.shown), r.client_result_at,
         nullif(btrim(concat_ws(' ', b.first_name, b.last_name)), ''),
         r.quoted_premium, r.written_premium, r.sold_lines, public.update_due_on(r.appt_date),
         (select x.note from public.appointment_updates x where x.appointment_id = r.id and x.note is not null order by x.created_at desc, x.id desc limit 1)
    from rows r
    join public.leads l on l.id = r.lead_id and l.deleted_at is null
    join public.projects pr on pr.id = coalesce(r.project_id, r.set_project_id)
    left join public.users u on u.id = r.user_id
    left join public.users b on b.id = r.client_result_by
   where p_status is null or r.shown = p_status
   order by r.appt_date desc, public.appointment_starts_at(r.appt_date, r.appt_time) desc, r.id desc
   limit 2000;
$function$

;

-- 4. A client's appointment read: the leads lookup now uses the
--    leads(project_id) index instead of scanning every lead. Same rows.
alter policy appointments_read on public.appointments using (
  (select public.is_staff())
  or (coalesce(qa_status, 'passed') = 'passed' and invalid_at is null
      and lead_id in (select l.id from public.leads l
                       where l.project_id = any (array(select public.client_project_ids())))));

-- 5. Foreign keys and filters with no index.
create index if not exists appointments_project_id_idx on public.appointments (project_id);
create index if not exists appointments_set_project_id_idx on public.appointments (set_project_id);
create index if not exists appointments_status_id_idx on public.appointments (status_id);
create index if not exists appointments_call_record_id_idx on public.appointments (call_record_id);
create index if not exists leads_status_id_idx on public.leads (status_id);
create index if not exists project_assignments_cl_user_idx on public.project_assignments (cl_user_id);
