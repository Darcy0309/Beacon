-- Longer client notes (Sean, Dec 2026: the old system's NotesClient comes in as the client notes, and can be years of
-- them). A result that sends the client the lead sheet is saved with the notes on file, refused over 2,000 characters:
-- 10,000 now, as the app's own limit (CLIENT_NOTE_MAX).
--
-- Changed where it says so, in the function as it is now. Safe to run more than once.

do $$
declare
  def text;
begin
  for def in select pg_get_functiondef(p.oid) from pg_proc p where p.proname = 'record_call_result' and p.pronamespace = 'public'::regnamespace loop
    if position('coalesce(p_client_note, '''')) > 10000' in def) > 0 then
      continue;
    end if;
    if position('coalesce(p_client_note, '''')) > 2000' in def) = 0 then
      raise warning 'client notes: record_call_result is not as expected; its limit is left as it is';
      continue;
    end if;
    execute replace(replace(def, 'coalesce(p_client_note, '''')) > 2000', 'coalesce(p_client_note, '''')) > 10000'),
      'Keep the note for the client under 2,000 characters', 'Keep the note for the client under 10,000 characters');
  end loop;
end $$;

notify pgrst, 'reload schema';
