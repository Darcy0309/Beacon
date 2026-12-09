-- Cleared lists under Settings › Deleted records, for certain (Sean, Dec 2026: "The lists I removed from Underwood about
-- 20 mins ago aren't showing here"). 20270315 and 20270411 added them by editing deleted_records()'s text, and left
-- it as it was (with only a warning) wherever that text wasn't exactly as expected. Here the function is written out
-- whole, as it stands with both: each clear not yet restored, as one, saying what it took, its names counted with it.
--
-- Safe to run more than once.

-- What an appointment project's clear took (20270411), in case that isn't on this database yet.
alter table public.list_clears add column if not exists everything boolean not null default false;

CREATE OR REPLACE FUNCTION public.deleted_records()
 RETURNS TABLE(kind text, id bigint, name text, detail text, deleted_at timestamp with time zone, deleted_by text, also bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with d as (
    select 'companies' as kind, c.id, c.name, null::text as detail, c.deleted_at, c.deleted_by from public.companies c
     where c.deleted_at is not null and c.deleted_via is null
    union all
    select 'projects', p.id, p.name, (select c.name from public.companies c where c.id = p.company_id), p.deleted_at, p.deleted_by from public.projects p
     where p.deleted_at is not null and p.deleted_via is null
    union all
    select 'leads', l.id, l.company_name, (select p.name from public.projects p where p.id = l.project_id), l.deleted_at, l.deleted_by from public.leads l
     where l.deleted_at is not null and l.deleted_via is null
    union all
    select 'appointments', a.id, coalesce((select l.company_name from public.leads l where l.id = a.lead_id), 'Appointment'),
           concat_ws(' at ', to_char(a.appt_date, 'Mon FMDD, YYYY'), a.appt_time), a.deleted_at, a.deleted_by from public.appointments a
     where a.deleted_at is not null and a.deleted_via is null
    union all
    select 'agencies', g.id, g.name, null, g.deleted_at, g.deleted_by from public.agencies g
     where g.deleted_at is not null and g.deleted_via is null
    union all
    select 'documents', f.id, f.name, f.file_type, f.deleted_at, f.deleted_by from public.documents f
     where f.deleted_at is not null and f.deleted_via is null
    union all
    select 'bulletin_board', b.id, left(b.message, 80), b.message_type, b.deleted_at, b.deleted_by from public.bulletin_board b
     where b.deleted_at is not null and b.deleted_via is null
    union all
    select 'users', u.id, nullif(concat_ws(' ', u.first_name, u.last_name), ''), u.email, u.deleted_at, u.deleted_by from public.users u
     where u.deleted_at is not null and u.deleted_via is null
    union all
    select 'list_clears', c.id, 'List cleared: ' || p.name,
           case when c.everything then 'Every name and appointment, on the projects tied to it too' when c.with_closed then 'Names still to call and those closed out' else 'Names still to call' end,
           c.cleared_at, c.cleared_by
      from public.list_clears c join public.projects p on p.id = c.project_id
     where exists (select 1 from public.leads l where l.deleted_via = 'list_clears:' || c.id)
  )
  select d.kind, d.id, d.name, d.detail, d.deleted_at,
         (select nullif(concat_ws(' ', u.first_name, u.last_name), '') from public.users u where u.id = d.deleted_by),
         (select count(*) from public.projects p where p.deleted_via = d.kind || ':' || d.id)
       + (select count(*) from public.leads l where l.deleted_via = d.kind || ':' || d.id)
       + (select count(*) from public.appointments a where a.deleted_via = d.kind || ':' || d.id)
    from d
   where public.is_admin()
   order by d.deleted_at desc, d.kind, d.id
   limit 500;
$function$
;

revoke execute on function public.deleted_records() from public, anon;
grant execute on function public.deleted_records() to authenticated;

-- A cleared list's CSV (Settings › Deleted records) reads which clear it was with the server's own key, after
-- checking the one asking is an administrator (api/list-clears/[id]/export).
grant select on public.list_clears to service_role;

notify pgrst, 'reload schema';
