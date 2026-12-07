-- Each person's calls recorded and transcribed, or not (Sean, Dec 2026: "How can we turn recordings & transcripts
-- on/off for users? Default should be always on, but Mike and I need the ability to turn admin users on/off").
--
--   users.record_calls   true (default): with Settings › Call Recording's "Record every call" on, their calls are
--                        recorded as they are answered, and transcribed; false: not recorded unless they press
--                        Record, and never transcribed
--
-- Set by an administrator on the user's Edit; nobody else may change it, their own included.
--
-- Safe to run more than once.

alter table public.users add column if not exists record_calls boolean not null default true;
-- The users table grants its columns one by one.
grant select, insert, update (record_calls) on public.users to authenticated;

-- Only an administrator changes it (the guard on users' protected columns).
do $$
declare
  def text;
begin
  select pg_get_functiondef('public.tg_users_guard_protected_columns'::regproc) into def;
  if position('record_calls' in def) > 0 then
    return;
  end if;
  if position('old.must_change_password, old.project_scope)' in def) = 0
     or position('new.must_change_password, new.project_scope)' in def) = 0 then
    raise warning 'user record calls: tg_users_guard_protected_columns() not as expected; anyone may change their own';
    return;
  end if;
  def := replace(def, 'new.must_change_password, new.project_scope)', 'new.must_change_password, new.project_scope, new.record_calls)');
  def := replace(def, 'old.must_change_password, old.project_scope)', 'old.must_change_password, old.project_scope, old.record_calls)');
  execute def;
end $$;

notify pgrst, 'reload schema';
