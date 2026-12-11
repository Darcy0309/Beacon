-- Appointment-Not Confirmed takes it off the list to confirm (Sean, Dec 2026: "they stayed on my list of
-- appointments to confirm? Can we set this to remove them from the list like they do when they're marked
-- confirmed, rescheduled, or invalid?").
--
-- An appointment marked Not Confirmed (status Not Confirmed, 20270426100000) has been called about; it is no
-- longer one to confirm:
--   work_projects()               My Projects' "N to confirm" leaves it out
--   send_appointment_reminders()  the morning's "to confirm tomorrow" leaves it out
--   appointment_confirm_reminder  no 9:00 AM reminder the day before (and one waiting goes), fired by its status too
-- (My Projects' list and the dashboard's count leave it out in the app.)
--
-- Safe to run again.

create or replace function public.is_not_confirmed_status(p_status bigint)
returns boolean
language sql stable set search_path = public as $$
  select exists (select 1 from public.appointment_statuses where id = p_status and name = 'Not Confirmed')
$$;

grant execute on function public.is_not_confirmed_status(bigint) to authenticated, service_role;

do $$
declare
  def text;
  a text;
begin
  -- My Projects' count.
  select pg_get_functiondef('public.work_projects(bigint)'::regprocedure) into def;
  a := 'a.confirmed_at is null and a.invalid_at is null';
  if position('is_not_confirmed_status' in def) = 0 then
    if position(a in def) = 0 then
      raise warning 'not confirmed: work_projects() not as expected; its count to confirm still holds Not Confirmed';
    else
      execute replace(def, a, a || ' and not public.is_not_confirmed_status(a.status_id)');
    end if;
  end if;

  -- The morning reminder's "to confirm tomorrow".
  select pg_get_functiondef('public.send_appointment_reminders(date)'::regprocedure) into def;
  a := 'a.confirmed_at, l.company_name';
  if position('said_not' in def) = 0 then
    if position(a in def) = 0 or position('confirmed_at is null)' in def) = 0 then
      raise warning 'not confirmed: send_appointment_reminders() not as expected; Not Confirmed still reads as to confirm';
    else
      def := replace(def, a, 'a.confirmed_at, coalesce(s.name, '''') = ''Not Confirmed'' as said_not, l.company_name');
      execute replace(def, 'confirmed_at is null)', 'confirmed_at is null and not said_not)');
    end if;
  end if;

  -- The reminder the day before.
  select pg_get_functiondef('public.appointment_confirm_reminder'::regproc) into def;
  a := 'or new.confirmed_at is not null or new.invalid_at is not null';
  if position('is_not_confirmed_status' in def) = 0 then
    if position(a in def) = 0 then
      raise warning 'not confirmed: appointment_confirm_reminder() not as expected; Not Confirmed keeps its reminder';
    else
      execute replace(def, a, a || ' or public.is_not_confirmed_status(new.status_id)');
    end if;
  end if;
end $$;

drop trigger if exists appointment_confirm_reminder on public.appointments;
create trigger appointment_confirm_reminder
  after insert or update of appt_date, appt_time, user_id, lead_id, confirmed_at, invalid_at, deleted_at, status_id
  on public.appointments for each row execute function public.appointment_confirm_reminder();

-- Those already marked Not Confirmed: no reminder left waiting.
delete from public.reminders r
 using public.appointments a
 where r.appointment_id = a.id and r.sent_at is null and public.is_not_confirmed_status(a.status_id);
