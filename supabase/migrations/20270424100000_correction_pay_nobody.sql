-- Lead-Corrected pay when nobody developed the lead (Sean, Dec 2026: "add that function so appt managers will get the
-- assigned lead pay for that project on corrections"). A lead with no developer on record, corrected with "Nobody:
-- not a lead we developed", paid its corrector nothing (there was no one's lead pay to move). Now the corrector is
-- paid the project's lead rate, taken from nobody; once a lead, as before.
--
-- Changed where it says so, in record_call_result() as it is now. Safe to run more than once.

do $$
declare
  def text;
  anchor text := E'    if v_dev is not null and v_dev <> v_me and not exists (';
begin
  for def in select pg_get_functiondef(p.oid) from pg_proc p where p.proname = 'record_call_result' and p.pronamespace = 'public'::regnamespace loop
    if position('Nobody developed it (Dec 2026)' in def) > 0 then
      continue;
    end if;
    if position(anchor in def) = 0 then
      raise warning 'correction pay: record_call_result is not as expected; left as it is';
      continue;
    end if;
    execute replace(def, anchor,
         E'    -- Nobody developed it (Dec 2026): its corrector is paid the project''s lead rate, taken from nobody; once a lead.\n'
      || E'    if v_dev is null and not exists (\n'
      || E'         select 1 from public.pay_events pe\n'
      || E'          where pe.lead_id = l.id and pe.kind = ''corrected'' and not pe.is_chargeback\n'
      || E'            and not exists (select 1 from public.pay_events x where x.reverses_id = pe.id)) then\n'
      || E'      select pr.lead_rate into v_amt from public.projects pr where pr.id = coalesce(l.source_project_id, l.project_id);\n'
      || E'      v_amt := coalesce(v_amt, 0);\n'
      || E'      if v_amt > 0 then\n'
      || E'        insert into public.pay_events (user_id, project_id, lead_id, call_record_id, kind, amount, note, created_by)\n'
      || E'        values (v_me, p.id, l.id, v_call, ''corrected'', v_amt, ''Lead corrected, not one we developed'', v_me);\n'
      || E'        v_pay := v_pay || jsonb_build_array(jsonb_build_object(''user_id'', v_me, ''kind'', ''corrected'', ''amount'', v_amt));\n'
      || E'      end if;\n'
      || E'    end if;\n'
      || anchor);
    raise notice 'correction pay: a lead nobody developed now pays its corrector the lead rate';
  end loop;
end $$;

notify pgrst, 'reload schema';
