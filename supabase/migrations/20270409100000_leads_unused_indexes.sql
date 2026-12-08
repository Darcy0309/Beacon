-- Fewer indexes on leads (live's Disk IO, Dec 2026). Every name written (an import, a call, names shared out among
-- reps) writes to each of leads' indexes too; these three earn nothing for it (live's use, 25 Aug to 8 Dec 2026):
--
--   leads_newest         the same index as leads_lead_date_idx (lead_date desc nulls last, id desc, not deleted),
--                        made twice (20261120 and 20270107); the search's newest-first walk uses either
--   leads_state_idx      read 3 times
--   leads_status_id_idx  read 9 times
--
-- Kept: the partial ones that look unused (leads_matched_from, leads_call_back_on) cost almost nothing to keep up,
-- as only names they cover are written to them.
--
-- Safe to run more than once.

drop index if exists public.leads_newest;
drop index if exists public.leads_state_idx;
drop index if exists public.leads_status_id_idx;
