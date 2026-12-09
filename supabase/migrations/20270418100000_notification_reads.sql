-- The bell's unread list: newest unread first, straight off an index of the unread ones in that order, in place of
-- walking someone's whole inbox and skipping the read ones (3.7 ms -> 1.2 ms for 75,000 notifications, 6,600 unread).
-- It also serves the unread count and chat_unread(), so the old unread index (user_id only) goes. Safe to re-run.
create index if not exists notifications_unread_list on public.notifications (user_id, created_at desc, id desc)
  where read_at is null;
drop index if exists public.notifications_unread;
