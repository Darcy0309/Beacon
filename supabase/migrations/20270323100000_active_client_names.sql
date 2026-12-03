-- The admin dashboard's Active Clients tile, a bar a client (Sean, Dec 2026: "Active clients 9540… What clients are they?
-- And why are they over here?… if I hover over one, it says the name of the client"). It drew a bar for every project,
-- in the order they were made, with nothing to say whose.
--
--   active_client_names(rep)   { active, clients: [{ id, name, names }] }: the active clients (a Sales Rep's; the campaign
--                              type chosen, as the dashboard's other figures are), each with the names on its projects,
--                              the most first. Administrators only.
--
-- Safe to run more than once.

create or replace function public.active_client_names(p_rep bigint default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_cos bigint[] := public.campaign_companies();
begin
  if not public.is_admin() then
    raise exception 'For administrators' using errcode = '42501';
  end if;
  return (
    with c as (
      select co.id, co.name,
             (select count(*) from public.leads l join public.projects p on p.id = l.project_id
               where p.company_id = co.id and p.deleted_at is null and l.deleted_at is null) as names
        from public.companies co
       where co.status = 'active' and co.deleted_at is null
         and (p_rep is null or co.sales_rep_id = p_rep) and (v_cos is null or co.id = any(v_cos))
    )
    select jsonb_build_object('active', count(*),
      'clients', coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'names', c.names) order by c.names desc, c.name), '[]'::jsonb))
      from c);
end $$;
revoke execute on function public.active_client_names(bigint) from public, anon;
grant execute on function public.active_client_names(bigint) to authenticated;

notify pgrst, 'reload schema';
