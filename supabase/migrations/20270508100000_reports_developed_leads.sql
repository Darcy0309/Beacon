-- Reports' Leads Delivered (Sean, Dec 2026: "still put almost all of the leads as developed in Dec"): only the leads
-- developed (at the appointment stage), by the month developed, not every name on the lists; a DB dev name not yet
-- developed has no developed date, so all of them fell in the month their list was loaded. report_stats() also gives
-- 'names', every name, as 'leads' was. Safe to run twice.
CREATE OR REPLACE FUNCTION public.report_stats()
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  with z as (
    select public.business_tz() as tz
  ), l as (
    select state, status_id, result_id, sic_code,
           -- Delivered (Sean, Dec 2026): a lead developed, at the appointment stage; a DB dev name still being called
           -- isn't one (BTC's ~5,500 undeveloped names all counted, in the month their list was loaded).
           stage = 'appt' as delivered,
           -- The month it was developed (Sean, Dec 2026: an imported project's leads all fell in the month it was
           -- imported): the old system's QA_DATE_DBDV (a day, kept as midnight UTC), else when it was developed here,
           -- else its lead date.
           coalesce(to_char(qa_date_dbdv at time zone 'UTC', 'YYYY-MM'),
                    to_char(coalesce(promoted_at, lead_date, created_at) at time zone z.tz, 'YYYY-MM')) as ym
      from public.leads, z
  ), a as (
    select status_id, appt_date, to_char(appt_date, 'YYYY-MM') as ym from public.appointments where invalid_at is null
  ), f as (
    select rating, to_char(created_at at time zone z.tz, 'YYYY-MM') as ym from public.feedback, z where rating is not null
  ), months as (
    select i, date_trunc('month', now() at time zone z.tz) - (i * interval '1 month') as m
      from generate_series(0, 5) as i, z
  ), by_month as materialized (
    -- Each month's leads, appointments and ratings counted once (each month went through every name again).
    select ym, sum(leads)::bigint as leads, sum(appts)::bigint as appts, round(sum(rating_sum) / nullif(sum(ratings), 0), 1) as rating
      from (select ym, case when delivered then 1 else 0 end as leads, 0 as appts, 0::numeric as rating_sum, 0 as ratings from l
            union all select ym, 0, 1, 0, 0 from a
            union all select ym, 0, 0, rating, 1 from f) x
     group by ym
  )
  select jsonb_build_object(
    'leads',          (select count(*) from l where delivered),
    -- Every name on the lists, developed or not (an agent's share of the book).
    'names',          (select count(*) from l),
    'appts',          (select count(*) from a),
    'projects',       (select count(*) from public.projects),
    -- Show rate (Sean, Dec 2026): the appointments held of those whose day has come, none still ahead.
    'held',           (select count(*) from a join public.appointment_statuses s on s.id = a.status_id
                        where s.name = 'Held' and a.appt_date < public.business_today()),
    'past',           (select count(*) from a where a.appt_date < public.business_today()),
    'ratings',        (select jsonb_build_object('count', count(rating), 'avg', coalesce(avg(rating), 0)) from f),
    -- Where the names stand, by call result (by name: the two stages share some).
    'by_status',      (select coalesce(jsonb_object_agg(c.name, c.n), '{}'::jsonb)
                         from (select r.name, count(*) as n from l join public.call_results r on r.id = l.result_id group by r.name) c),
    -- The same, each stage's results apart: { "APPT": {name: n}, "DBDV": {name: n} }.
    'by_result',      (select coalesce(jsonb_object_agg(t.project_type, t.results), '{}'::jsonb)
                         from (select c.project_type, jsonb_object_agg(c.name, c.n) as results
                                 from (select r.project_type, r.name, count(*) as n
                                         from l join public.call_results r on r.id = l.result_id
                                        group by r.project_type, r.name) c
                                group by c.project_type) t),
    'by_state',       (select coalesce(jsonb_agg(jsonb_build_array(t.state, t.n) order by t.n desc, t.state), '[]'::jsonb)
                         from (select state, count(*) as n from l where state is not null group by state order by n desc, state limit 8) t),
    -- Top Business Classes (Sean, Dec 2026): [[2-digit SIC group, count], ...], the top eight, most first.
    'by_sic_group',   (select coalesce(jsonb_agg(jsonb_build_array(t.grp, t.n) order by t.n desc, t.grp), '[]'::jsonb)
                         from (select left(sic_code, 2) as grp, count(*) as n from l where sic_code ~ '^[0-9]{2}'
                                group by 1 order by n desc, grp limit 8) t),
    'appt_by_status', (select coalesce(jsonb_object_agg(s.name, c.n), '{}'::jsonb)
                         from (select status_id, count(*) as n from a group by status_id) c
                         join public.appointment_statuses s on s.id = c.status_id),
    'months',         (select jsonb_agg(jsonb_build_object(
                          'key',    to_char(m.m, 'YYYY-MM'),
                          'label',  to_char(m.m, 'Mon'),
                          'leads',  coalesce(bm.leads, 0),
                          'appts',  coalesce(bm.appts, 0),
                          'rating', bm.rating
                        ) order by m.i desc) from months m left join by_month bm on bm.ym = to_char(m.m, 'YYYY-MM'))
  );
$function$;

notify pgrst, 'reload schema';
