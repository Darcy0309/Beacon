-- The Pay Periods list wins for the days it covers (Sean, Dec 2026: "I have the current pay period set for 11/30 -
-- 12/11 … When a manager got to their Pay & Hours, it's showing Dec 7 - Dec 13 as the pay period"). The schedule only
-- counted with Settings' Pay period on "Custom schedule"; on Weekly, the week was shown though a period was set for
-- the day. Now a day in a scheduled period is in that period, whatever the setting; days the list doesn't cover
-- follow the setting, as before. The app does the same (lib/pay.js payPeriod()).
--
-- Changed where it says so, in pay_period_of() as it is now. Safe to run more than once.

do $$
declare
  def text;
  anchor text := E'  if v_kind = ''custom'' then\n';
begin
  for def in select pg_get_functiondef(p.oid) from pg_proc p where p.proname = 'pay_period_of' and p.pronamespace = 'public'::regnamespace loop
    if position('The schedule wins (Dec 2026)' in def) > 0 then
      continue;
    end if;
    if position(anchor in def) = 0 then
      raise warning 'pay schedule: pay_period_of is not as expected; left as it is';
      continue;
    end if;
    execute replace(def, anchor,
         E'  -- The schedule wins (Dec 2026): a day in a scheduled period is in it, whatever the setting.\n'
      || E'  if v_kind <> ''custom'' and exists (select 1 from public.pay_periods p where p.starts_on <= v_day and v_day <= p.ends_on) then\n'
      || E'    v_kind := ''custom'';\n'
      || E'  end if;\n'
      || anchor);
    raise notice 'pay schedule: a scheduled period counts whatever the setting';
  end loop;
end $$;

notify pgrst, 'reload schema';
