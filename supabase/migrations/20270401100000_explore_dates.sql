-- Lead Explorer by date (Sean, Dec 2026: a client of years renewing for a new project; "we need to add a report at the
-- project level that we can run by date range to show us how many leads or appts were developed during that time and
-- be able to export it… similar to the Lead Explorer section, but have a date range and allow to pull db dev or appt
-- projects").
--
--   lead_explore() criteria  + from, to (YYYY-MM-DD, the business's days) and when:
--                              developed  the lead developed in those days: promoted from its DB dev project (an
--                                         imported one: the day the old system had it developed), else its lead date
--                              set        an appointment set for it in those days (when it was made)
--   Project                  a DB dev project now finds the leads it developed: promoted, they are on the
--                            appointment project, the DB dev project still their source. The options list those
--                            projects too.
--
-- Safe to run more than once.

do $$
declare
  def text;
begin
  -- lead_explore()
  select pg_get_functiondef('public.lead_explore(jsonb, integer, integer)'::regprocedure) into def;
  if position('as d_when' in def) = 0 then
    if position('public.search_patterns(public.search_words(criteria->>''q''))    as pats,' in def) = 0
       or position('and (cardinality(c.projects) = 0 or l.project_id       = any(c.projects))' in def) = 0 then
      raise warning 'explore dates: lead_explore() not as expected; Lead Explorer stays without dates';
    else
      def := replace(def, 'public.search_patterns(public.search_words(criteria->>''q''))    as pats,',
        'case when criteria->>''from'' ~ ''^\d{4}-\d{2}-\d{2}$'' then (criteria->>''from'')::date end as d_from,
      case when criteria->>''to''   ~ ''^\d{4}-\d{2}-\d{2}$'' then (criteria->>''to'')::date end   as d_to,
      case when criteria->>''when'' = ''set'' then ''set'' else ''developed'' end                  as d_when,
      public.search_patterns(public.search_words(criteria->>''q''))    as pats,');
      def := replace(def, 'and (cardinality(c.projects) = 0 or l.project_id       = any(c.projects))',
        'and (cardinality(c.projects) = 0 or l.project_id = any(c.projects) or l.source_project_id = any(c.projects))
       -- Developed, or an appointment set, in the days asked (Dec 2026).
       and (c.d_from is null and c.d_to is null
            or case when c.d_when = ''set''
                    then exists (select 1 from public.appointments a
                                  where a.lead_id = l.id and a.deleted_at is null
                                    and (coalesce(a.appt_create_date, a.created_at) at time zone public.business_tz())::date
                                        between coalesce(c.d_from, ''-infinity''::date) and coalesce(c.d_to, ''infinity''::date))
                    else (coalesce(l.promoted_at, l.lead_date) at time zone public.business_tz())::date
                         between coalesce(c.d_from, ''-infinity''::date) and coalesce(c.d_to, ''infinity''::date) end)');
      execute def;
    end if;
  end if;

  -- lead_explore_options(): the DB dev projects leads were developed on, among the projects.
  select pg_get_functiondef('public.lead_explore_options()'::regprocedure) into def;
  if position('source_project_id' in def) = 0 then
    if position('select l.id, l.sic_code, l.state, l.county, l.result_id, l.project_id, l.agency_id' in def) = 0
       or position('from (select project_id, count(*) as n from l where project_id is not null group by 1) t' in def) = 0 then
      raise warning 'explore dates: lead_explore_options() not as expected; its projects stay the appointment projects';
    else
      def := replace(def, 'select l.id, l.sic_code, l.state, l.county, l.result_id, l.project_id, l.agency_id',
                          'select l.id, l.sic_code, l.state, l.county, l.result_id, l.project_id, l.agency_id, l.source_project_id');
      def := replace(def, 'from (select project_id, count(*) as n from l where project_id is not null group by 1) t',
        'from (select pid as project_id, count(*) as n
                             from (select project_id as pid from l
                                   union all select source_project_id from l where source_project_id is distinct from project_id) x
                            where pid is not null group by 1) t');
      execute def;
    end if;
  end if;
end $$;

notify pgrst, 'reload schema';
