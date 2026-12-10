-- Files in chat (Sean, Dec 2026: "can the chat section support attaching files? … a group chat to Jen & David about
-- how the new minimize phone feature works with a short screen recording"): a picture, a PDF, a document or a short
-- video, in a direct message or a group chat. Kept private, seen only by the people in that conversation.
--
--   storage 'chat-files'     files/<the sender's login>/<a uuid>/<the file's name>; 50 MB at most
--   attachment               { kind: 'file', path, name, size, type }
--   chat_file_attachment()   a file attachment as it is sent, checked: the sender's own, uploaded, its details kept short
--   chat_file_visible()      whether the signed-in person may see a file (the storage rules ask it)
--   reply_to_notification()  a direct message may carry one ("📎 name" when it has no words)
--   chat_group_send()        a group message may carry one too
--   chat_groups()            the list's last message says what it was ("📎 name", "GIF")
--
-- Safe to run more than once. Run it before the code that uses it is pushed (the code before it keeps working).

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chat-files', 'chat-files', false, 52428800, array[
  'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/heic', 'image/heif',
  'application/pdf',
  'video/mp4', 'video/webm', 'video/quicktime',
  'text/plain', 'text/csv',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/zip', 'application/x-zip-compressed'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Put in the sender's own folder only.
drop policy if exists chat_files_insert on storage.objects;
create policy chat_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'chat-files' and (storage.foldername(name))[1] = 'files'
              and (storage.foldername(name))[2] = auth.uid()::text);
/**
 * Whether a file in chat is the signed-in person's to see: in a direct message they sent or received, or a group
 * they're in. (The group messages themselves are only read through the chat functions, so this asks for them.)
 */
create or replace function public.chat_file_visible(p_path text)
returns boolean
language sql stable security definer set search_path = public as $$
  select public.app_user_id() is not null and (
    exists (select 1 from public.notifications n
             where n.attachment ->> 'path' = p_path and public.app_user_id() in (n.user_id, n.sender_id))
    or exists (select 1 from public.chat_group_messages g
                 join public.chat_group_members m on m.group_id = g.group_id and m.user_id = public.app_user_id()
                where g.attachment ->> 'path' = p_path))
$$;
revoke execute on function public.chat_file_visible(text) from public, anon;
grant execute on function public.chat_file_visible(text) to authenticated;

/** Whether a file in chat has been sent (then it stays). */
create or replace function public.chat_file_sent(p_path text)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.notifications n where n.attachment ->> 'path' = p_path)
      or exists (select 1 from public.chat_group_messages g where g.attachment ->> 'path' = p_path)
$$;
revoke execute on function public.chat_file_sent(text) from public, anon;
grant execute on function public.chat_file_sent(text) to authenticated;

-- Seen by whoever sent it, the two people in a direct conversation it was sent in, and the people in a group it was sent to.
drop policy if exists chat_files_read on storage.objects;
create policy chat_files_read on storage.objects for select to authenticated
  using (bucket_id = 'chat-files'
         and ((storage.foldername(name))[2] = auth.uid()::text or public.chat_file_visible(name)));
-- One uploaded and not sent is taken away again.
drop policy if exists chat_files_delete on storage.objects;
create policy chat_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'chat-files' and (storage.foldername(name))[2] = auth.uid()::text
         and not public.chat_file_sent(name));

create index if not exists chat_group_messages_file_path on public.chat_group_messages ((attachment ->> 'path')) where attachment is not null;

/** A file attachment as it is sent, checked: in the sender's own folder, uploaded, its name, size and type kept short. */
create or replace function public.chat_file_attachment(p jsonb)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_path text := coalesce(p ->> 'path', '');
begin
  if v_path !~ ('^files/' || auth.uid()::text || '/[0-9a-f-]{36}/[^/]{1,180}$')
     or not exists (select 1 from storage.objects o where o.bucket_id = 'chat-files' and o.name = v_path) then
    raise exception 'That file didn''t upload. Attach it again.' using errcode = '22023';
  end if;
  return jsonb_build_object('kind', 'file', 'path', v_path,
    'name', left(coalesce(nullif(btrim(p ->> 'name'), ''), regexp_replace(v_path, '^.*/', '')), 180),
    'size', greatest(coalesce((p ->> 'size')::bigint, 0), 0),
    'type', left(coalesce(p ->> 'type', ''), 120));
end $$;
revoke execute on function public.chat_file_attachment(jsonb) from public, anon;
grant execute on function public.chat_file_attachment(jsonb) to authenticated;

-- A direct message may carry a file: changed where it says so, in reply_to_notification() as it is now.
do $$
declare
  def text;
  anchor text := E'  elsif p_attachment is not null then\n    raise exception ''That can''''t be sent''';
  stand_in text := E'case v_kind when ''voice'' then ''🎤 Voice message'' when ''gif'' then ''GIF'' end';
begin
  for def in select pg_get_functiondef(p.oid) from pg_proc p where p.proname = 'reply_to_notification' and p.pronamespace = 'public'::regnamespace loop
    if position('A file (Dec 2026)' in def) > 0 then
      continue;
    end if;
    if position(anchor in def) = 0 or position(stand_in in def) = 0 then
      raise warning 'chat files: reply_to_notification is not as expected; direct messages left without files';
      continue;
    end if;
    def := replace(def, anchor, E'  -- A file (Dec 2026): a picture, a PDF, a document or a short video.\n'
      || E'  elsif v_kind = ''file'' then\n    v_att := public.chat_file_attachment(p_attachment);\n' || anchor);
    def := replace(def, stand_in, E'case v_kind when ''voice'' then ''🎤 Voice message'' when ''gif'' then ''GIF'' when ''file'' then ''📎 '' || (v_att ->> ''name'') end');
    execute def;
  end loop;
end $$;

-- A group message may carry a file too.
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
    if p_attachment ->> 'kind' = 'file' then
      v_att := public.chat_file_attachment(p_attachment);
    elsif p_attachment ->> 'kind' is distinct from 'gif'
       or length(coalesce(p_attachment ->> 'url', '')) > 500 or length(coalesce(p_attachment ->> 'still', '')) > 500
       or coalesce(p_attachment ->> 'url', '') !~ '^https://(media[0-9]*|i)\.giphy\.com/[A-Za-z0-9/_.?=&-]+$'
       or (p_attachment ->> 'still' is not null and p_attachment ->> 'still' !~ '^https://(media[0-9]*|i)\.giphy\.com/[A-Za-z0-9/_.?=&-]+$') then
      raise exception 'That GIF can''t be sent' using errcode = '22023';
    else
      v_att := jsonb_build_object('kind', 'gif', 'url', p_attachment ->> 'url', 'still', p_attachment ->> 'still',
                                  'width', least(greatest(coalesce((p_attachment ->> 'width')::int, 200), 1), 2000),
                                  'height', least(greatest(coalesce((p_attachment ->> 'height')::int, 200), 1), 2000),
                                  'title', left(coalesce(p_attachment ->> 'title', ''), 140));
    end if;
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

-- The list's last message: "📎 name" for a file, "GIF" for a GIF, sent without words.
create or replace function public.chat_groups()
returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'group', jsonb_build_object('id', g.id, 'name', g.name,
                      'members', (select count(*) from public.chat_group_members x where x.group_id = g.id)),
           'last', (select jsonb_build_object('body', coalesce(nullif(l.body, ''),
                                                case when l.attachment ->> 'kind' = 'file' then '📎 ' || (l.attachment ->> 'name') else 'GIF' end),
                             'created_at', l.created_at, 'mine', l.sender_id = me.id,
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

notify pgrst, 'reload schema';
