-- Dec Sheet Pay to whoever the appointment or lead is assigned to (Sean, Dec 2026: "the dec sheet pay goes to whoever is
-- assigned to that appt or lead at the time the dec sheets were uploaded by someone other than themselves…like an
-- admin"), whoever marks it. In order:
--   the appointment's manager   who follows it up now (handed over), else who set it: the lead's Appt mgr
--   who holds the lead          its assigned manager
--   who developed it, else the last manager or agent who worked it: an imported name may be assigned to no one
--   none of them: a manager or agent marking it is paid themselves; for an administrator's marking nobody is (assign
--   the lead, untick it and tick it again)
-- Says who was paid ({ user_id, name }), for the message.
--
-- Safe to run more than once. After 20270317, which it replaces.

create or replace function public.set_dec_sheet(p_lead_id bigint, p_on boolean)
returns jsonb
language plpgsql security definer set search_path = public as $function$
declare
  v_me   bigint := public.app_user_id();
  v_role text   := public.app_role();
  l      public.leads;
  v_doc  bigint;
  v_amt  numeric(10,2);
  v_paid bigint;
  v_pay  jsonb := '[]'::jsonb;
begin
  if v_me is null or v_role not in ('admin', 'manager', 'agent') then
    raise exception 'Only staff mark a dec sheet' using errcode = '42501';
  end if;
  select * into l from public.leads where id = p_lead_id and deleted_at is null for update;
  if not found then
    raise exception 'That lead no longer exists' using errcode = 'P0002';
  end if;

  if p_on then
    if l.dec_sheet_at is not null then
      raise exception 'The dec sheet on this lead is already marked' using errcode = '22023';
    end if;
    select d.id into v_doc from public.documents d where d.lead_id = l.id and d.deleted_at is null order by d.created_at desc, d.id desc limit 1;
    if v_doc is null then
      raise exception 'Attach the policy information to the lead first (Files)' using errcode = '22023';
    end if;
    select coalesce(
             (select u.id from public.appointments a join public.users u on u.id = coalesce(a.follow_up_user_id, a.user_id)
               where a.lead_id = l.id and a.deleted_at is null and a.invalid_at is null
                 and u.role in ('admin', 'manager', 'agent') and u.deleted_at is null
               order by a.appt_create_date desc nulls last, a.id desc limit 1),
             (select u.id from public.users u where u.id = l.assigned_user_id and u.role in ('admin', 'manager', 'agent') and u.deleted_at is null),
             (select u.id from public.users u where u.id = l.dbdv_user_id and u.role in ('admin', 'manager', 'agent') and u.deleted_at is null),
             (select u.id from public.call_records cr join public.users u on u.id = cr.user_id
               where cr.lead_id = l.id and u.role in ('manager', 'agent') and u.deleted_at is null
               order by cr.call_date desc, cr.id desc limit 1),
             case when v_role <> 'admin' then v_me end)
      into v_paid;
    update public.leads set dec_sheet_at = now(), dec_sheet_by = v_me, dec_sheet_document_id = v_doc where id = l.id;
    -- Once a lead: a dec sheet paid and not taken back.
    if v_paid is not null
       and not exists (select 1 from public.pay_events pe where pe.lead_id = l.id and pe.kind = 'dec_sheet' and not pe.is_chargeback
                        and not exists (select 1 from public.pay_events x where x.reverses_id = pe.id)) then
      select coalesce(dec_sheet_rate, 0) into v_amt from public.projects where id = l.project_id;
      insert into public.pay_events (user_id, project_id, lead_id, kind, amount, note, created_by)
      values (v_paid, l.project_id, l.id, 'dec_sheet', coalesce(v_amt, 0), 'Dec sheet received', v_me);
      v_pay := jsonb_build_array(jsonb_build_object('user_id', v_paid, 'kind', 'dec_sheet', 'amount', coalesce(v_amt, 0),
        'name', (select nullif(btrim(concat_ws(' ', u.first_name, u.last_name)), '') from public.users u where u.id = v_paid)));
    end if;
    if v_paid is not null then
      perform public.bonus_notify(v_paid);
    end if;
  else
    if l.dec_sheet_at is null then
      return jsonb_build_object('on', false, 'pay', v_pay);
    end if;
    if l.dec_sheet_by is distinct from v_me and v_role <> 'admin' then
      raise exception 'Only whoever marked the dec sheet, or an administrator, can take it off' using errcode = '42501';
    end if;
    update public.leads set dec_sheet_at = null, dec_sheet_by = null, dec_sheet_document_id = null where id = l.id;
    v_pay := public.charge_back(l.id, null, array['dec_sheet'], null, 'Dec sheet unmarked');
  end if;
  return jsonb_build_object('on', p_on, 'pay', v_pay, 'me', v_me, 'nobody', p_on and v_paid is null);
end $function$;

revoke execute on function public.set_dec_sheet(bigint, boolean) from public, anon;
grant execute on function public.set_dec_sheet(bigint, boolean) to authenticated;

notify pgrst, 'reload schema';
