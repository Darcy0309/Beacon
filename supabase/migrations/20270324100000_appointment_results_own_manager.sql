-- An appointment's results are its own manager's (Sean, Dec 2026: "David thought he was going to be able to be sneaky
-- and confirm Jen's appts and thought he'd get the pay for it!"). The lead page offers Confirmed, Rescheduled and
-- Invalid only to the manager who follows the appointment up (who set it, or was handed it) and administrators; the
-- database let anyone on the project record them, with the confirmation pay theirs. Now it says no to anyone else too.
--
-- Changed where it says so, in record_call_result() as it is now. Safe to run more than once.

do $$
declare
  def text;
  anchor text := E'  if v_role <> ''admin''\n     and l.assigned_user_id is distinct from v_me';
begin
  for def in select pg_get_functiondef(p.oid) from pg_proc p where p.proname = 'record_call_result' and p.pronamespace = 'public'::regnamespace loop
    if position('An appointment''s results are its own manager''s' in def) > 0 then
      continue;
    end if;
    if position(anchor in def) = 0 then
      raise warning 'appointment results: record_call_result is not as expected; left as it is';
      continue;
    end if;
    execute replace(def, anchor, E'  -- An appointment''s results are its own manager''s: who follows it up, or an administrator (Dec 2026).\n'
      || E'  if r.applies_to = ''appointment'' and v_role <> ''admin''\n'
      || E'     and coalesce(v_appt.follow_up_user_id, v_appt.user_id) is distinct from v_me then\n'
      || E'    raise exception ''Only the manager who set this appointment, or was handed it, can confirm, move or mark it invalid'' using errcode = ''42501'';\n'
      || E'  end if;\n\n' || anchor);
  end loop;
end $$;

notify pgrst, 'reload schema';
