-- The old system's DB Dev results (Sean, Dec 2026: "X-Date-Lead = Lead, X-Date Hot Lead = Lead-Hot Lead"):
-- X-Date-Lead imports as a plain Lead, not a Lead-Hot Lead (20270227100000_old_result_names.sql had it so).
-- X-Date Hot Lead stays a Lead-Hot Lead. The old names are taken off any other DB Dev result first.
-- Safe to run more than once.

do $$
declare
  v_lead text[] := array['x-date-lead', 'x-date lead', 'xdate lead', 'xdate-lead'];
  v_target bigint;
begin
  select id into v_target from public.call_results
   where project_type = 'DBDV' and name = 'Lead'
   limit 1;
  if v_target is null then
    raise warning 'No DB Dev result named Lead: X-Date-Lead left as it is';
    return;
  end if;
  update public.call_results set aliases = array(select a from unnest(aliases) a where a <> all (v_lead))
   where project_type = 'DBDV' and id <> v_target and aliases && v_lead;
  update public.call_results set aliases = array(select distinct a from unnest(coalesce(aliases, '{}') || v_lead) a order by a)
   where id = v_target;
end $$;
