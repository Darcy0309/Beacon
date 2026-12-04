-- The dashboard's figures in one pass over the leads, not two (Dec 2026: the dashboard is opened by everyone, many
-- times a day, and on a busy database each pass over every lead counts): each project's count, its last 30 days and
-- the 30 before, and the eight weeks of the chart, read together. Same figures as before.
--
-- As 20270220100000 has it, with only that change. Safe to run more than once.

create or replace function public.dashboard_stats()
returns jsonb
language sql stable security invoker set search_path = public as $$
  with z as (
    select (now() at time zone public.business_tz())::date as today, now() as t
  ), leads_by as materialized (
    -- One pass over the leads: each project's count, by the eight weeks to now (0 the oldest; 7 ends now, from the
    -- same instants as before; null outside them) and whether in the last 30 days or the 30 before.
    select l.project_id,
           case when coalesce(l.lead_date, l.created_at) >= z.t - interval '56 days' and coalesce(l.lead_date, l.created_at) < z.t
                then 7 - (ceil(extract(epoch from (z.t - coalesce(l.lead_date, l.created_at))) / 604800)::int - 1) end as i,
           case when coalesce(l.lead_date, l.created_at) >= z.t - interval '30 days' then 1
                when coalesce(l.lead_date, l.created_at) >= z.t - interval '60 days' then 2 end as span,
           count(*) as n
      from public.leads l, z group by 1, 2, 3
  ), per_project as (
    select project_id, sum(n) as n, coalesce(sum(n) filter (where span = 1), 0) as d30, coalesce(sum(n) filter (where span = 2), 0) as d30_60
      from leads_by group by project_id
  ), lead_weeks as (
    select i, sum(n) as n from leads_by where i is not null group by i
  ), ac as (
    select count(*) as total,
           count(*) filter (where a.appt_date = z.today) as today,
           count(*) filter (where a.appt_date between z.today - 6 and z.today) as d7,
           count(*) filter (where a.appt_date between z.today - 13 and z.today - 7) as d7_14
      from public.appointments a, z where a.invalid_at is null
  ), appt_weeks as materialized (
    select 7 - (z.today - a.appt_date) / 7 as i, count(*) as n
      from public.appointments a, z
     where a.invalid_at is null and a.appt_date between z.today - 55 and z.today
     group by 1
  )
  select jsonb_build_object(
    'leads_total',    (select coalesce(sum(n), 0) from per_project),
    'leads_30d',      (select coalesce(sum(d30), 0) from per_project),
    'leads_30_60d',   (select coalesce(sum(d30_60), 0) from per_project),
    'appts_total',    (select total from ac),
    'appts_today',    (select today from ac),
    'appts_7d',       (select d7 from ac),
    'appts_7_14d',    (select d7_14 from ac),
    'active_clients', (select count(*) from public.companies where status = 'active'),
    'weeks',          (select jsonb_agg(jsonb_build_object(
                          'leads', coalesce((select n from lead_weeks lw where lw.i = w.i), 0),
                          'appts', coalesce((select n from appt_weeks aw where aw.i = w.i), 0)
                        ) order by w.i) from generate_series(0, 7) as w(i)),
    'project_leads',  (select coalesce(jsonb_agg(coalesce(c.n, 0) order by p.id), '[]'::jsonb)
                         from public.projects p left join per_project c on c.project_id = p.id),
    'reps',           public.rep_workload()
  );
$$;

notify pgrst, 'reload schema';
