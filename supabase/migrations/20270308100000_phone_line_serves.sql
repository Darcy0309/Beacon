-- A local line's other area code (Sean, Nov 2026: caller IDs by the project's area code). Where Twilio had no number
-- left in an area code, the line was bought in the overlay that shares its map (470 for 770, 929 for 917): `serves`
-- is the area code it calls for besides its own, so Auto picks it for a project there. Its own area code first.
--
-- Safe to run more than once.

alter table public.phone_lines add column if not exists serves text check (serves ~ '^[2-9][0-9]{2}$');
create index if not exists phone_lines_serves on public.phone_lines (serves) where kind = 'local' and serves is not null;
