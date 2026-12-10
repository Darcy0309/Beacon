-- An import or reload tells no client or agent (Sean, Dec 2026: "the only notifications they should get are for
-- new appointments, confirms, cancellations, resets…they don't need to get the reload or import summaries").
--
-- A list's appointments go in as rows of the import, and its names are then shared out: the client heard
-- "N appointments set for X" and each agent "N leads assigned to you". The import now marks its requests
-- (x-lighthouse-import), and while it does:
--   tg_notify_appointments    the administrators and the client's Sales Rep/watchers, not the client's users
--   tg_notify_leads_assigned  nobody (the share-out of an import's names)
-- Appointments set, confirmed, cancelled or reset in the app tell them as before.
--
-- Safe to run again.

create or replace function public.is_import_request()
returns boolean
language sql stable set search_path = public as $$
  select coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-lighthouse-import', '') = '1'
$$;

grant execute on function public.is_import_request() to authenticated, service_role;

do $$
declare
  def text;
begin
  select pg_get_functiondef('public.tg_notify_appointments'::regproc) into def;
  if position('public.is_import_request()' in def) = 0 then
    if position('where r.client_may_know and u.role = ''client''' in def) = 0 then
      raise warning 'import notices: tg_notify_appointments() not as expected; an import still tells the client';
    else
      execute replace(def, 'where r.client_may_know and u.role = ''client''',
        'where r.client_may_know and not public.is_import_request() and u.role = ''client''');
    end if;
  end if;

  select pg_get_functiondef('public.tg_notify_leads_assigned'::regproc) into def;
  if position('public.is_import_request()' in def) = 0 then
    if position('if current_setting(''lighthouse.quiet_assign'', true) = ''on'' then' in def) = 0 then
      raise warning 'import notices: tg_notify_leads_assigned() not as expected; an import''s share-out still tells the agents';
    else
      execute replace(def, 'if current_setting(''lighthouse.quiet_assign'', true) = ''on'' then',
        'if current_setting(''lighthouse.quiet_assign'', true) = ''on'' or public.is_import_request() then');
    end if;
  end if;
end $$;
