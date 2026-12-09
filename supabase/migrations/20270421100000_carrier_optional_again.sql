-- The carrier on a sold line, optional for sure (Sean, Dec 2026, again: "Still getting error about having to put in
-- carriers on the sale updates for appts. I need this restriction removed please"). 20270312 took the check out only
-- where the function read exactly as expected, and otherwise warned and left it; on live it is still there. This takes
-- out the same check by its shape, whatever its spacing or line endings, and says so if any is left.
--
-- Safe to run more than once.

do $$
declare
  f record;
  def text;
  fixed text;
begin
  for f in select p.oid, pg_get_functiondef(p.oid) as def from pg_proc p
           where p.proname = 'update_appointment_status' and p.pronamespace = 'public'::regnamespace loop
    def := f.def;
    continue when position('Choose the carrier each line was placed with' in def) = 0;
    fixed := regexp_replace(def,
      '[ \t]*if\s+v_carrier\s+is\s+null\s+then\s+raise\s+exception\s+''Choose the carrier each line was placed with''[^;]*;\s*end\s+if;[ \t]*\r?\n?',
      '', 'gi');
    if position('Choose the carrier each line was placed with' in fixed) > 0 then
      raise warning 'carrier optional: % still asks for a carrier, in a form not expected', f.oid::regprocedure;
      continue;
    end if;
    execute fixed;
    raise notice 'carrier optional: % no longer asks for a carrier', f.oid::regprocedure;
  end loop;
end $$;

notify pgrst, 'reload schema';
