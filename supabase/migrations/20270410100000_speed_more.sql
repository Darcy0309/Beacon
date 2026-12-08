-- More speed (Dec 2026, after live's Disk IO and slow pages, checked against Supabase's performance guidance):
--
--   appointments_lead_idx         the same index as appointments_lead_id_idx (lead_id), made twice: dropped
--   call_records_user_date        (user_id, call_date): call_records_user_date_idx (user_id, call_date desc) serves
--                                 the same reads either way round; every call written kept both up: dropped
--   notifications_poll            (user_id, id): the bell asks every few seconds, on every open tab, for anything
--                                 newer than the last it saw (20270407 took it off Realtime); straight to them
--                                 rather than through everything someone was ever sent
--   policies                      the last ones calling is_admin() / is_staff() / app_user_id() / app_company_id()
--                                 bare, so once a row: as (select …), once a query, like every other table's
--
-- Safe to run more than once.

drop index if exists public.appointments_lead_idx;
drop index if exists public.call_records_user_date;

create index if not exists notifications_poll on public.notifications (user_id, id);

alter policy dashboard_layouts_read on public.dashboard_layouts
  using ((user_id is null) or (user_id = (select public.app_user_id())) or (select public.is_admin()));
alter policy dashboard_layouts_write on public.dashboard_layouts
  using (((user_id is not null) and (user_id = (select public.app_user_id()))) or ((user_id is null) and (select public.is_admin())))
  with check (((user_id is not null) and (user_id = (select public.app_user_id()))) or ((user_id is null) and (select public.is_admin())));

alter policy email_templates_read on public.email_templates
  using ((select public.is_admin()) or ((select public.is_staff()) and active));
alter policy email_templates_write on public.email_templates
  using ((select public.is_admin())) with check ((select public.is_admin()));

alter policy list_request_links_staff on public.list_request_links
  using ((select public.is_admin())) with check ((select public.is_admin()));

alter policy list_requests_delete on public.list_requests
  using ((select public.is_admin()));
alter policy list_requests_insert on public.list_requests
  with check ((select public.is_admin()) or ((source = 'client') and (company_id = (select public.app_company_id()))));
alter policy list_requests_read on public.list_requests
  using ((select public.is_admin()) or ((company_id is not null) and (company_id = (select public.app_company_id()))));
alter policy list_requests_update on public.list_requests
  using ((select public.is_admin()) or ((company_id = (select public.app_company_id())) and (status = 'new')))
  with check ((select public.is_admin()) or ((company_id = (select public.app_company_id())) and (status = 'new')));

alter policy list_sic_write on public.list_sic
  using ((select public.is_admin())) with check ((select public.is_admin()));
