-- Group chats (Dec 2026), in the chat window from the button at the bottom right: a named group of people, every
-- message seen by all of them. Kept apart from notifications (a direct message is one row per person; a group's is one
-- row for all), and reached only through the functions below: the tables have row level security on and no policies.
--
--   chat_group_create(name, user_ids)   a new group, the signed-in person in it; administrators and account managers,
--                                       with the people they may message (send_notification()'s rules)
--   chat_group_add(group, user_ids)     more people, by whoever made it or an administrator, on the same rules
--   chat_group_leave(group)             out of it
--   chat_group_open(group, after)       the group, its people and its messages after `after` (all, up to 300, for 0);
--                                       marks them read
--   chat_group_send(group, body)        a message to it
--   chat_groups()                       the groups the signed-in person is in, the latest first, with unread counts
--   chat_unread_groups()                how many of their groups have messages they haven't read
--
-- Safe to run more than once.

create table if not exists public.chat_groups (
  id          bigint generated always as identity primary key,
  name        text not null check (length(btrim(name)) between 1 and 80),
  created_by  bigint references public.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  last_at     timestamptz not null default now()
);

create table if not exists public.chat_group_members (
  group_id      bigint not null references public.chat_groups (id) on delete cascade,
  user_id       bigint not null references public.users (id) on delete cascade,
  joined_at     timestamptz not null default now(),
  last_read_id  bigint not null default 0,
  primary key (group_id, user_id)
);
create index if not exists chat_group_members_user on public.chat_group_members (user_id);

create table if not exists public.chat_group_messages (
  id          bigint generated always as identity primary key,
  group_id    bigint not null references public.chat_groups (id) on delete cascade,
  sender_id   bigint references public.users (id) on delete set null,
  body        text not null check (length(btrim(body)) between 1 and 1000),
  created_at  timestamptz not null default now()
);
create index if not exists chat_group_messages_group on public.chat_group_messages (group_id, id);

alter table public.chat_groups enable row level security;
alter table public.chat_group_members enable row level security;
alter table public.chat_group_messages enable row level security;
revoke all on public.chat_groups, public.chat_group_members, public.chat_group_messages from anon, authenticated;

/** A person's name as the chat shows it. */
create or replace function public.chat_name(u public.users)
returns text
language sql stable set search_path = public as $$
  select coalesce(nullif(concat_ws(' ', u.first_name, u.last_name), ''), 'Lighthouse user');
$$;

/** Raises unless the signed-in person may put these people in a group: send_notification()'s rules. */
create or replace function public.chat_group_check(p_user_ids bigint[])
returns bigint[]
language plpgsql stable security definer set search_path = public as $$
declare
  v_me    bigint := public.app_user_id();
  v_admin boolean := public.app_role() = 'admin';
  v_ids   bigint[];
begin
  if not public.is_manager() then
    raise exception 'Only administrators and account managers can start a group' using errcode = '42501';
  end if;
  v_ids := array(select distinct x from unnest(coalesce(p_user_ids, '{}')) x where x is not null and x <> v_me);
  if exists (select 1 from unnest(v_ids) x
              where not exists (select 1 from public.users u where u.id = x and u.status = 'active' and u.deleted_at is null)) then
    raise exception 'Someone picked can no longer be messaged' using errcode = '22023';
  end if;
  if not v_admin and exists (
       select 1 from public.users u
        where u.id = any(v_ids) and u.role in ('client', 'agent')
          and u.id not in (select public.project_people(pa.project_id) from public.project_assignments pa where pa.ae_user_id = v_me)) then
    raise exception 'You can add the clients and agents on your own projects only' using errcode = '42501';
  end if;
  return v_ids;
end $$;
revoke execute on function public.chat_group_check(bigint[]) from public, anon, authenticated;

create or replace function public.chat_group_create(p_name text, p_user_ids bigint[])
returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_me   bigint := public.app_user_id();
  v_ids  bigint[] := public.chat_group_check(p_user_ids);
  v_id   bigint;
begin
  if length(btrim(coalesce(p_name, ''))) = 0 then
    raise exception 'Give the group a name' using errcode = '22023';
  end if;
  if cardinality(v_ids) < 2 then
    raise exception 'Pick at least two people for a group' using errcode = '22023';
  end if;
  if cardinality(v_ids) > 99 then
    raise exception 'A group holds up to 100 people' using errcode = '22023';
  end if;
  insert into public.chat_groups (name, created_by) values (left(btrim(p_name), 80), v_me) returning id into v_id;
  insert into public.chat_group_members (group_id, user_id) select v_id, x from unnest(v_ids || v_me) x;
  return v_id;
end $$;
revoke execute on function public.chat_group_create(text, bigint[]) from public, anon;
grant execute on function public.chat_group_create(text, bigint[]) to authenticated;

create or replace function public.chat_group_add(p_group bigint, p_user_ids bigint[])
returns int
language plpgsql security definer set search_path = public as $$
declare
  v_me  bigint := public.app_user_id();
  v_ids bigint[];
  v_n   int;
begin
  if not exists (select 1 from public.chat_groups g where g.id = p_group
                  and (g.created_by = v_me or public.app_role() = 'admin')
                  and exists (select 1 from public.chat_group_members m where m.group_id = g.id and m.user_id = v_me)) then
    raise exception 'Only whoever started the group, or an administrator in it, can add people' using errcode = '42501';
  end if;
  v_ids := public.chat_group_check(p_user_ids);
  if (select count(*) from public.chat_group_members where group_id = p_group) + cardinality(v_ids) > 100 then
    raise exception 'A group holds up to 100 people' using errcode = '22023';
  end if;
  insert into public.chat_group_members (group_id, user_id, last_read_id)
  select p_group, x, coalesce((select max(id) from public.chat_group_messages where group_id = p_group), 0) from unnest(v_ids) x
  on conflict do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke execute on function public.chat_group_add(bigint, bigint[]) from public, anon;
grant execute on function public.chat_group_add(bigint, bigint[]) to authenticated;

create or replace function public.chat_group_leave(p_group bigint)
returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from public.chat_group_members where group_id = p_group and user_id = public.app_user_id();
  -- The last one out: the group goes, its messages with it.
  delete from public.chat_groups g where g.id = p_group and not exists (select 1 from public.chat_group_members m where m.group_id = g.id);
end $$;
revoke execute on function public.chat_group_leave(bigint) from public, anon;
grant execute on function public.chat_group_leave(bigint) to authenticated;

create or replace function public.chat_group_open(p_group bigint, p_after bigint default 0)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me   bigint := public.app_user_id();
  v_msgs jsonb;
  v_max  bigint;
begin
  if v_me is null or not exists (select 1 from public.chat_group_members where group_id = p_group and user_id = v_me) then
    return null;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', t.id, 'body', t.body, 'created_at', t.created_at, 'mine', t.sender_id = v_me,
           'sender', jsonb_build_object('id', t.sender_id, 'name', case when u.id is null then 'Someone who left' else public.chat_name(u) end))
           order by t.id), '[]'::jsonb),
         max(t.id)
    into v_msgs, v_max
    from (select m.* from public.chat_group_messages m
           where m.group_id = p_group and m.id > coalesce(p_after, 0)
           order by m.id desc limit 300) t
    left join public.users u on u.id = t.sender_id;
  if v_max is not null then
    update public.chat_group_members set last_read_id = v_max
     where group_id = p_group and user_id = v_me and last_read_id < v_max;
  end if;
  return jsonb_build_object(
    'group', (select jsonb_build_object('id', g.id, 'name', g.name,
                       'mayAdd', (g.created_by = v_me or public.app_role() = 'admin') and public.is_manager())
                from public.chat_groups g where g.id = p_group),
    'members', (select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'name', public.chat_name(u), 'active', u.status = 'active')
                                order by u.first_name, u.last_name), '[]'::jsonb)
                  from public.chat_group_members m join public.users u on u.id = m.user_id
                 where m.group_id = p_group and u.deleted_at is null),
    'messages', v_msgs);
