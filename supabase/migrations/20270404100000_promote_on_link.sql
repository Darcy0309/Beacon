-- Leads loaded onto a DB dev project before it was linked to an appointment project go to it once it is (Sean, Dec
-- 2026, a client of Mike's since 2018: an old list imported onto its 2022-2026 DB dev project, "I told it to promote
-- leads to the new appointment project… It's saying that there's 1,173 hot leads… But they're not coming up on a
-- pipeline anywhere… the appointment project… shows there's 0 leads").
--
-- An import moves a name the old system had made a lead or an appointment onto the DB dev project's appointment
-- project, as a promotion; with none linked yet it stays on the DB dev project, its result the lead (an old, closed
-- project kept for the Match Tool). Linking one afterwards left them there. Now:
--
--   promote_waiting_leads(project)  a DB dev project's names whose result made them a lead or an appointment, still
--                                   on it, moved to its appointment project as the import would have: Lead-No
--                                   Contact there (or the appointment result, or what the old system's appointment
--                                   column says), developed when they were (their lead date), their appointments
--                                   with them; then shared out among that project's appointment managers
--   projects: appt_project_id set or changed  runs it
--   and once now, for every linked DB dev project with names waiting (a call never leaves one behind: it promotes,
--   or is refused while there is no appointment project)
--
-- Safe to run more than once.

create or replace function public.promote_waiting_leads(p_project bigint)
returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_appt  bigint;
  v_ids   bigint[];
begin
  select p.appt_project_id into v_appt
    from public.projects p
   where p.id = p_project and p.deleted_at is null and public.project_type_code(p.id) = 'DBDV';
  if v_appt is null or v_appt = p_project then
    return 0;
  end if;

  with moved as (
    update public.leads l
       set stage             = 'appt',
           project_id        = v_appt,
           source_project_id = coalesce(l.source_project_id, l.project_id),
           dbdv_user_id      = coalesce(l.dbdv_user_id, l.assigned_user_id),
           assigned_user_id  = null,
           result_id         = coalesce(public.call_result_from_text('APPT', l.call_result_appt),
                                        case r.effect when 'appointment' then public.call_result_from_text('APPT', r.name) end,
                                        public.call_result_from_text('APPT', 'Lead-No Contact')),
           call_weight       = 0,
           promoted_at       = coalesce(l.promoted_at, l.lead_date, l.created_at)
      from public.call_results r
     where r.id = l.result_id and r.effect in ('promote', 'appointment')
       and l.project_id = p_project and l.stage = 'dbdev' and l.deleted_at is null
    returning l.id
  )
  select coalesce(array_agg(id), '{}') into v_ids from moved;

  if cardinality(v_ids) = 0 then
    return 0;
  end if;

  -- Their result's name and whether it is still to work, as the appointment project has it.
  update public.leads l
     set call_result_appt = r.name,
         resolved_at      = case when r.viable then null else coalesce(l.resolved_at, now()) end
    from public.call_results r
   where r.id = l.result_id and l.id = any(v_ids);

  -- Their appointments with them.
  update public.appointments a
     set project_id = v_appt
   where a.lead_id = any(v_ids) and a.project_id = p_project;

  -- Shared out among the appointment project's managers, as an import's are.
  perform public.distribute_names(v_appt);
  return cardinality(v_ids);
end $$;

revoke all on function public.promote_waiting_leads(bigint) from public, anon, authenticated;
grant execute on function public.promote_waiting_leads(bigint) to service_role;

create or replace function public.tg_projects_promote_on_link()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.promote_waiting_leads(new.id);
  return null;
end $$;

drop trigger if exists projects_promote_on_link on public.projects;
create trigger projects_promote_on_link
  after update of appt_project_id on public.projects
  for each row
  when (new.appt_project_id is not null and new.appt_project_id is distinct from old.appt_project_id)
  execute function public.tg_projects_promote_on_link();

-- Those waiting now.
do $$
declare
  p record;
  n integer;
begin
  for p in
    select d.id, d.name from public.projects d
     where d.appt_project_id is not null and d.deleted_at is null and public.project_type_code(d.id) = 'DBDV'
       and exists (select 1 from public.leads l join public.call_results r on r.id = l.result_id
                    where l.project_id = d.id and l.stage = 'dbdev' and l.deleted_at is null and r.effect in ('promote', 'appointment'))
  loop
    n := public.promote_waiting_leads(p.id);
    raise notice 'promote on link: % lead(s) from % moved to its appointment project', n, p.name;
  end loop;
end $$;

notify pgrst, 'reload schema';
