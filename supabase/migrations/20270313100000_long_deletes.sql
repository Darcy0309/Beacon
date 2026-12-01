-- Time enough to delete a big project (Sean, Dec 2026: deleting a test project of ~9,700 names timed out, as sharing
-- out 9,540 had: 20270311). Everything the app asks of the database as someone signed in stops after 8 seconds (the
-- `authenticated` role's statement_timeout), and deleting a project, or a client, flags every name and appointment in
-- it; restoring one brings them all back. These get two minutes of their own: the API (PostgREST) applies a
-- function's statement_timeout to its call.
--
--   remove_record       a delete: a client, a project, a lead … with everything that goes with it
--   remove_sent_names   with a project, the names it sent on to its appointment project
--   restore_record      Settings → Deleted: Restore
--
-- Each only if it is there. Safe to run more than once.

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.remove_record(text, bigint)',
    'public.remove_sent_names(bigint)',
    'public.restore_record(text, bigint)'
  ] loop
    if to_regprocedure(f) is not null then
      execute format('alter function %s set statement_timeout = %L', f, '120s');
    end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