end $$;
revoke execute on function public.chat_group_open(bigint, bigint) from public, anon;
grant execute on function public.chat_group_open(bigint, bigint) to authenticated;

create or replace function public.chat_group_send(p_group bigint, p_body text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me   bigint := public.app_user_id();
  v_body text := btrim(coalesce(p_body, ''));
  v_row  public.chat_group_messages;
begin
  if v_me is null or not exists (select 1 from public.chat_group_members where group_id = p_group and user_id = v_me) then
    raise exception 'You are not in this group' using errcode = '42501';
  end if;
  if length(v_body) = 0 then
    raise exception 'Write a message first' using errcode = '22023';
  end if;
  if length(v_body) > 1000 then
    raise exception 'Keep a message under 1,000 characters' using errcode = '22023';
  end if;
  -- The same pace as direct messages: no more than 30 a minute.
  if (select count(*) from public.chat_group_messages where sender_id = v_me and created_at > now() - interval '1 minute') >= 30 then
    raise exception 'That is a lot of messages at once: wait a moment' using errcode = '54000';
  end if;
  insert into public.chat_group_messages (group_id, sender_id, body) values (p_group, v_me, v_body) returning * into v_row;
  update public.chat_groups set last_at = v_row.created_at where id = p_group;
  update public.chat_group_members set last_read_id = v_row.id where group_id = p_group and user_id = v_me;
  return jsonb_build_object('id', v_row.id, 'body', v_row.body, 'created_at', v_row.created_at, 'mine', true,
           'sender', jsonb_build_object('id', v_me, 'name', (select public.chat_name(u) from public.users u where u.id = v_me)));
end $$;
revoke execute on function public.chat_group_send(bigint, text) from public, anon;
grant execute on function public.chat_group_send(bigint, text) to authenticated;

create or replace function public.chat_groups()
returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'group', jsonb_build_object('id', g.id, 'name', g.name,
                      'members', (select count(*) from public.chat_group_members x where x.group_id = g.id)),
           'last', (select jsonb_build_object('body', l.body, 'created_at', l.created_at, 'mine', l.sender_id = me.id,
                             'sender', (select split_part(public.chat_name(u), ' ', 1) from public.users u where u.id = l.sender_id))
                      from public.chat_group_messages l where l.group_id = g.id order by l.id desc limit 1),
           'created_at', g.created_at,
           'unread', (select count(*) from public.chat_group_messages r
                       where r.group_id = g.id and r.id > m.last_read_id and r.sender_id is distinct from me.id))
           order by g.last_at desc), '[]'::jsonb)
    from (select public.app_user_id() as id) me
    join public.chat_group_members m on m.user_id = me.id
    join public.chat_groups g on g.id = m.group_id;
$$;
revoke execute on function public.chat_groups() from public, anon;
grant execute on function public.chat_groups() to authenticated;

create or replace function public.chat_unread_groups()
returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int
    from public.chat_group_members m
   where m.user_id = public.app_user_id()
     and exists (select 1 from public.chat_group_messages r
                  where r.group_id = m.group_id and r.id > m.last_read_id and r.sender_id is distinct from m.user_id);
$$;
revoke execute on function public.chat_unread_groups() from public, anon;
grant execute on function public.chat_unread_groups() to authenticated;

notify pgrst, 'reload schema';
