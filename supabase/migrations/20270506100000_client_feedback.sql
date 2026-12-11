-- Client Feedback that works (Sean, Dec 2026: "I don't see anything that is interactive to use"): a client leaves a
-- star rating, a topic and a comment from their Client Feedback page; administrators are told, and mark each one in
-- review, resolved or closed. Looking ahead (Sean: "we can use certain feedback/ratings to promote to our new
-- website"): the client says whether it may be shared, and administrators pick the ones for the website.
-- Safe to run twice.

-- The client it came from (a client's own feedback is about their account, not one lead), whether the client allows
-- it to be shared publicly, and an administrator's pick for the website (only among those allowed).
alter table public.feedback add column if not exists company_id bigint references public.companies(id) on delete set null;
alter table public.feedback add column if not exists share_ok boolean not null default false;
alter table public.feedback add column if not exists featured boolean not null default false;
create index if not exists feedback_company on public.feedback (company_id);
alter table public.feedback drop constraint if exists feedback_featured_shared;
alter table public.feedback add constraint feedback_featured_shared check (not featured or share_ok);

-- Feedback from before: its lead's client.
update public.feedback f set company_id = p.company_id
  from public.leads l join public.projects p on p.id = l.project_id
 where l.id = f.lead_id and f.company_id is null;

-- A client's feedback is theirs: their account, their company, Open, now; and the name they go by when none is given.
CREATE OR REPLACE FUNCTION public.tg_feedback_client_fields()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if current_user = 'authenticated' and not public.is_staff() then
    new.created_at   := now();
    new.fb_status_id := (select id from public.fb_statuses where name = 'Open');
    new.user_id      := public.app_user_id();
    new.company_id   := public.app_company_id();
    new.featured     := false;
    new.submitted_by := coalesce(nullif(btrim(new.submitted_by), ''),
                          (select nullif(btrim(concat_ws(' ', u.first_name, u.last_name)), '') from public.users u where u.id = new.user_id));
  end if;
  if new.company_id is null and new.lead_id is not null then
    new.company_id := (select p.company_id from public.leads l join public.projects p on p.id = l.project_id where l.id = new.lead_id);
  end if;
  return new;
end $function$;

-- Administrators are told whose it is: the client it came from.
CREATE OR REPLACE FUNCTION public.tg_notify_feedback()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_company text;
  v_company_id bigint := new.company_id;
  v_admins bigint[] := array(select id from public.users where role = 'admin');
  v_title text;
  v_body text;
begin
  if v_company_id is null then
    select p.company_id into v_company_id from public.leads l join public.projects p on p.id = l.project_id where l.id = new.lead_id;
  end if;
  select co.name into v_company from public.companies co where co.id = v_company_id;
  v_title := 'New client feedback' || coalesce(' from ' || v_company, '');
  v_body := concat_ws(' · ', case when new.rating is not null then repeat('★', new.rating) || repeat('☆', 5 - new.rating) end, left(new.content, 140));
  perform public.notify_users(v_admins, 'feedback', v_title, v_body, '/feedback', 'feedback_new', null, null, v_company_id);
  perform public.notify_client_watchers(v_company_id, 'feedback', v_title, v_body, '/feedback', v_admins);
  return null;
end $function$;

-- A client reads their own company's feedback (theirs and their colleagues'), as well as that on their leads.
drop policy if exists feedback_read on public.feedback;
create policy feedback_read on public.feedback for select to authenticated
  using ((select public.is_staff())
         or (company_id is not null and company_id = (select public.app_company_id()))
         or lead_id in (select l.id from public.leads l where l.project_id in (select public.client_project_ids())));

notify pgrst, 'reload schema';
