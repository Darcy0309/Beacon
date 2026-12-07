-- Installments split two ways, the client's Signature Select collected in the payments (Sean, Dec 2026: "Mike breaks up
-- installments on his projects several different ways to accommodate the monthly budget his clients have. Most of the
-- time, the list fee, setup, & signature select is paid on the 1st payment and then he will split the balance over a #
-- of installments. Adding even payment option will be good too").
--
--   project_funding.split       'first' (the fees and Signature Select in the first payment, the balance split evenly
--                               over the rest: as before) or 'even' (equal payments)
--   project_funding.select_fee  the Signature Select collected in the payments ($), 0 for none
--   project_payments.select_fee the part of it a payment collects: left out of what came in for the program (the
--                               subscription is counted from its charges)
--   save_project_funding        keeps them
--   profit_money                gives them to Contracts & Profit
--
-- Safe to run more than once.

alter table public.project_funding add column if not exists split text not null default 'first';
alter table public.project_funding add column if not exists select_fee numeric(12,2) not null default 0;
alter table public.project_payments add column if not exists select_fee numeric(12,2) not null default 0;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'project_funding_split_check') then
    alter table public.project_funding add constraint project_funding_split_check check (split in ('first', 'even'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'project_funding_select_fee_check') then
    alter table public.project_funding add constraint project_funding_select_fee_check check (select_fee >= 0);
  end if;
end $$;

create or replace function public.save_project_funding(p_project bigint, p_funding jsonb, p_payments jsonb)
 returns integer
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_me bigint := public.app_user_id();
  v_count integer := 0;
  r jsonb;
begin
  if not public.is_admin() then
    raise exception 'Only an administrator sets a program''s funding' using errcode = '42501';
  end if;
  -- An administrator who is a Sales Rep: their own clients' programs (and those with no Sales Rep).
  if not public.sees_project_funding(p_project) then
    raise exception 'Only that client''s Sales Rep sets its program''s funding' using errcode = '42501';
  end if;
  if not exists (select 1 from public.projects where id = p_project) then
    raise exception 'That project no longer exists' using errcode = 'P0002';
  end if;

  insert into public.project_funding as f (project_id, plan, leads, appts, appts_included, setup_fee, list_fee, select_fee, split, payments, first_leads, first_due, due_day, billing, updated_at, updated_by)
  values (p_project, coalesce(p_funding->>'plan', 'monthly'), coalesce((p_funding->>'leads')::int, 0), coalesce((p_funding->>'appts')::int, 0),
          coalesce((p_funding->>'appts_included')::boolean, false), coalesce((p_funding->>'setup_fee')::numeric, 0), coalesce((p_funding->>'list_fee')::numeric, 0),
          greatest(0, coalesce((p_funding->>'select_fee')::numeric, 0)), case when p_funding->>'split' = 'even' then 'even' else 'first' end,
          coalesce((p_funding->>'payments')::int, 1), (p_funding->>'first_leads')::int, (p_funding->>'first_due')::date, (p_funding->>'due_day')::int,
          case when p_funding->>'billing' = 'semimonthly' then 'semimonthly' else 'monthly' end, now(), v_me)
  on conflict (project_id) do update set
    plan = excluded.plan, leads = excluded.leads, appts = excluded.appts, appts_included = excluded.appts_included,
    setup_fee = excluded.setup_fee, list_fee = excluded.list_fee, select_fee = excluded.select_fee, split = excluded.split,
    payments = excluded.payments, first_leads = excluded.first_leads,
    first_due = excluded.first_due, due_day = excluded.due_day, billing = excluded.billing, updated_at = now(), updated_by = v_me;

  for r in select * from jsonb_array_elements(coalesce(p_payments, '[]'::jsonb)) loop
    insert into public.project_payments as p (project_id, kind, seq, label, due_date, amount, leads, appts, fees, select_fee)
    values (p_project, 'installment', (r->>'seq')::int, left(coalesce(r->>'label', 'Payment'), 80), (r->>'due')::date,
            (r->>'amount')::numeric, coalesce((r->>'leads')::int, 0), coalesce((r->>'appts')::int, 0), coalesce((r->>'fees')::numeric, 0),
            greatest(0, coalesce((r->>'select')::numeric, 0)))
    on conflict (project_id, seq) where kind = 'installment' do update set
      label = excluded.label, due_date = excluded.due_date, amount = excluded.amount, leads = excluded.leads,
      appts = excluded.appts, fees = excluded.fees, select_fee = excluded.select_fee,
      rep_reminded_at = case when p.due_date is not distinct from excluded.due_date and p.amount = excluded.amount then p.rep_reminded_at end,
      client_reminded_at = case when p.due_date is not distinct from excluded.due_date and p.amount = excluded.amount then p.client_reminded_at end
    where p.paid_at is null and p.removed_at is null;
    v_count := v_count + 1;
  end loop;
  delete from public.project_payments
   where project_id = p_project and kind = 'installment' and paid_at is null and removed_at is null
     and seq not in (select (x->>'seq')::int from jsonb_array_elements(coalesce(p_payments, '[]'::jsonb)) x);
  return v_count;
end $function$;

-- Contracts & Profit: the payments' Signature Select, so what came in for the program leaves it out.
do $$
declare
  v_def text := pg_get_functiondef('public.profit_money()'::regprocedure);
begin
  if position('pp.select_fee' in v_def) = 0 then
    if position('pp.amount, pp.fees,' in v_def) = 0 or position('f.list_fee, f.payments' in v_def) = 0 then
      raise exception 'profit_money() is not as expected';
    end if;
    v_def := replace(v_def, 'pp.amount, pp.fees,', 'pp.amount, pp.fees, pp.select_fee,');
    v_def := replace(v_def, 'f.list_fee, f.payments', 'f.list_fee, f.select_fee, f.split, f.payments');
    execute v_def;
  end if;
end $$;

notify pgrst, 'reload schema';
