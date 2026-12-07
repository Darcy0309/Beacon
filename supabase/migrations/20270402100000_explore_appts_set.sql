-- Lead Explorer's count for the days asked (Sean, Dec 2026: "can it tell us the # of leads and/or appts for that period
-- somewhere on the screen so we don't have to add them up on the export?"). Asked by when appointments were set
-- (20270401), the matches are leads, and a lead may have more than one set in those days: the appointments are
-- counted too.
--
--   lead_explore()  + appts_set: the appointments set in the days asked on the leads that match (0 unless asked by
--                     when appointments were set)
--
-- Safe to run more than once. Needs 20270401100000.

do $$
declare
  def text;
begin
  select pg_get_functiondef('public.lead_explore(jsonb, integer, integer)'::regprocedure) into def;
  if position('appts_set' in def) > 0 then
    return;
  end if;
  if position('as d_when' in def) = 0
     or position('select l.id, ins.id as ins_id, l.lead_date, l.state, l.sic_code,' in def) = 0
     or position('''total'',    (select count(*) from m),' in def) = 0 then
    raise warning 'explore appts set: lead_explore() not as expected (run 20270401100000 first); no count of appointments';
    return;
  end if;
  def := replace(def, 'select l.id, ins.id as ins_id, l.lead_date, l.state, l.sic_code,',
    'select l.id, ins.id as ins_id, l.lead_date, l.state, l.sic_code,
           -- Its appointments set in the days asked, when that is what is asked (Dec 2026).
           case when c.d_when = ''set'' and (c.d_from is not null or c.d_to is not null)
                then (select count(*) from public.appointments a
                       where a.lead_id = l.id and a.deleted_at is null
                         and (coalesce(a.appt_create_date, a.created_at) at time zone public.business_tz())::date
                             between coalesce(c.d_from, ''-infinity''::date) and coalesce(c.d_to, ''infinity''::date))
                else 0 end as appts_in,');
  def := replace(def, '''total'',    (select count(*) from m),',
    '''total'',    (select count(*) from m),
    ''appts_set'', (select coalesce(sum(m.appts_in), 0) from m),');
  execute def;
end $$;

notify pgrst, 'reload schema';
