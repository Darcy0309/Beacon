-- Several reps on or off a project at once (Sean, Nov 2026: "I can only add one person at a time… imagine if I had to
-- assign 8 people to this project… pick multiple people and just do it one time versus one by one"), as the old
-- system's AE Assignment did: everyone added (p_add) and taken off (p_remove) in one go, then the names still to call
-- shared out evenly once (distribute_names()), not once a person. The same rules as set_project_rep(): administrators
-- and account managers only; only active staff can work a project; a row that also links a client contact keeps it.
--
-- Safe to run more than once.

create or replace function public.set_project_reps(p_project_id bigint, p_add bigint[] default '{}', p_remove bigint[] default '{}')
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_user public.users;
  v_id   bigint;
begin
  if not public.is_manager() then
    raise exception 'Only administrators and account managers can change who works a project' using errcode = '42501';
  end if;
  perform 1 from public.projects where id = p_project_id for update;
  if not found then
    raise exception 'That project no longer exists' using errcode = 'P0002';
  end if;

  foreach v_id in array coalesce(p_add, '{}') loop
    -- Someone both added and taken off: added.
    select * into v_user from public.users where id = v_id;
    if not found then
      raise exception 'That person no longer has an account' using errcode = 'P0002';
    end if;
    if v_user.role not in ('admin', 'manager', 'agent') then
      raise exception 'Only staff can work a project' using errcode = '22023';
    end if;
    if v_user.status is distinct from 'active' then
      raise exception '% cannot work a project until their account is active',
        coalesce(nullif(concat_ws(' ', v_user.first_name, v_user.last_name), ''), v_user.email) using errcode = '22023';
    end if;
    insert into public.project_assignments (project_id, ae_user_id)
    select p_project_id, v_id
     where not exists (select 1 from public.project_assignments where project_id = p_project_id and ae_user_id = v_id);
  end loop;

  foreach v_id in array coalesce(p_remove, '{}') loop
    continue when v_id = any(coalesce(p_add, '{}'));
    update public.project_assignments set ae_user_id = null
     where project_id = p_project_id and ae_user_id = v_id and cl_user_id is not null;
    delete from public.project_assignments where project_id = p_project_id and ae_user_id = v_id;
  end loop;

  return public.distribute_names(p_project_id);
end $$;

revoke execute on function public.set_project_reps(bigint, bigint[], bigint[]) from public, anon;
grant execute on function public.set_project_reps(bigint, bigint[], bigint[]) to authenticated;

notify pgrst, 'reload schema';
