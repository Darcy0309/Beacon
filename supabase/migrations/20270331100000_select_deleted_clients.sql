-- A deleted client off the Signature Select report (Sean, Dec 2026: a row with a dash for its name, $450, above
-- Elliott Insurance; "There's a deleted client for Elliott Ins in the deleted records section that has to be it").
-- select_charges() counted every client's terms, deleted ones too; it now leaves out a client that has been deleted,
-- as the renewal reminders already do. Put back from Deleted records, its charges count again.
--
-- Safe to run more than once.

do $$
declare
  def text;
begin
  select pg_get_functiondef('public.select_charges'::regproc) into def;
  if position('c.id = t.company_id and c.deleted_at is null' in def) > 0 then
    return;
  end if;
  if position('join public.companies c on c.id = t.company_id' in def) = 0 then
    raise warning 'select deleted clients: select_charges() not as expected; a deleted client''s charges still count';
    return;
  end if;
  execute replace(def, 'join public.companies c on c.id = t.company_id',
                       'join public.companies c on c.id = t.company_id and c.deleted_at is null');
end $$;

notify pgrst, 'reload schema';
