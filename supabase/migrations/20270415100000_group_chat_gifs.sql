-- GIFs in group chats (Dec 2026), as the direct messages have them: a message is text, a GIF from GIPHY, or both.
-- Emoji need nothing here (they are text). The GIF's checks are reply_to_notification()'s: GIPHY's own addresses only.
-- And chat_unread(): the unread count on the top bar's chat button, direct and group messages together.
--
-- Safe to run more than once.

alter table public.chat_group_messages add column if not exists attachment jsonb;
alter table public.chat_group_messages drop constraint if exists chat_group_messages_body_check;
alter table public.chat_group_messages drop constraint if exists chat_group_messages_body_or_gif;
alter table public.chat_group_messages add constraint chat_group_messages_body_or_gif
  check (length(body) <= 1000 and (length(btrim(body)) > 0 or attachment is not null));

drop function if exists public.chat_group_send(bigint, text);
create or replace function public.chat_group_send(p_group bigint, p_body text, p_attachment jsonb default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me   bigint := public.app_user_id();
  v_body text := btrim(coalesce(p_body, ''));
  v_att  jsonb;
  v_row  public.chat_group_messages;
begin
  if v_me is null or not exists (select 1 from public.chat_group_members where group_id = p_group and user_id = v_me) then
    raise exception 'You are not in this group' using errcode = '42501';
  end if;
  if p_attachment is not null and jsonb_typeof(p_attachment) <> 'null' then
    if p_attachment ->> 'kind' is distinct from 'gif'
       or length(coalesce(p_attachment ->> 'url', '')) > 500 or length(coalesce(p_attachment ->> 'still', '')) > 500
       or coalesce(p_attachment ->> 'url', '') !~ '^https://(media[0-9]*|i)\.giphy\.com/[A-Za-z0-9/_.?=&-]+$'
       or (p_attachment ->> 'still' is not null and p_attachment ->> 'still' !~ '^https://(media[0-9]*|i)\.giphy\.com/[A-Za-z0-9/_.?=&-]+$') then
      raise exception 'That GIF can''t be sent' using errcode = '22023';
    end if;
    v_att := jsonb_build_object('kind', 'gif', 'url', p_attachment ->> 'url', 'still', p_attachment ->> 'still',
                                'width', least(greatest(coalesce((p_attachment ->> 'width')::int, 200), 1), 2000),
                                'height', least(greatest(coalesce((p_attachment ->> 'height')::int, 200), 1), 2000),
                                'title', left(coalesce(p_attachment ->> 'title', ''), 140));
  end if;
  if length(v_body) = 0 and v_att is null then
    raise exception 'Write a message first' using errcode = '22023';
  end if;
  if length(v_body) > 1000 then
    raise exception 'Keep a message under 1,000 characters' using errcode = '22023';
  end if;
  -- The same pace as direct messages: no more than 30 a minute.
  if (select count(*) from public.chat_group_messages where sender_id = v_me and created_at > now() - interval '1 minute') >= 30 then
    raise exception 'That is a lot of messages at once: wait a moment' using errcode = '54000';
  end if;
  insert into public.chat_group_messages (group_id, sender_id, body, attachment) values (p_group, v_me, v_body, v_att) returning * into v_row;
  update public.chat_groups set last_at = v_row.created_at where id = p_group;
  update public.chat_group_members set last_read_id = v_row.id where group_id = p_group and user_id = v_me;
  return jsonb_build_object('id', v_row.id, 'body', v_row.body, 'attachment', v_row.attachment, 'created_at', v_row.created_at, 'mine', true,
           'sender', jsonb_build_object('id', v_me, 'name', (select public.chat_name(u) from public.users u where u.id = v_me)));
end $$;
revoke execute on function public.chat_group_send(bigint, text, jsonb) from public, anon;
grant execute on function public.chat_group_send(bigint, text, jsonb) to authenticated;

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
           'id', t.id, 'body', t.body, 'attachment', t.attachment, 'created_at', t.created_at, 'mine', t.sender_id = v_me,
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

-- The list's last message: "GIF" for one sent without words.
create or replace function public.chat_groups()
returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'group', jsonb_build_object('id', g.id, 'name', g.name,
                      'members', (select count(*) from public.chat_group_members x where x.group_id = g.id)),
           'last', (select jsonb_build_object('body', coalesce(nullif(l.body, ''), 'GIF'), 'created_at', l.created_at, 'mine', l.sender_id = me.id,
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

/** Messages not read yet: direct (the bell counts them too) and in groups, for the chat button's badge. */
create or replace function public.chat_unread()
returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'direct', (select count(*) from public.notifications n
                where n.user_id = public.app_user_id() and n.kind = 'message' and n.read_at is null),
    'groups', (select count(*) from public.chat_group_members m
                 join public.chat_group_messages r on r.group_id = m.group_id and r.id > m.last_read_id
                where m.user_id = public.app_user_id() and r.sender_id is distinct from m.user_id));
$$;
revoke execute on function public.chat_unread() from public, anon;
grant execute on function public.chat_unread() to authenticated;

notify pgrst, 'reload schema';
