-- The live feed (Dec 2026): the bell, the conversations, the group chats and the chat button told the moment something
-- happens, over Realtime's websocket, in place of each asking every few seconds. Realtime *Broadcast*, not its database
-- change feed (turned off in 20270407 as the live database's heaviest load: a query polling the change log many times
-- a second): here the database sends one small event per thing that happened (realtime.send(), a row in
-- realtime.messages that Realtime streams out and clears by itself), and nothing at all when nothing happens.
--
-- One private channel per person, "user:<their id>"; the rule below lets only them join it (checked once, on joining).
-- Events, each a pointer (ids only: the page reads the rest with the person's own rights, as before):
--   notification  { id, kind, sender_id }   a notification for them (a direct message is one)
--   read          { ids }                   theirs read or cleared (another tab, another device): the bell recounts
--   receipt       { ids }                   messages they sent, read by whoever they went to
--   reaction      { message_id }            a reaction on a message they sent or got
--   group         { group_id, id }          a message in a group they're in, or them added to one
--
-- Only for what has to reach someone at once (a message, a notification, its being read). What only shows work as it
-- goes (a lead's Conversation, the dashboard's call activity, a transcript under way) still asks now and then, while
-- it's on screen: those change with every call all day, and an event for each would be a write each, watched or not.
--
-- Sending never stops what sent it: a failure is let go (the page catches up when it next loads or reconnects).
--
-- Safe to run more than once.

-- Only the person a channel is for joins it.
drop policy if exists "lighthouse own feed" on realtime.messages;
create policy "lighthouse own feed" on realtime.messages
  for select to authenticated
  using (realtime.topic() = 'user:' || public.app_user_id()::text);

/** An event on a person's channel; quiet on failure. */
create or replace function public.live_send(p_user bigint, p_event text, p_payload jsonb)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_user is null then
    return;
  end if;
  perform realtime.send(p_payload, p_event, 'user:' || p_user, true);
exception when others then
  null;
end $$;
revoke execute on function public.live_send(bigint, text, jsonb) from public, anon, authenticated;

-- A notification for someone.
create or replace function public.live_notification_added()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.live_send(new.user_id, 'notification', jsonb_build_object('id', new.id, 'kind', new.kind, 'sender_id', new.sender_id));
  return null;
end $$;
drop trigger if exists live_notification_added on public.notifications;
create trigger live_notification_added after insert on public.notifications
  for each row execute function public.live_notification_added();

-- Read or cleared: one event per person whose bell changed, and one per sender whose messages were read (a whole
-- inbox marked read is one statement: a handful of events, not one per notification).
create or replace function public.live_notifications_read()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  r record;
begin
  for r in
    select n.user_id, array_agg(n.id order by n.id) as ids
      from new_rows n join old_rows o on o.id = n.id
     where n.read_at is distinct from o.read_at or n.cleared_at is distinct from o.cleared_at
     group by n.user_id
  loop
    perform public.live_send(r.user_id, 'read', jsonb_build_object('ids', to_jsonb(r.ids[1:200])));
  end loop;
  for r in
    select n.sender_id, array_agg(n.id order by n.id) as ids
      from new_rows n join old_rows o on o.id = n.id
     where n.kind = 'message' and n.sender_id is not null and n.sender_id <> n.user_id
       and o.read_at is null and n.read_at is not null
     group by n.sender_id
  loop
    perform public.live_send(r.sender_id, 'receipt', jsonb_build_object('ids', to_jsonb(r.ids[1:200])));
  end loop;
  return null;
end $$;
drop trigger if exists live_notifications_read on public.notifications;
create trigger live_notifications_read after update on public.notifications
  referencing new table as new_rows old table as old_rows
  for each statement execute function public.live_notifications_read();

-- A reaction added or taken off: both people in the conversation.
create or replace function public.live_reaction()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_message bigint := coalesce(new.message_id, old.message_id);
  v_to bigint;
  v_from bigint;
begin
  select user_id, sender_id into v_to, v_from from public.notifications where id = v_message;
  perform public.live_send(v_to, 'reaction', jsonb_build_object('message_id', v_message));
  if v_from is distinct from v_to then
    perform public.live_send(v_from, 'reaction', jsonb_build_object('message_id', v_message));
  end if;
  return null;
end $$;
drop trigger if exists live_reaction on public.message_reactions;
create trigger live_reaction after insert or delete on public.message_reactions
  for each row execute function public.live_reaction();

-- A group message: everyone in the group (the sender too, for their other tabs).
create or replace function public.live_group_message()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  m record;
begin
  for m in select user_id from public.chat_group_members where group_id = new.group_id loop
    perform public.live_send(m.user_id, 'group', jsonb_build_object('group_id', new.group_id, 'id', new.id));
  end loop;
  return null;
end $$;
drop trigger if exists live_group_message on public.chat_group_messages;
create trigger live_group_message after insert on public.chat_group_messages
  for each row execute function public.live_group_message();

-- Added to a group: it shows in their list.
create or replace function public.live_group_joined()
returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.live_send(new.user_id, 'group', jsonb_build_object('group_id', new.group_id, 'id', null));
  return null;
end $$;
drop trigger if exists live_group_joined on public.chat_group_members;
create trigger live_group_joined after insert on public.chat_group_members
  for each row execute function public.live_group_joined();
