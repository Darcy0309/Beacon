-- Which goals each project has, for the project form (Sean, Dec 2026: "it won't let me change these… need to be able
-- to change the appointment goals"). An appointment project's goals are its lead projects' added up only for a kind
-- (leads, appointments) one of them has a goal for (20270314); the other kind stays the appointment project's own. The
-- form locked both: it now locks only the kinds its lead projects set, from these.
--
--   get_lookups() projects  + lead_goals, appt_goals: whether the project has that goal (total or a month)
--
-- Safe to run more than once.

do $$
declare
  def text;
begin
  select pg_get_functiondef('public.get_lookups'::regproc) into def;
  if position('''lead_goals''' in def) > 0 then
    return;
  end if;
  if position('''appt_project_id'', p.appt_project_id' in def) = 0 then
    raise warning 'goal kinds: get_lookups() does not list projects as expected (run 20270314 first); the project form locks both goals as before';
    return;
  end if;
  execute replace(def, '''appt_project_id'', p.appt_project_id',
    '''appt_project_id'', p.appt_project_id, '
    || '''lead_goals'', (coalesce(p.lead_goal, 0) > 0 or coalesce(p.lead_goal_month, 0) > 0), '
    || '''appt_goals'', (coalesce(p.appt_goal, 0) > 0 or coalesce(p.appt_goal_month, 0) > 0)');
end $$;

notify pgrst, 'reload schema';
