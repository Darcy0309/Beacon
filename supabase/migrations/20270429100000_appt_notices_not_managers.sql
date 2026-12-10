-- "Appointment set" notices not to every manager on the project (Sean, Dec 2026: "She's getting notifications popping
-- up every time David sets an appt on projects she's assigned to … Same for the project update emails like the ones
-- for BTC that came up when I reloaded the project today. I think only the admin/sales rep for the given project
-- should get stuff like this so it doesn't inundate a managers notification box").
--
-- tg_notify_appointments() told the administrators, the client, the account managers assigned to the project and
-- the leads' reps. Now the administrators (each set to their own clients' sees only theirs, as before), the client
-- and the client's watchers (Sales Rep): no longer the project's managers or the leads' reps. A manager still hears
-- of an appointment handed to them to follow up, as before.
--
-- Changed where it says so, in tg_notify_appointments() as it is now. Safe to run more than once.

do $$
declare
  def text;
  a_mgr  text := E'      union\n      select pa.ae_user_id from public.project_assignments pa\n       where pa.project_id = any(r.project_ids) and pa.ae_user_id is not null\n';
  a_reps text := E'      union\n      select unnest(r.reps)\n';
begin
  select pg_get_functiondef('public.tg_notify_appointments'::regproc) into def;
  if position('Not the project''s managers (Dec 2026)' in def) > 0 then
    return;
  end if;
  if position(a_mgr in def) = 0 or position(a_reps in def) = 0 then
    raise warning 'appointment notices: tg_notify_appointments() is not as expected; left as it is';
    return;
  end if;
  def := replace(def, a_mgr, '');
  def := replace(def, a_reps, '');
  def := replace(def, E'    v_to := array(\n',
    E'    -- Not the project''s managers (Dec 2026): the administrators, the client and (below) its watchers.\n    v_to := array(\n');
  execute def;
  raise notice 'appointment notices: no longer to the project''s managers and the leads'' reps';
end $$;

notify pgrst, 'reload schema';
