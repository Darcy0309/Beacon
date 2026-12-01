-- Clear a lead project's list, keeping the project (Sean, Dec 2026: "the option to delete/extract a list from a current
-- project… I would have to recreate the project to reload a revised and/or new list… That way, all of the original
-- project info/goals/pay structure, etc would be in place and just need to import the new list"). An administrator's.
--
--   clear_list_counts(project)            what a clear would take: the names still to call, and those called and
--                                         closed out (a result that ends them)
--   clear_project_list(project, closed)   the names still to call taken off the project (and, with `closed`, those
--                                         closed out too), as a delete is: hidden, not erased. Never its leads
--                                         developed or appointments (in their own right, or sent on to the
--                                         appointment project); calls made and pay earned stay as they are.
--   list_clears                           each clear, for Settings › Deleted records: restored as one
--                                         (restore_list_clear()), every name it took back on the project.
--
-- Safe to run more than once.

create table if not exists public.list_clears (
  id          bigint generated always as identity primary key,
  project_id  bigint not null references public.projects(id) on delete cascade,
  cleared_by  bigint,
  cleared_at  timestamptz not null default now(),
  names       integer not null default 0,
  with_closed boolean not null default false
);
create index if not exists list_clears_project on public.list_clears (project_id);
-- Read and written only through the functions below.
alter table public.list_clears enable row level security;
revoke all on public.list_clears from anon, authenticated;

/** What clearing a project's list would take: { still_to_call, closed_out }. Administrators. */
create or replace function public.clear_list_counts(p_project_id bigint)
returns table (still_to_call integer, closed_out integer)
language sql stable security definer set search_path = public set statement_timeout = '120s' as $$
  select (count(*) filter (where r.viable))::int, (count(*) filter (where not r.viable))::int
    from public.leads l join public.call_results r on r.id = l.result_id
   where public.is_admin() and l.project_id = p_project_id and l.deleted_at is null and l.stage = 'dbdev';
$$;
revoke execute on function public.clear_list_counts(bigint) from public, anon;
grant execute on function public.clear_list_counts(bigint) to authenticated;

/** Clear a project's list: { id, names }. Administrators; two minutes, for a big list. */
create or replace function public.clear_project_list(p_project_id bigint, p_with_closed boolean default false)
returns jsonb
language plpgsql security definer set search_path = public set statement_timeout = '120s' as $$
declare
  v_me    bigint := public.app_user_id();
  v_id    bigint;
  v_via   text;
  v_n     integer;
begin
  if not (public.is_admin() and public.mfa_satisfied()) then
    raise exception 'Only an administrator can clear a project''s list' using errcode = '42501';
  end if;
  perform 1 from public.projects where id = p_project_id and deleted_at is null for update;
  if not found then
    raise exception 'That project no longer exists' using errcode = 'P0002';
  end if;

  insert into public.list_clears (project_id, cleared_by, with_closed) values (p_project_id, v_me, coalesce(p_with_closed, false))
  returning id into v_id;
  v_via := 'list_clears:' || v_id;

  update public.appointments a set deleted_at = now(), deleted_by = v_me, deleted_via = v_via
   where a.deleted_at is null
     and a.lead_id in (select l.id from public.leads l join public.call_results r on r.id = l.result_id
                        where l.project_id = p_project_id and l.deleted_at is null and l.stage = 'dbdev'
                          and (r.viable or p_with_closed));
  update public.leads l set deleted_at = now(), deleted_by = v_me, deleted_via = v_via
    from public.call_results r
   where r.id = l.result_id and l.project_id = p_project_id and l.deleted_at is null and l.stage = 'dbdev'
     and (r.viable or p_with_closed);
  get diagnostics v_n = row_count;

  if v_n = 0 then
    delete from public.list_clears where id = v_id;
    return jsonb_build_object('id', null, 'names', 0);
  end if;
  update public.list_clears set names = v_n where id = v_id;
  return jsonb_build_object('id', v_id, 'names', v_n);
end $$;
revoke execute on function public.clear_project_list(bigint, boolean) from public, anon;
grant execute on function public.clear_project_list(bigint, boolean) to authenticated;

/** Bring a cleared list back: every name it took (and their appointments). False when nothing was left to restore. */
create or replace function public.restore_list_clear(p_id bigint)
returns boolean
language plpgsql security definer set search_path = public set statement_timeout = '120s' as $$
declare
  v_via  text := 'list_clears:' || p_id;
  v_held text;
  v_n    integer;
begin
  if not public.is_admin() then
    raise exception 'Only an administrator can restore a deleted record' using errcode = '42501';
  end if;
  select p.name into v_held from public.list_clears c join public.projects p on p.id = c.project_id
   where c.id = p_id and p.deleted_at is not null;
  if v_held is not null then
    raise exception 'Its project, %, is deleted. Restore the project first.', v_held using errcode = '23503';
  end if;
  update public.leads set deleted_at = null, deleted_by = null, deleted_via = null where deleted_via = v_via;
  get diagnostics v_n = row_count;
  update public.appointments set deleted_at = null, deleted_by = null, deleted_via = null where deleted_via = v_via;
  return v_n > 0;
end $$;
revoke execute on function public.restore_list_clear(bigint) from public, anon;
grant execute on function public.restore_list_clear(bigint) to authenticated;

-- Settings › Deleted records lists each clear not yet restored, as one, its names counted with it.
do $$
declare
  def text;
  anchor text := E'     where u.deleted_at is not null and u.deleted_via is null\n  )';
begin
  select pg_get_functiondef('public.deleted_records'::regproc) into def;
  if position('list_clears' in def) > 0 then
    return;
  end if;
  if position(anchor in def) = 0 then
    raise warning 'clear list: deleted_records() is not as expected; a cleared list will not show under Deleted records';
    return;
  end if;
  execute replace(def, anchor, E'     where u.deleted_at is not null and u.deleted_via is null\n'
    || E'    union all\n'
    || E'    select ''list_clears'', c.id, ''List cleared: '' || p.name,\n'
    || E'           case when c.with_closed then ''Names still to call and those closed out'' else ''Names still to call'' end,\n'
    || E'           c.cleared_at, c.cleared_by\n'
    || E'      from public.list_clears c join public.projects p on p.id = c.project_id\n'
    || E'     where exists (select 1 from public.leads l where l.deleted_via = ''list_clears:'' || c.id)\n'
    || E'  )');
end $$;

notify pgrst, 'reload schema';
