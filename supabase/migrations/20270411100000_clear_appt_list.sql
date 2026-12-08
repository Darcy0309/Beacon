-- Clear an appointment project's list too (Sean, Dec 2026: "I need a way to clear lists from appt projects too (with
-- warning that it will remove all leads from all tied projects)… it loaded the notes columns backwards… having the
-- ability to just wipe out lists will be helpful… in case we make mistakes on importing and won't have to redo
-- projects"). An administrator's, as a DB dev project's clear is (20270315).
--
--   clear_appt_list_counts(project)   what it would take: each project tied to it (itself, and every DB dev
--                                     project whose appointment project it is) with its names, and their
--                                     appointments; { projects: [{ id, name, names }], names, appointments }
--   clear_appt_list(project)          every name on all of them taken off, whatever its stage or result (leads
--                                     developed and appointments too: a wrong import is undone whole), and their
--                                     appointments; as a delete is: hidden, not erased. Calls made and pay earned
--                                     stay as they are. One clear (list_clears, `everything`), restored as one
--                                     under Settings › Deleted records.
--
-- Safe to run more than once.

alter table public.list_clears add column if not exists everything boolean not null default false;

/** An appointment project and the DB dev projects tied to it: [{ id, name, names }], itself first. Administrators. */
create or replace function public.clear_appt_list_counts(p_project_id bigint)
returns jsonb
language plpgsql stable security definer set search_path = public set statement_timeout = '120s' as $$
declare
  v_ids bigint[];
begin
  if not public.is_admin() then
    raise exception 'Only an administrator can clear a project''s list' using errcode = '42501';
  end if;
  if public.project_type_code(p_project_id) is distinct from 'APPT' then
    raise exception 'That isn''t an appointment project' using errcode = '22023';
  end if;
  select array_agg(id order by (id <> p_project_id), name) into v_ids
    from public.projects
   where deleted_at is null and (id = p_project_id or appt_project_id = p_project_id);
  return jsonb_build_object(
    'projects', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name,
                            'names', (select count(*) from public.leads l where l.project_id = p.id and l.deleted_at is null))
                            order by array_position(v_ids, p.id))
                            from public.projects p where p.id = any(v_ids)), '[]'::jsonb),
    'names', (select count(*) from public.leads l where l.project_id = any(v_ids) and l.deleted_at is null),
    'appointments', (select count(*) from public.appointments a
                      where a.deleted_at is null
                        and (a.project_id = any(v_ids)
                             or a.lead_id in (select l.id from public.leads l where l.project_id = any(v_ids) and l.deleted_at is null))));
end $$;
revoke execute on function public.clear_appt_list_counts(bigint) from public, anon;
grant execute on function public.clear_appt_list_counts(bigint) to authenticated;

/** Clear an appointment project's list and its tied projects': { id, names, appointments }. Administrators. */
create or replace function public.clear_appt_list(p_project_id bigint)
returns jsonb
language plpgsql security definer set search_path = public set statement_timeout = '120s' as $$
declare
  v_me   bigint := public.app_user_id();
  v_ids  bigint[];
  v_id   bigint;
  v_via  text;
  v_n    integer;
  v_a    integer;
begin
  if not (public.is_admin() and public.mfa_satisfied()) then
    raise exception 'Only an administrator can clear a project''s list' using errcode = '42501';
  end if;
  perform 1 from public.projects where id = p_project_id and deleted_at is null for update;
  if not found then
    raise exception 'That project no longer exists' using errcode = 'P0002';
  end if;
  if public.project_type_code(p_project_id) is distinct from 'APPT' then
    raise exception 'That isn''t an appointment project' using errcode = '22023';
  end if;
  select array_agg(id) into v_ids from public.projects
   where deleted_at is null and (id = p_project_id or appt_project_id = p_project_id);

  insert into public.list_clears (project_id, cleared_by, with_closed, everything)
  values (p_project_id, v_me, true, true)
  returning id into v_id;
  v_via := 'list_clears:' || v_id;

  update public.appointments a set deleted_at = now(), deleted_by = v_me, deleted_via = v_via
   where a.deleted_at is null
     and (a.project_id = any(v_ids)
          or a.lead_id in (select l.id from public.leads l where l.project_id = any(v_ids) and l.deleted_at is null));
  get diagnostics v_a = row_count;
  update public.leads l set deleted_at = now(), deleted_by = v_me, deleted_via = v_via
   where l.project_id = any(v_ids) and l.deleted_at is null;
  get diagnostics v_n = row_count;

  if v_n = 0 and v_a = 0 then
    delete from public.list_clears where id = v_id;
    return jsonb_build_object('id', null, 'names', 0, 'appointments', 0);
  end if;
  update public.list_clears set names = v_n where id = v_id;
  return jsonb_build_object('id', v_id, 'names', v_n, 'appointments', v_a);
end $$;
revoke execute on function public.clear_appt_list(bigint) from public, anon;
grant execute on function public.clear_appt_list(bigint) to authenticated;

-- Settings › Deleted records says what such a clear took.
do $$
declare
  def text;
  was text := 'case when c.with_closed then ''Names still to call and those closed out'' else ''Names still to call'' end';
  now_ text := 'case when c.everything then ''Every name and appointment, on the projects tied to it too'' '
            || 'when c.with_closed then ''Names still to call and those closed out'' else ''Names still to call'' end';
begin
  select pg_get_functiondef('public.deleted_records'::regproc) into def;
  if position('c.everything' in def) > 0 then
    return;
  end if;
  if position(was in def) = 0 then
    raise warning 'clear appointment list: deleted_records() is not as expected; such a clear shows as names still to call';
    return;
  end if;
  execute replace(def, was, now_);
end $$;

notify pgrst, 'reload schema';
