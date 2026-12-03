-- The import review (Sean, Dec 2026: "an import review/report that might help during this migration period… the #
-- of carriers that weren't recognized… if it could kick it out as an export… Same with the names left off, missed,
-- etc… kind of a quick import audit"): what each import left out and why, kept with its batch to open later.
--
--   report   { carriers: [{text, n}], results: [{text, n}], people: [{text, n}], notSaved: [{text, n}],
--              leftOff: [{company, phone, city, state, why, where}], noDate: [{company, phone, said}], blank: n }
--
-- Read and written as the batch is (managers and administrators). Safe to run more than once.

alter table public.import_batches add column if not exists report jsonb;
