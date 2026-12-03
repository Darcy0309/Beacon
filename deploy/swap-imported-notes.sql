-- Lighthouse, LIVE: the notes that came in the wrong way round from the old system's template (Sean, Dec 2026):
-- NotesClient went to the internal notes and NotesDMC to the client notes. This puts them right on the projects of ONE
-- client, named on the line marked CLIENT below.
--
--   A lead worked since its import is LEFT ALONE: its internal notes have a manager's own call notes in them by now,
--   which the client must not see, or someone has changed them. Those are listed at the end, to be fixed by hand.
--   "Other numbers: …" and "Other contact: …" lines, which the import itself writes, stay internal.
--   Every lead's notes as they were are kept in notes_swapped, and a lead there is never swapped a second time.
--
-- ONLY for leads imported from the old system's template (its NotesDMC and NotesClient columns). On a list that had a
-- "Notes" column the notes are right already, and this would hide them from the client.
-- Run it once the update is live (an import before then still comes in the wrong way round) and BEFORE importing that
-- client anything new, whose notes will be right. Run it whole in the Supabase SQL editor: all of it happens, or none.

begin;

create table if not exists public.notes_swapped (
  lead_id        bigint primary key references public.leads(id) on delete cascade,
  client_note    text,
  internal_notes text,
  swapped_at     timestamptz not null default now()
);
-- A backup: for the database's own roles alone.
alter table public.notes_swapped enable row level security;
revoke all on public.notes_swapped from anon, authenticated;

drop table if exists pg_temp.swap_leads;
create temp table swap_leads as
select l.id, l.company_name, p.name as project, l.client_note, n.notes as internal_notes,
       -- Worked or changed since it came in (15 minutes for the import itself).
       exists (select 1 from public.call_records c where c.lead_id = l.id and c.call_date > l.import_date + interval '15 minutes')
       or exists (select 1 from public.activity_log a where a.entity = 'lead' and a.entity_id = l.id and a.action in ('lead.notes', 'lead.update', 'lead.call')
                                                        and a.created_at > l.import_date)
       or exists (select 1 from public.appointments a where a.lead_id = l.id and a.created_at > l.import_date + interval '15 minutes') as worked
  from public.leads l
  join public.projects p on p.id = l.project_id
  join public.companies co on co.id = p.company_id
  left join public.lead_notes n on n.lead_id = l.id
 where co.name = 'Elliott Insurance Group - KS'                                                    -- <<< CLIENT
   and l.deleted_at is null and l.import_date is not null
   and (nullif(btrim(l.client_note), '') is not null or nullif(btrim(n.notes), '') is not null)
   and not exists (select 1 from public.notes_swapped s where s.lead_id = l.id);

insert into public.notes_swapped (lead_id, client_note, internal_notes)
select id, client_note, internal_notes from swap_leads where not worked;

update public.leads l set client_note = nullif(btrim(regexp_replace(coalesce(s.internal_notes, ''), '(^|\n)Other (numbers|contact): [^\n]*', '', 'g')), '')
  from swap_leads s where s.id = l.id and not s.worked;

insert into public.lead_notes (lead_id, notes)
select s.id, nullif(concat_ws(E'\n', nullif(btrim(s.client_note), ''),
         (select string_agg(m.line, E'\n') from regexp_split_to_table(coalesce(s.internal_notes, ''), '\n') as m(line) where m.line ~ '^Other (numbers|contact): ')), '')
  from swap_leads s where not s.worked
on conflict (lead_id) do update set notes = excluded.notes;

commit;

-- What was done, then each lead left for someone to look at.
select 'Swapped' as what, count(*)::text as lead, null::text as project, null::text as address from swap_leads where not worked
union all
select 'Left alone, worked since', company_name, project, '/leads/' || id from swap_leads where worked;
