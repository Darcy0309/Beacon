-- The call list, fast however long the list (Dec 2026: Sean, David and Mike got "Something went wrong" on every
-- page for minutes at a time; call_list was the slowest call the app makes, about a second each, up to the
-- statement time limit). With the names' renewal dates, X-dates and carriers read in one pass
-- (20261115100000), the database took the list for a single name and read that pass again for every name on it:
-- 4,000 names, 8 million rows compared, 2.4 seconds for the next two names on a lead sheet. Now each name looks up
-- its own by its id: X-dates and carriers only while a filter asks for them, the renewal date only for the names
-- on the page. Same names, order, counts, filters and columns as before.
--
-- As the local database has it (20261222100000), with only these changes. Safe to run more than once.

CREATE OR REPLACE FUNCTION public.call_list(p_project_id bigint, p_rep bigint DEFAULT NULL::bigint, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0, p_search text DEFAULT NULL::text, p_filtered boolean DEFAULT true)
 RETURNS TABLE(id bigint, company_name text, contact_name text, phone text, city text, state text, result text, call_weight integer, sort_last boolean, date_last_worked timestamp with time zone, renewal_date date, total bigint, renewal_match jsonb)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'extensions'
AS $function$
#variable_conflict use_column
declare
  v_rep     bigint := coalesce(p_rep, public.app_user_id());
  v_words   text[] := public.search_words(p_search);
  v_pats    text[] := public.search_patterns(v_words);
  v_first   text   := public.search_lead_pattern(v_words);
  v_c       jsonb;
  v_renew   boolean;
  v_carrier boolean;
  v_line    text;
begin
  if v_rep is distinct from public.app_user_id() and not public.is_manager() then
    raise exception 'You can only open your own call list' using errcode = '42501';
  end if;
  if coalesce(p_filtered, true) then
    -- Today's only: each morning the list starts again in full.
    select f.criteria into v_c from public.call_list_filters f
     where f.user_id = public.app_user_id() and f.project_id = p_project_id
       and (f.updated_at at time zone public.business_tz())::date = (now() at time zone public.business_tz())::date;
  end if;
  v_renew   := coalesce(v_c ? 'renewal', false);
  v_carrier := coalesce(v_c ? 'carrier', false);
  v_line    := nullif(v_c -> 'renewal' ->> 'line', '');
  -- Each name's own X-dates and carriers, looked up by its id, only while a filter asks for them; its
  -- renewal date and the matching X-date only for the names on the page.
  return query
    with mine as (
      select l as lr, r.name as r_name, r.sort_last as r_sort_last
        from public.leads l
        join public.call_results r on r.id = l.result_id
       where l.project_id = p_project_id
         and l.assigned_user_id = v_rep
         and r.viable and r.callable and (l.call_back_on is null or l.call_back_on <= public.business_today())
         and (v_first is null or (l.search_text like v_first and l.search_text like all (v_pats)))
    ), q as (
      select (m.lr).id as q_id, (m.lr).company_name as q_company, (m.lr).contact_name as q_contact, (m.lr).phone as q_phone,
             (m.lr).city as q_city, (m.lr).state as q_state, m.r_name as q_result, (m.lr).call_weight as q_weight,
             m.r_sort_last as q_sort_last, (m.lr).date_last_worked as q_worked,
             count(*) over () as q_total
        from mine m
        left join lateral (
          select array_agg(v.d) as xdates
            from public.insurance_details i,
                 lateral (values ('ultimate', i.ultimate_xdate), ('pkg', i.pkg_xdate), ('wc', i.wc_xdate), ('auto', i.auto_xdate),
                                 ('health', i.health_xdate), ('personal', i.personal_lines_xdate), ('dental', i.dental_xdate),
                                 ('vision', i.vision_xdate), ('prof', i.prof_liab_xdate), ('do', i.do_xdate), ('eo', i.eo_xdate)) as v(line, d)
           where v_renew and i.lead_id = (m.lr).id
             and v.d is not null and (v_line is null or v.line = v_line)
        ) xd on true
        left join lateral (
          select array_agg(distinct s.k) as keys
            from (select public.carrier_key(a.name) as k
                    from public.agencies a
                   where v_carrier and a.id = (m.lr).agency_id
                  union all
                  select public.carrier_key(x)
                    from public.insurance_details i,
                         unnest(array[i.agency_name, i.pkg_carrier, i.wc_carrier, i.auto_carrier, i.health_carrier, i.dental_provider,
                                      i.vision_provider, i.prof_liab_carrier, i.do_carrier, i.eo_carrier, i.homeowner_carrier,
                                      i.personal_auto_carrier, i.personal_lines_carrier]) as x
                   where v_carrier and i.lead_id = (m.lr).id) s
           where s.k is not null
        ) ck on true
       where (v_c is null or v_c = '{}'::jsonb
              or public.call_list_matches(m.lr, coalesce(xd.xdates, '{}'::date[]), coalesce(ck.keys, '{}'::text[]), v_c))
       order by m.r_sort_last, (m.lr).call_weight, (m.lr).date_last_worked nulls first, (m.lr).id
       limit greatest(least(coalesce(p_limit, 50), 500), 1)
      offset greatest(coalesce(p_offset, 0), 0)
    )
    select q.q_id, q.q_company, q.q_contact, q.q_phone, q.q_city, q.q_state, q.q_result, q.q_weight, q.q_sort_last, q.q_worked,
           (select min(coalesce(i.ultimate_xdate, least(i.pkg_xdate, i.wc_xdate, i.auto_xdate, i.health_xdate, i.dental_xdate,
                                                        i.vision_xdate, i.prof_liab_xdate, i.do_xdate, i.eo_xdate)))
              from public.insurance_details i where i.lead_id = q.q_id),
           q.q_total,
           -- With a renewal window (not excluded): the X-date that put the name in it.
           case when v_renew and not coalesce((v_c -> 'renewal' ->> 'exclude')::boolean, false)
                then public.lead_xdate_in(q.q_id, v_c -> 'renewal') end
      from q
     order by q.q_sort_last, q.q_weight, q.q_worked nulls first, q.q_id;
end $function$;

notify pgrst, 'reload schema';
