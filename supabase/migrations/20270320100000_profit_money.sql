-- Contracts & Profit, every client's funding (Sean, Dec 2026, asked whether he and Mike should see each other's: "Let's
-- have the option for sales rep and all on the funding report"). A Sales Rep's own clients' alone is still what the
-- project's page, Payments Due and the reminders give (sees_project_funding(), Nov 2026); this report reads all of it.
--
--   profit_money()   { funding: [...], payments: [...] }: every project's plan and payments, for the report's figures.
--                    Administrators only. One value, not rows, which the API stops at 1,000.
--
-- Safe to run more than once.

create or replace function public.profit_money()
returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.is_admin() and public.mfa_satisfied()) then
    raise exception 'Reports are for administrators' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'funding', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from (
      select f.project_id, f.plan, f.leads, f.appts, f.appts_included, f.setup_fee, f.list_fee, f.payments, f.first_leads
        from public.project_funding f join public.projects p on p.id = f.project_id and p.deleted_at is null) t),
    'payments', (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from (
      select pp.id, pp.project_id, pp.kind, pp.amount, pp.fees, pp.due_date, pp.paid_at, pp.removed_at
        from public.project_payments pp join public.projects p on p.id = pp.project_id and p.deleted_at is null) t));
end $$;
revoke execute on function public.profit_money() from public, anon;
grant execute on function public.profit_money() to authenticated;

notify pgrst, 'reload schema';
