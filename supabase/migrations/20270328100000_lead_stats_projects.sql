-- Project Goals in one read (Dec 2026: the page sat on "Taking a moment longer than usual — reconnecting…" and
-- didn't show). It counted each client's projects with lead_stats(), one read a client, all at once: twenty and
-- more reads over the names together, enough on a busy database to run past the time limit. lead_stats_projects()
-- counts every project asked for in one read, each as lead_stats() does (the names on it, and those it sent on to
-- another), its names found by the project and by where they came from, each with its own index.
--
-- Safe to run more than once.

create or replace function public.lead_stats_projects(p_project_ids bigint[])
returns table(project_id bigint, names bigint, names_left bigint, leads_active bigint, leads_resolved bigint, developed bigint,
              appointments bigint, invalid_appointments bigint)
language sql stable set search_path = public as $$
  with ps as (
    select p.id from public.projects p where p.id = any (p_project_ids)
  ), scoped as (
    -- A project's names: those on it, and those it sent on to another.
    select ps.id as pid, true as here, c.stage, c.viable, c.developed, c.effect, c.appt_invalid
      from ps join public.lead_classes c on c.project_id = ps.id
    union all
    select ps.id, false, c.stage, c.viable, c.developed, c.effect, c.appt_invalid
      from ps join public.lead_classes c on c.source_project_id = ps.id and c.project_id <> ps.id
  ), per as (
    select pid,
           count(*) as names,
           count(*) filter (where here and stage = 'dbdev' and viable) as names_left,
           count(*) filter (where stage = 'appt' and viable) as leads_active,
           count(*) filter (where stage = 'appt' and not viable) as leads_resolved,
           count(*) filter (where developed) as developed,
           count(*) filter (where effect in ('appointment', 'confirm')) as appointments,
           count(*) filter (where appt_invalid) as invalid_appointments
      from scoped group by pid
  )
  select ps.id, coalesce(per.names, 0), coalesce(per.names_left, 0), coalesce(per.leads_active, 0), coalesce(per.leads_resolved, 0),
         coalesce(per.developed, 0), coalesce(per.appointments, 0), coalesce(per.invalid_appointments, 0)
    from ps left join per on per.pid = ps.id;
$$;
revoke execute on function public.lead_stats_projects(bigint[]) from public, anon;
grant execute on function public.lead_stats_projects(bigint[]) to authenticated;

notify pgrst, 'reload schema';
