-- Policy files added on our side, told to the client's people without waiting for QA (Sean, Dec 2026: "when a policy
-- file is attached to a record on our end, it sends a new appt email to the agent without waiting for QA with (POLICY
-- FILES) in the subject line. They can also get a notification to their user"). The email goes from the app
-- (announceLeadFiles); here, the notification: for a lead with an appointment standing, to the client's logins that
-- see its project (a login kept to some projects only hears of those), whether or not the appointment has passed QA.
-- The client's own files still go to the lead's manager and whoever follows up its appointment, as before.
--
-- Safe to run more than once.

create or replace function public.tg_documents_notify()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  l       public.leads;
  a       public.appointments;
  v_role  text;
  v_to    bigint[];
  v_company bigint;
begin
  if new.lead_id is null then
    return null;
  end if;
  select * into l from public.leads where id = new.lead_id;
  select * into a from public.appointments
   where lead_id = new.lead_id and invalid_at is null and deleted_at is null
   order by appt_create_date desc, id desc limit 1;
  select role into v_role from public.users where id = new.uploaded_by;

  if v_role = 'client' then
    v_to := array_remove(array[l.assigned_user_id, coalesce(a.follow_up_user_id, a.user_id)], null);
    perform public.notify_users(v_to, 'lead',
      left('Policy file added: ' || coalesce(l.company_name, 'a lead'), 160),
      left(new.name || ' · from ' || coalesce(public.actor_name(), 'the client'), 1000),
      '/leads/' || l.id || '?tab=files', null);
    select company_id into v_company from public.projects where id = l.project_id;
    perform public.notify_client_watchers(v_company, 'lead',
      left('Policy file added: ' || coalesce(l.company_name, 'a lead'), 160),
      left(new.name || ' · from ' || coalesce(public.actor_name(), 'the client'), 1000),
      '/leads/' || l.id || '?tab=files', v_to, new.uploaded_by);
  elsif a.id is not null then
    select array_agg(u.id) into v_to from public.users u join public.projects p on p.company_id = u.company_id
     where p.id = l.project_id and u.role = 'client' and u.status = 'active' and u.deleted_at is null
       and (u.project_scope is distinct from 'only'
            or exists (select 1 from public.client_user_projects cp where cp.user_id = u.id and cp.project_id = p.id));
    perform public.notify_users(coalesce(v_to, '{}'), 'appointment',
      left('Policy file added: ' || coalesce(l.company_name, 'an appointment'), 160),
      left(new.name || ' · for the appointment on ' || to_char(a.appt_date, 'Dy MM/DD/YYYY') || coalesce(' ' || a.appt_time, '')
           || '. Open the appointment, or its email, for the files.', 1000),
      '/calendar?view=day&d=' || a.appt_date || '&a=' || a.id, null);
  end if;
  return null;
end $$;
revoke execute on function public.tg_documents_notify() from public, anon, authenticated;
drop trigger if exists documents_notify on public.documents;
create trigger documents_notify after insert on public.documents
  for each row execute function public.tg_documents_notify();
