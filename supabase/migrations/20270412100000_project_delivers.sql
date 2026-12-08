-- What a project's delivery emails get (Sean, Dec 2026: "Is there a way to set a project to pick what emails the client
-- gets from QA (leads & appts or just leads or appts)? Most of Mike's clients don't like to get the lead emails and only
-- the appointments"): leads and appointments ('both', as until now), leads only, or appointments only. Its producers
-- each choose for themselves in Project Info (producers[].gets, in the jsonb: no column).
--
-- Safe to run more than once.

alter table public.projects add column if not exists delivers text not null default 'both';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'projects_delivers_check') then
    alter table public.projects add constraint projects_delivers_check check (delivers in ('both', 'leads', 'appointments'));
  end if;
end $$;

notify pgrst, 'reload schema';
