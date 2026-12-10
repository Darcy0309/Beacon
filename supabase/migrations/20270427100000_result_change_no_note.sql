-- Result Change leaves the internal notes alone (Sean, Dec 2026: "12/3/26 seanf: Call result changed from Removed to
-- Viable-Staged … It's also showing in the internal notes on the lead record pages. Can we change it so these call
-- result changes I might do don't populate the internal notes?"). change_results() no longer adds that line to each
-- name's notes; the Activity log still keeps who changed how many, to what.
--
-- Changed where it says so, in change_results() as it is now. Safe to run more than once.

do $$
declare
  def text;
  anchor text := E'    perform public.add_name_note(l.id, v_stamp || '' Call result changed from '' || l.was || '' to '' || v_result.name || ''.'');\n';
begin
  for def in select pg_get_functiondef(p.oid) from pg_proc p where p.proname = 'change_results' and p.pronamespace = 'public'::regnamespace loop
    if position(anchor in def) = 0 then
      if position('Call result changed from' in def) > 0 then
        raise warning 'result change: change_results is not as expected; left as it is';
      end if;
      continue;
    end if;
    execute replace(def, anchor, E'    -- No note on the name (Dec 2026): the internal notes are the callers'', not a log of result changes.\n');
    raise notice 'result change: no more notes on the names changed';
  end loop;
end $$;

notify pgrst, 'reload schema';
