-- A sold account's carrier, when the client knows it (Sean, Dec 2026: "it won't let me save it without a carrier…
-- Not all of our clients will put in the carrier they placed it with and there could be situations where the carrier
-- isn't listed on our master list… change this section so carrier isn't required"). update_appointment_status()
-- keeps each sold line's premium and, if given, its carrier (any name, up to 120 characters); none is no longer refused.
--
-- Changed where it says so, in the function as it is now (20261226's hand-over rewrote it the same way). A function
-- not as expected is said, not stopped. Safe to run more than once.

do $$
declare
  def text;
  old_text text := E'      if v_carrier is null then\n        raise exception ''Choose the carrier each line was placed with'' using errcode = ''22023'';\n      end if;\n';
begin
  for def in select pg_get_functiondef(p.oid) from pg_proc p where p.proname = 'update_appointment_status' and p.pronamespace = 'public'::regnamespace loop
    if position('Choose the carrier each line was placed with' in def) = 0 then
      continue;
    end if;
    if position(old_text in def) = 0 then
      raise warning 'carrier optional: update_appointment_status does not say what was expected; the carrier is still required';
      continue;
    end if;
    execute replace(def, old_text, '');
  end loop;
end $$;

notify pgrst, 'reload schema';
