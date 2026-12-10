-- What a client's people see of the calls made on their leads (Sean, Dec 2026: "turn AI summary, transcripts,
-- & recordings on/off individually" for each client, as part of what they pay for). Set on the client, for all
-- of its projects and people. Every client there now has all three (a month's trial); a client added after starts
-- with none, until they're ticked on its Edit.
alter table public.companies
  add column if not exists call_summaries boolean not null default true,
  add column if not exists call_transcripts boolean not null default true,
  add column if not exists call_recordings boolean not null default true;

-- From now on, off to start with (the clients above keep theirs on).
alter table public.companies
  alter column call_summaries set default false,
  alter column call_transcripts set default false,
  alter column call_recordings set default false;

comment on column public.companies.call_summaries is 'Its people see a call''s AI summary on a lead''s Conversation.';
comment on column public.companies.call_transcripts is 'Its people read a call''s transcript on a lead''s Conversation.';
comment on column public.companies.call_recordings is 'Its people play a call''s recording on a lead''s Conversation.';
