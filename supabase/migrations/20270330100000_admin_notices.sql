-- An administrator's notifications: all of them, or only their own clients' (Sean, Dec 2026: "Im logged in as Mike and
-- just noticed he had 37 notifications from all the imports, appointments that were set, confirmations, etc for all of
-- my clients… add a checkmark at the user level for Admins for all or sales rep notifications… default to sales rep
-- only… if/when we hire an actual Admin running everything, I can turn it on for all for that person").
--
--   users.admin_notices   'rep' (default): of what goes to all the administrators, only what is about a client
--                         they are the Sales Rep of or watch, a project they are the account executive on, or a
--                         lead or appointment of their own; 'all': everything, as before
--
-- notify_users() does it, for what it sends to all the administrators at once (appointments set, confirmations,
-- imports, leads waiting, feedback…). What is sent to someone in particular (a message, a lead sent to them, a
-- reminder) and announcements still always go. A notice tied to no client (an invitation accepted, a password
-- changed) goes to every administrator, as before. The client is found from where the notice links to (a lead, an
-- appointment, a project), or given (p_company) where the link doesn't say (an import, feedback, several
-- appointments set at once).
--
-- Safe to run more than once.

alter table public.users add column if not exists admin_notices text not null default 'rep';
do $$ begin
  alter table public.users add constraint users_admin_notices check (admin_notices in ('all', 'rep'));
exception when duplicate_object then null; end $$;
-- The users table grants its columns one by one.
grant select, insert, update (admin_notices) on public.users to authenticated;

-- Whether a notice is about one of p_user's clients, leads or appointments. True when nothing ties it to a client.
create or replace function public.notice_is_theirs(p_user bigint, p_company bigint, p_link text)
returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  v_company bigint := p_company;
  v_project bigint;
  v_lead    bigint;
  v_appt    bigint;
  v_batch   bigint;
  v_mine    boolean := false;
begin
  if p_link is not null then
    v_appt    := substring(p_link from '[?&]a=([0-9]+)')::bigint;
    v_lead    := substring(p_link from '^/leads/([0-9]+)')::bigint;
    v_batch   := substring(p_link from '^/imports/([0-9]+)')::bigint;
    v_project := coalesce(substring(p_link from '^/(?:projects|work)/([0-9]+)')::bigint,
                          substring(p_link from '[?&]project=([0-9]+)')::bigint);
  end if;

  if v_appt is not null then
    select coalesce(v_lead, a.lead_id), coalesce(v_project, a.project_id), a.user_id = p_user
      into v_lead, v_project, v_mine
      from public.appointments a where a.id = v_appt;
    if coalesce(v_mine, false) then return true; end if;
  end if;
  if v_lead is not null then
    select coalesce(v_project, l.project_id), l.assigned_user_id = p_user
      into v_project, v_mine
      from public.leads l where l.id = v_lead;
    if coalesce(v_mine, false) then return true; end if;
  end if;
  if v_batch is not null and v_project is null then
    select b.project_id into v_project from public.import_batches b where b.id = v_batch;
  end if;
  if v_project is not null then
    if exists (select 1 from public.project_assignments pa where pa.project_id = v_project and pa.ae_user_id = p_user) then
      return true;
    end if;
    if v_company is null then
      select p.company_id into v_company from public.projects p where p.id = v_project;
    end if;
  end if;

  if v_company is null then return true; end if;
  return exists (select 1 from public.companies c where c.id = v_company and c.sales_rep_id = p_user)
      or exists (select 1 from public.client_watchers w where w.company_id = v_company and w.user_id = p_user);
end $$;

revoke all on function public.notice_is_theirs(bigint, bigint, text) from public, anon, authenticated;

-- notify_users(): + p_company, and an administrator set to their own clients' gets only theirs of what goes to all.
drop function if exists public.notify_users(bigint[], text, text, text, text, text, uuid, bigint);
create or replace function public.notify_users(
  p_recipients bigint[], p_kind text, p_title text, p_body text, p_link text,
  p_rule text default null, p_batch uuid default null, p_sender bigint default null, p_company bigint default null)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_rule_id bigint;
  v_enabled boolean;
  v_actor   bigint := public.app_user_id();
  v_count   int;
  v_admins  bigint[];
  v_to_all  boolean := false;
begin
  if p_rule is not null then
    select id, enabled into v_rule_id, v_enabled
      from public.alert_rules where trigger = p_rule order by id limit 1;
    if v_rule_id is not null and not v_enabled then
      return 0;
    end if;
  end if;

  -- Sent to all the administrators (not to one of them in particular): each set to their own clients' sees only theirs.
  if p_kind not in ('message', 'reminder', 'bulletin') then
    v_admins := array(select id from public.users where role = 'admin' and status = 'active' and deleted_at is null);
    v_to_all := cardinality(v_admins) > 1 and v_admins <@ coalesce(p_recipients, '{}');
  end if;

  insert into public.notifications (user_id, sender_id, batch_id, kind, title, body, link)
  select u.id, coalesce(p_sender, v_actor), p_batch, p_kind, left(p_title, 160), left(p_body, 1000), p_link
    from public.users u
   where u.id = any(p_recipients)
     and u.status = 'active'
     and u.id is distinct from v_actor
     and (not v_to_all or u.role <> 'admin' or u.admin_notices = 'all'
          or public.notice_is_theirs(u.id, p_company, p_link));
  get diagnostics v_count = row_count;

  if v_count > 0 and v_rule_id is not null then
    insert into public.alert_log (rule_id, subject, detail, status)
    values (v_rule_id, left(p_title, 200),
            format('In-app to %s %s', v_count, case when v_count = 1 then 'person' else 'people' end),
            'sent');
  end if;
  return v_count;
end $$;

revoke all on function public.notify_users(bigint[], text, text, text, text, text, uuid, bigint, bigint) from public, anon, authenticated;
grant execute on function public.notify_users(bigint[], text, text, text, text, text, uuid, bigint, bigint) to service_role;

-- Imports finished: whose client the import was for.
create or replace function public.tg_notify_import()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.notify_users(
    array(select id from public.users where role = 'admin'), 'import',
    case when new.status = 'failed' then 'Import failed: ' else 'Import finished: ' end || new.file_name,
    format('%s of %s rows imported · %s skipped', new.imported_count, new.row_count, new.error_count)
      || coalesce(' · by ' || public.actor_name(), ''),
    '/imports',
    'import_done', null, null,
    (select p.company_id from public.projects p where p.id = new.project_id));
  return null;
end $$;

-- Feedback, and appointments set (several at once link to the month): the client they're for.
do $$
declare
  def text;
begin
  select pg_get_functiondef('public.tg_notify_feedback'::regproc) into def;
  if position('''feedback_new'', null, null, v_company_id)' in def) = 0 then
    if position('''/feedback'', ''feedback_new'')' in def) = 0 then
      raise warning 'admin notices: tg_notify_feedback() not as expected; feedback still goes to every administrator';
    else
      execute replace(def, '''/feedback'', ''feedback_new'')', '''/feedback'', ''feedback_new'', null, null, v_company_id)');
    end if;
  end if;

  select pg_get_functiondef('public.tg_notify_appointments'::regproc) into def;
  if position('''appt_created'', null, null, r.company_id)' in def) = 0 then
    if position('v_link, ''appt_created'')' in def) = 0 then
      raise warning 'admin notices: tg_notify_appointments() not as expected; several set at once still go to every administrator';
    else
      execute replace(def, 'v_link, ''appt_created'')', 'v_link, ''appt_created'', null, null, r.company_id)');
    end if;
  end if;
end $$;

notify pgrst, 'reload schema';
