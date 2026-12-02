-- Dec Sheet Pay to the manager whose work it is (Sean, Dec 2026: "it put the $5 confirmation pay for David and gave me
-- the $10 dec sheet pay since I'm the one that uploaded the files… I think the process should be the appointment
-- manager's name is always there from their work and not changed based on who might make a change to the record").
-- An administrator marking a lead's dec sheet (attaching the policy files for them) pays it to the manager who set its
-- appointment, else who developed the lead; a manager or agent marking it, as before, is paid it themselves.
--
-- Safe to run more than once.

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
    -- Whose work it is: an administrator's marking pays the manager who set the appointment, else who developed it.
    v_paid := v_me;
    if v_role = 'admin' then
      select coalesce(
               (select a.user_id from public.appointments a join public.users u on u.id = a.user_id and u.role in ('manager', 'agent')
                 where a.lead_id = l.id and a.deleted_at is null
                 order by (a.invalid_at is null) desc, a.appt_create_date desc nulls last, a.id desc limit 1),
               (select u.id from public.users u where u.id = l.dbdv_user_id and u.role in ('manager', 'agent')),
               v_me)
        into v_paid;
    end if;
    update public.leads set dec_sheet_at = now(), dec_sheet_by = v_me, dec_sheet_document_id = v_doc where id = l.id;
    -- Once a lead: a dec sheet paid and not taken back.
    if not exists (select 1 from public.pay_events pe where pe.lead_id = l.id and pe.kind = 'dec_sheet' and not pe.is_chargeback
                    and not exists (select 1 from public.pay_events x where x.reverses_id = pe.id)) then
      select coalesce(dec_sheet_rate, 0) into v_amt from public.projects where id = l.project_id;
      insert into public.pay_events (user_id, project_id, lead_id, kind, amount, note, created_by)
      values (v_paid, l.project_id, l.id, 'dec_sheet', coalesce(v_amt, 0), 'Dec sheet received', v_me);
      v_pay := jsonb_build_array(jsonb_build_object('user_id', v_paid, 'kind', 'dec_sheet', 'amount', coalesce(v_amt, 0)));
    end if;
    perform public.bonus_notify(v_paid);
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
  return jsonb_build_object('on', p_on, 'pay', v_pay);
end $function$;

revoke execute on function public.set_dec_sheet(bigint, boolean) from public, anon;
grant execute on function public.set_dec_sheet(bigint, boolean) to authenticated;

notify pgrst, 'reload schema';
