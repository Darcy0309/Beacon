-- Chat from any page (Dec 2026: a button at the bottom right opens the conversations in a window; until now one was
-- reached only through a notification a person sent). Read only; sending goes through reply_to_notification() and
-- send_notification(), with their rules.
--
--   chat_conversations()   everyone the signed-in person has messages with, the latest first:
--                          [{ person: { id, name, role, active }, last: { body, created_at, mine }, unread, anchor }]
--                          (`anchor`: the latest message they sent, for a reply to go to; null when only sent to)
--   chat_with(person)      the conversation with one person, as notification_thread() gives it:
--                          { person, messages, anchor, anchor_unread }; no messages yet: none, the person still named
--
-- Safe to run more than once.

create or replace function public.chat_conversations(p_limit integer default 50)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_me bigint := public.app_user_id();
begin
  if v_me is null then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(c order by (c -> 'last' ->> 'created_at') desc)
      from (
        select jsonb_build_object(
                 'person', jsonb_build_object(
                    'id', u.id,
                    'name', coalesce(nullif(concat_ws(' ', u.first_name, u.last_name), ''), 'Lighthouse user'),
                    'role', u.role,
                    'active', u.status = 'active'),
                 'last', jsonb_build_object('body', coalesce(nullif(l.body, ''), l.title), 'created_at', l.created_at, 'mine', l.sender_id = v_me),
                 'unread', (select count(*) from public.notifications r
                             where r.user_id = v_me and r.sender_id = p.other and r.kind = 'message' and r.read_at is null),
                 'anchor', (select max(a.id) from public.notifications a
                             where a.user_id = v_me and a.sender_id = p.other and a.kind = 'message')) as c
          from (
            select case when m.user_id = v_me then m.sender_id else m.user_id end as other, max(m.id) as last_id
              from public.notifications m
             where m.kind = 'message' and m.sender_id is not null
               and (m.user_id = v_me or m.sender_id = v_me)
               and m.user_id <> m.sender_id
             group by 1
             order by 2 desc
             limit least(greatest(coalesce(p_limit, 50), 1), 200)
          ) p
          join public.notifications l on l.id = p.last_id
          join public.users u on u.id = p.other
      ) x
  ), '[]'::jsonb);
end $$;
revoke execute on function public.chat_conversations(integer) from public, anon;
grant execute on function public.chat_conversations(integer) to authenticated;

create or replace function public.chat_with(p_person bigint, p_limit integer default 100)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_me     bigint := public.app_user_id();
  v_limit  int := least(greatest(coalesce(p_limit, 100), 1), 500);
  v_person jsonb;
  v_anchor public.notifications;
begin
  if v_me is null or p_person is null or p_person = v_me then
    return null;
  end if;
  select jsonb_build_object(
           'id', u.id,
           'name', coalesce(nullif(concat_ws(' ', u.first_name, u.last_name), ''), 'Lighthouse user'),
           'role', u.role,
           'active', u.status = 'active')
    into v_person
    from public.users u where u.id = p_person and u.deleted_at is null;
  if v_person is null then
    return null;
  end if;
  select * into v_anchor from public.notifications a
   where a.user_id = v_me and a.sender_id = p_person and a.kind = 'message'
   order by a.id desc limit 1;

  return jsonb_build_object(
    'person', v_person,
    'anchor', v_anchor.id,
    'anchor_unread', v_anchor.id is not null and v_anchor.read_at is null,
    'messages', coalesce((
      select jsonb_agg(public.message_json(t, v_me) order by t.created_at, t.id)
        from (select m.* from public.notifications m
               where m.kind = 'message'
                 and ((m.user_id = v_me and m.sender_id = p_person) or (m.user_id = p_person and m.sender_id = v_me))
               order by m.created_at desc, m.id desc
               limit v_limit) t), '[]'::jsonb));
end $$;
revoke execute on function public.chat_with(bigint, integer) from public, anon;
grant execute on function public.chat_with(bigint, integer) to authenticated;

notify pgrst, 'reload schema';
