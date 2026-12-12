-- The Sale Pipeline over a range of days (Sean, Dec 2026: "add a custom range filter for this - it currently only shows
-- the current year and no way to change it … the full year (eg, July to July) … or year to date since they started with
-- us going back several years").
--
--   client_sales(company, project, from, to)   the pipeline from `from` to `to` (to: today when null): premium written
--                                               on sales closed in those days, a month at a time from from's month to
--                                               to's (at most 120). Also { ranged, end, count }.
--   client_sales(company, project)              as before (twelve months from the campaign's start month, moved on by
--                                               whole years until they hold today), now through the one above.
--
-- The two-argument one stays (a wrapper) so that 20270502100000, run again, still finds it. Safe to run twice.

-- A sale's date closed (20270502100000's column): here too, so this runs on its own, before or after that one.
alter table public.appointments add column if not exists sold_on date;

create or replace function public.client_sales(p_company_id bigint, p_project_id bigint, p_from date, p_to date)
returns jsonb
language sql stable set search_path = public as $$
  with z as (
    select public.business_tz() as tz, (now() at time zone public.business_tz())::date as today
  ), co as (
    select coalesce(p_company_id, public.app_company_id()) as id
  ), p as (
    select pr.id, pr.start_date from public.projects pr, co
     where pr.company_id = co.id and pr.deleted_at is null and (p_project_id is null or pr.id = p_project_id)
  ), s0 as (
    select coalesce(date_trunc('month', (select min(start_date) from p))::date, date_trunc('year', z.today)::date) as first, z.today from z
  ), s as (
    -- No range: from the campaign's start month, moved on by whole years until it holds today (a start still ahead
    -- stays where it is). A range: from its first day's month.
    select case when p_from is not null then date_trunc('month', p_from)::date
                else (first + make_interval(years => greatest(0, floor(((extract(year from today) - extract(year from first)) * 12
                       + extract(month from today) - extract(month from first)) / 12)::int)))::date end as first,
           today from s0
  ), r0 as (
    -- The days whose sales count: a range's own; else the twelve months.
    select s.first, s.today, coalesce(p_from, s.first) as d_from,
           case when p_from is not null then coalesce(p_to, s.today) else (s.first + interval '12 months')::date - 1 end as d_to
      from s
  ), r as (
    select r0.*, least(120, greatest(1, ((extract(year from d_to) - extract(year from first)) * 12
             + extract(month from d_to) - extract(month from first))::int + 1)) as n
      from r0
  ), a as (
    select public.appointment_update_status(ap.client_result, ap.appt_date, ap.appt_time) as result,
           ap.quoted_premium, ap.written_premium, coalesce(ap.sold_on, (ap.client_result_at at time zone z.tz)::date) as at
      from public.appointments ap, z
     where coalesce(ap.project_id, ap.set_project_id) in (select id from p)
       and ap.deleted_at is null and ap.invalid_at is null and coalesce(ap.qa_status, 'passed') = 'passed'
  ), sold as (
    select a.written_premium, a.at from a, r where a.result = 'sold' and a.at between r.d_from and r.d_to
  )
  select jsonb_build_object(
    'year', (select extract(year from first)::int from r),
    'start', (select d_from from r),
    'end', (select d_to from r),
    'ranged', p_from is not null,
    'count', (select n from r),
    'started', (select min(start_date) from p),
    'written', (select coalesce(sum(written_premium), 0) from sold),
    'pipe', (select coalesce(sum(quoted_premium), 0) from a where result = 'valid_quoting'),
    'goal', (select g.premium_goal from public.client_goals g, co, r where g.company_id = co.id and g.year = extract(year from r.first)::int),
    'sold', (select count(*) from a where result = 'sold'),
    'considered', (select count(*) from a where result in ('valid', 'valid_quoting', 'valid_not_quoting', 'quoted_not_sold', 'sold')),
    'current', (select ((extract(year from today) - extract(year from first)) * 12 + extract(month from today) - extract(month from first))::int + 1 from r),
    'months', (select jsonb_agg(jsonb_build_object(
                 'month', i, 'key', to_char((r.first + make_interval(months => i - 1))::date, 'YYYY-MM'),
                 -- More than a year: the year too (Jul 25).
                 'label', to_char((r.first + make_interval(months => i - 1))::date, case when r.n > 12 then 'Mon YY' else 'Mon' end),
                 'written', (select coalesce(sum(written_premium), 0) from sold
                              where date_trunc('month', sold.at) = date_trunc('month', r.first + make_interval(months => i - 1)))
               ) order by i) from r, generate_series(1, r.n) i)
  );
$$;
revoke execute on function public.client_sales(bigint, bigint, date, date) from public, anon;
grant execute on function public.client_sales(bigint, bigint, date, date) to authenticated;

-- As it was, through the one above.
create or replace function public.client_sales(p_company_id bigint default null, p_project_id bigint default null)
returns jsonb
language sql stable set search_path = public as $$
  -- The four-argument one dates a sale by ap.sold_on, its date closed (20270502100000 looks for that here).
  select public.client_sales(p_company_id, p_project_id, null::date, null::date);
$$;
revoke execute on function public.client_sales(bigint, bigint) from public, anon;
grant execute on function public.client_sales(bigint, bigint) to authenticated;

notify pgrst, 'reload schema';
