-- An appointment project's goals, the total of its lead projects' (Sean, Dec 2026: "4 lead projects that promote to 1
-- appt project… each of the lead projects had their own lead goal. I like to keep the overall lead & appt goal for the
-- appt project reflecting the total goals for the lead projects that are promoting to it… Can you setup the system to
-- where an appt project's lead and appt goals update automatically"). Kept so by the database, so the project's page,
-- Project Goals and the Match report all read the same figures, as they do now.
--
--   An appointment project that lead projects promote to (appt_project_id; deleted ones don't count) has, for leads
--   and for appointments, when any of them has that goal:
--     the goal (total)   the sum of theirs: each one's total, or else its monthly goal × its months (as the app counts
--                        them: start to due date, else 12)
--     the goal a month   the sum of theirs: each one's monthly goal, or else its total over its months (rounded up)
--   A kind none of them has a goal for is left as set on the appointment project itself.
--   Totaled again whenever one of them is added, moved to another appointment project, deleted or restored, or its
--   goals or dates change; and an edit to the appointment project's own goals is put back to the total.
--
-- Safe to run more than once.

-- A goal's months, as goalFromMonthly() counts them (src/lib/project-goals.js).
create or replace function public.goal_months(p_start date, p_end date)
returns integer
language sql immutable as $$
  select case when p_start is not null and p_end is not null and p_end >= p_start
              then greatest(1, round((p_end - p_start + 1) / (365.25 / 12))::int)
              else 12 end;
$$;

/** The lead projects' goals for an appointment project, summed: { lead_goal, lead_goal_month, appt_goal, appt_goal_month, feeders }. */
create or replace function public.appt_goal_totals(p_appt bigint)
returns table (feeders integer, lead_goal integer, lead_goal_month integer, appt_goal integer, appt_goal_month integer)
language sql stable security definer set search_path = public as $$
  with f as (
    select p.lead_goal, p.lead_goal_month, p.appt_goal, p.appt_goal_month,
           public.goal_months(p.start_date, p.end_date) as months,
           (p.start_date is not null and p.end_date is not null and p.end_date >= p.start_date) as dated
      from public.projects p
     where p.appt_project_id = p_appt and p.id <> p_appt and p.deleted_at is null
  ), e as (
    select case when lead_goal > 0 then lead_goal when lead_goal_month > 0 then lead_goal_month * months end as lt,
           case when lead_goal_month > 0 then lead_goal_month when lead_goal > 0 and dated then ceil(lead_goal::numeric / months)::int end as lm,
           case when appt_goal > 0 then appt_goal when appt_goal_month > 0 then appt_goal_month * months end as at,
           case when appt_goal_month > 0 then appt_goal_month when appt_goal > 0 and dated then ceil(appt_goal::numeric / months)::int end as am
      from f
  )
  select count(*)::int, sum(lt)::int, sum(lm)::int, sum(at)::int, sum(am)::int from e;
$$;
revoke execute on function public.appt_goal_totals(bigint) from public, anon;
grant execute on function public.appt_goal_totals(bigint) to authenticated;

-- On the appointment project itself: its goals put to the totals, whenever it is saved.
create or replace function public.tg_projects_appt_goals()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  t record;
begin
  select * into t from public.appt_goal_totals(new.id);
  if t.feeders = 0 then
    return new;
  end if;
  if t.lead_goal is not null or t.lead_goal_month is not null then
    new.lead_goal := t.lead_goal;
    new.lead_goal_month := t.lead_goal_month;
  end if;
  if t.appt_goal is not null or t.appt_goal_month is not null then
    new.appt_goal := t.appt_goal;
    new.appt_goal_month := t.appt_goal_month;
  end if;
  return new;
end $$;
revoke execute on function public.tg_projects_appt_goals() from public, anon, authenticated;

drop trigger if exists projects_appt_goals on public.projects;
-- No loop: an appointment project promotes to none, so its own save totals nothing further.
create trigger projects_appt_goals before update on public.projects
  for each row execute function public.tg_projects_appt_goals();

-- On a lead project: the appointment project it promotes to (and the one it did) totaled again.
create or replace function public.tg_projects_feed_goals()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.projects p set updated_at = p.updated_at
   where p.id in (case when tg_op <> 'INSERT' then old.appt_project_id end, case when tg_op <> 'DELETE' then new.appt_project_id end)
     and p.id <> coalesce(case when tg_op <> 'DELETE' then new.id end, old.id);
  return null;
end $$;
revoke execute on function public.tg_projects_feed_goals() from public, anon, authenticated;

drop trigger if exists projects_feed_goals_ins on public.projects;
create trigger projects_feed_goals_ins after insert on public.projects
  for each row when (new.appt_project_id is not null) execute function public.tg_projects_feed_goals();
drop trigger if exists projects_feed_goals_upd on public.projects;
create trigger projects_feed_goals_upd after update on public.projects
  for each row when (
    (old.appt_project_id is not null or new.appt_project_id is not null) and (
      old.appt_project_id is distinct from new.appt_project_id or old.deleted_at is distinct from new.deleted_at
      or old.lead_goal is distinct from new.lead_goal or old.lead_goal_month is distinct from new.lead_goal_month
      or old.appt_goal is distinct from new.appt_goal or old.appt_goal_month is distinct from new.appt_goal_month
      or old.start_date is distinct from new.start_date or old.end_date is distinct from new.end_date))
  execute function public.tg_projects_feed_goals();
drop trigger if exists projects_feed_goals_del on public.projects;
create trigger projects_feed_goals_del after delete on public.projects
  for each row when (old.appt_project_id is not null) execute function public.tg_projects_feed_goals();

-- The appointment projects there are now, totaled.
update public.projects p set updated_at = p.updated_at
 where exists (select 1 from public.projects f where f.appt_project_id = p.id and f.id <> p.id and f.deleted_at is null);

-- Which project promotes to which, for the project form (it says an appointment project's goals are totaled).
do $$
declare
  def text;
begin
  select pg_get_functiondef('public.get_lookups'::regproc) into def;
  if position('''appt_project_id'', p.appt_project_id' in def) > 0 then
    return;
  end if;
  if position('''type'', t.code)' in def) = 0 then
    raise warning 'appt goals: get_lookups() does not list projects as expected; the project form will not say the goals are totaled';
    return;
  end if;
  execute replace(def, '''type'', t.code)', '''type'', t.code, ''appt_project_id'', p.appt_project_id)');
end $$;

notify pgrst, 'reload schema';
