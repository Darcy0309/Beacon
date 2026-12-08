-- Realtime's database change feed off (Dec 2026, the live database's own figures: its change-log poll was the heaviest
-- load there was, 5.2 million runs and some seven hours of the database's time, worst while lists were imported, when
-- every name, its details and its notes are changes to read). The bell and the conversations ask every few seconds
-- instead (notification-bell.jsx, notification-thread.jsx), so no table needs to be published to it: each one taken
-- out, whichever were (notifications and message_reactions here; any added since by hand too).
--
-- Safe to run more than once.

do $$
declare
  t record;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    return;
  end if;
  if (select puballtables from pg_publication where pubname = 'supabase_realtime') then
    raise notice 'supabase_realtime publishes every table: turn it off under Database -> Publications';
    return;
  end if;
  for t in select schemaname, tablename from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' loop
    execute format('alter publication supabase_realtime drop table %I.%I', t.schemaname, t.tablename);
    raise notice 'realtime: % no longer published', t.tablename;
  end loop;
end $$;
