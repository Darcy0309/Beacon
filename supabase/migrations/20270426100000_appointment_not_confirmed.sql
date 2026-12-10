-- Appointment-Not Confirmed (Sean, Dec 2026: "situations where they can't confirm an appt directly with the prospect,
-- but it's not necessarily 'cancelled or invalid' yet … Can we add another option in this box for 'Appointment-Not
-- Confirmed' … notes on the lead page that will go out with the new email to the client (Appointment-Not Confirmed)
-- will be in the subject line. Confirmation pay will still be added for the appt manager … if the appt goes bust, the
-- client can update as invalid and it will just take the pay off for the manager like normal").
--
-- A new follow-up result for an appointment, after Appointment-Confirmed: the appointment's status becomes "Not
-- Confirmed", its manager is paid confirmation as for a confirmed one, and the client is emailed the lead sheet with
-- "(NOT CONFIRMED)" in its subject and the client notes written with it. It can still be confirmed after (not paid
-- twice); marked invalid, the confirmation pay is taken back as before; rescheduled, it is taken back until confirmed.
--
-- Changed where it says so, in record_call_result() as it is now. Safe to run more than once.

alter table public.call_results drop constraint if exists call_results_effect_check;
alter table public.call_results add constraint call_results_effect_check check (effect = any (array[
  'none', 'promote', 'appointment', 'confirm', 'not_confirmed', 'reschedule', 'appointment_invalid', 'lead_invalid',
  'correct_xdate', 'pending']));

insert into public.appointment_statuses (name)
select 'Not Confirmed' where not exists (select 1 from public.appointment_statuses where name = 'Not Confirmed');

-- One for each kind of project, as Appointment-Confirmed is, just after it.
insert into public.call_results (project_type, name, sort_order, viable, callable, sort_last, effect, pay_kind, applies_to, action, aliases, delivers)
select c.project_type, 'Appointment-Not Confirmed', c.sort_order + 2, c.viable, c.callable, c.sort_last, 'not_confirmed', 'confirmation', 'appointment',
       'Could not confirm with the prospect (message, text or email left): the client is emailed the lead sheet marked NOT CONFIRMED with these notes, to try to confirm before heading out. Confirmation pay for the Account Mgr as for a confirmed one; taken back if it is marked invalid',
       array['not confirmed', 'appointment not confirmed', 'unconfirmed'], false
  from public.call_results c
 where c.effect = 'confirm' and c.applies_to = 'appointment'
   and not exists (select 1 from public.call_results x where x.project_type = c.project_type and x.name = 'Appointment-Not Confirmed');

do $$
declare
  def text;
  a_check text := E'    if r.effect = ''confirm'' and v_appt.confirmed_at is not null then';
  a_none  text := E'case r.effect when ''confirm'' then ''confirm'' when';
  a_pay   text := E'    v_pay := v_pay || public.pay(v_me, coalesce(v_appt.set_project_id, p.id), ''confirmation'', l.id, v_appt.id, v_call);\n'
               || E'    -- The client hears now only if QA has already let them see it.\n'
               || E'    if coalesce(v_appt.qa_status, ''passed'') = ''passed'' then\n'
               || E'      perform public.notify_client_appointment(v_appt.id, true);\n'
               || E'    end if;\n';
  a_resch text := E'  elsif r.effect = ''reschedule'' then\n';
  a_back  text := E'    elsif v_was.confirmed_at is not null then\n'
               || E'      v_pay := v_pay || public.charge_back(l.id, v_appt.id, array[''confirmation'']';
  -- Confirmation pay once an appointment: not again for one paid as Not Confirmed.
  paid_once text := E'    if not exists (select 1 from public.pay_events pe\n'
               || E'                    where pe.appointment_id = v_appt.id and pe.kind = ''confirmation'' and pe.reverses_id is null and pe.amount > 0\n'
               || E'                      and not exists (select 1 from public.pay_events x where x.reverses_id = pe.id)) then\n'
               || E'      v_pay := v_pay || public.pay(v_me, coalesce(v_appt.set_project_id, p.id), ''confirmation'', l.id, v_appt.id, v_call);\n'
               || E'    end if;\n';
begin
  for def in select pg_get_functiondef(p.oid) from pg_proc p where p.proname = 'record_call_result' and p.pronamespace = 'public'::regnamespace loop
    if position('Appointment-Not Confirmed (Dec 2026)' in def) > 0 then
      continue;
    end if;
    if position(a_check in def) = 0 or position(a_none in def) = 0 or position(a_pay in def) = 0
       or position(a_resch in def) = 0 or position(a_back in def) = 0 then
      raise warning 'not confirmed: record_call_result is not as expected; left as it is';
      continue;
    end if;
    def := replace(def, a_check, E'    if r.effect in (''confirm'', ''not_confirmed'') and v_appt.confirmed_at is not null then');
    def := replace(def, a_none, E'case r.effect when ''confirm'' then ''confirm'' when ''not_confirmed'' then ''follow up'' when');
    def := replace(def, a_pay,
         paid_once
      || E'    -- The client hears now only if QA has already let them see it.\n'
      || E'    if coalesce(v_appt.qa_status, ''passed'') = ''passed'' then\n'
      || E'      perform public.notify_client_appointment(v_appt.id, true);\n'
      || E'    end if;\n');
    def := replace(def, a_resch,
         E'  elsif r.effect = ''not_confirmed'' then\n'
      || E'    -- Appointment-Not Confirmed (Dec 2026): not reached to confirm, though not cancelled either. Paid as\n'
      || E'    -- confirmed (taken back if marked invalid); the client is emailed the sheet marked NOT CONFIRMED.\n'
      || E'    update public.appointments set\n'
      || E'      status_id = coalesce((select id from public.appointment_statuses where name = ''Not Confirmed''), status_id),\n'
      || E'      status_update_date = now()\n'
      || E'    where id = v_appt.id;\n'
      || E'    update public.call_records set appointment_id = v_appt.id where id = v_call;\n'
      || paid_once
      || E'    if coalesce(v_appt.qa_status, ''passed'') = ''passed'' then\n'
      || E'      perform public.notify_users(\n'
      || E'        array(select u.id from public.users u\n'
      || E'               where u.role = ''client'' and u.company_id = (select pr.company_id from public.projects pr where pr.id = coalesce(v_appt.project_id, l.project_id))),\n'
      || E'        ''appointment'',\n'
      || E'        ''Appointment not confirmed: '' || coalesce(l.company_name, ''a lead''),\n'
      || E'        ''Could not confirm with the prospect: please call them to confirm before heading out'',\n'
      || E'        ''/calendar?view=day&d='' || v_appt.appt_date::text || ''&a='' || v_appt.id,\n'
      || E'        ''appt_confirmed'', null, v_appt.user_id);\n'
      || E'    end if;\n\n'
      || a_resch);
    -- Rescheduled: confirmation pay (Confirmed or Not Confirmed) back until it is confirmed again.
    def := replace(def, a_back, E'    else\n      v_pay := v_pay || public.charge_back(l.id, v_appt.id, array[''confirmation'']');
    execute def;
    raise notice 'not confirmed: record_call_result takes Appointment-Not Confirmed';
  end loop;
end $$;

notify pgrst, 'reload schema';
