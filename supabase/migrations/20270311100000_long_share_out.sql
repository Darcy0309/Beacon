-- Time enough to share out a big project's names (Sean, Nov 2026: putting two reps on a project of 9,540 names failed
-- with "canceling statement due to statement timeout"; a smaller one was fine). Everything the app asks of the
-- database as someone signed in stops after 8 seconds (the `authenticated` role's statement_timeout), and sharing
-- out rewrites every name a rep gains or loses: thousands of rows on a big list. These, the ones that share names
-- out, get two minutes of their own: the API (PostgREST) applies a function's statement_timeout to its call.
--
--   set_project_reps / set_project_rep / set_project_manager   reps on or off a project, then shared out
--   distribute_project_names                                   Share names evenly
--   move_names / change_results / renew_project                names moved, results changed, a project renewed
--
-- Each only if it is there (set_project_reps: 20270310). Safe to run more than once.

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.set_project_reps(bigint, bigint[], bigint[])',
    'public.set_project_rep(bigint, bigint, boolean)',
    'public.set_project_manager(bigint, bigint)',
    'public.distribute_project_names(bigint)',
    'public.move_names(bigint[], bigint, bigint)',
    'public.change_results(bigint[], bigint)',
    'public.renew_project(bigint, text, integer, integer, date, date, bigint[], text, bigint[], boolean)'
  ] loop
    if to_regprocedure(f) is not null then
      execute format('alter function %s set statement_timeout = %L', f, '120s');
    end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
