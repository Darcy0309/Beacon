-- Appointment update notices name the client after the business (Sean, Dec 2026: "can you have the subject line list
-- the name of the client after the name of the business so we know who it's for? This one would be Elite Group -
-- Dark Insurance").
--
--   mark_appointments_not_updated()   "Not updated by the due date · Elite Group, Inc. - Dark Insurance Agency"
--   update_appointment_status()       "Appointment update: Sold Account · Elite Group, Inc. - Dark Insurance Agency"
--
-- Safe to run again.

do $$
declare
  def text;
  fn  regprocedure;
  a   text := 'coalesce(r.company_name, ''an appointment''), 160)';
  b   text := 'coalesce(l.company_name, ''an appointment''), 160)';
begin
  select pg_get_functiondef('public.mark_appointments_not_updated()'::regprocedure) into def;
  if position('from public.companies c where c.id = r.company_id' in def) = 0 then
    if position(a in def) = 0 then
      raise warning 'update subject: mark_appointments_not_updated() not as expected; its subject stays as it was';
    else
      execute replace(def, a, 'coalesce(r.company_name, ''an appointment'')'
        || ' || coalesce('' - '' || (select c.name from public.companies c where c.id = r.company_id), ''''), 160)');
    end if;
  end if;

  -- With the date closed (20270502100000), or before it.
  fn := coalesce(to_regprocedure('public.update_appointment_status(bigint,text,text,numeric,jsonb,date)'),
                 to_regprocedure('public.update_appointment_status(bigint,text,text,numeric,jsonb)'));
  select pg_get_functiondef(fn) into def;
  if position('from public.companies c where c.id = v_company' in def) = 0 then
    if position(b in def) = 0 then
      raise warning 'update subject: update_appointment_status() not as expected; its subject stays as it was';
    else
      execute replace(def, b, 'coalesce(l.company_name, ''an appointment'')'
        || ' || coalesce('' - '' || (select c.name from public.companies c where c.id = v_company), ''''), 160)');
    end if;
  end if;
end $$;
