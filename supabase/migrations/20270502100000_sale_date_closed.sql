-- A sale's Date Closed (Sean, Dec 2026: "they all show being sold today. Can we add a 'Date Closed' field that agents
-- can put in when they update sales? A lot of them will wait for several months after the sales are actually made
-- to update us … I'd want them to put in the dates to accurately show the yearly graph").
--
--   appointments.sold_on, appointment_updates.closed_on   the day the sale was made, as the client says
--   update_appointment_status(…, p_closed_on)             takes it with Sold Account (today when not given; not ahead of today)
--   client_sales()                                         the Sale Pipeline dates a sale by it (else, as before, by
--                                                          the day it was entered)
--
-- Safe to run again.

alter table public.appointments add column if not exists sold_on date;
alter table public.appointment_updates add column if not exists closed_on date;

do $$
declare
  def text;
  a text;
begin
  -- update_appointment_status(): one more argument, the date closed.
  if to_regprocedure('public.update_appointment_status(bigint,text,text,numeric,jsonb,date)') is null then
    select pg_get_functiondef('public.update_appointment_status(bigint,text,text,numeric,jsonb)'::regprocedure) into def;
    if position('p_sold_lines jsonb DEFAULT NULL::jsonb)' in def) = 0
       or position('written_premium = case when p_status = ''sold'' then v_total else null end' in def) = 0
       or position('sold_lines, total_premium, created_by)' in def) = 0
       or position('case when p_status = ''sold'' then v_lines end, v_total, v_me.id)' in def) = 0
       or position('''Total premium $'' || to_char(v_total, ''FM999,999,999,990.00'') end,' in def) = 0
       or position('  v_prev := public.appointment_update_status(' in def) = 0 then
      raise warning 'date closed: update_appointment_status() not as expected; not changed';
    else
      def := replace(def, 'p_sold_lines jsonb DEFAULT NULL::jsonb)', 'p_sold_lines jsonb DEFAULT NULL::jsonb, p_closed_on date DEFAULT NULL::date)');
      -- The day closed: today when not given, not ahead of today, nor before 2000. Today is the client's own (their
      -- computer's), which late in the evening can be the business's tomorrow: a day's leeway.
      def := replace(def, '  v_prev := public.appointment_update_status(',
        E'  if p_status = ''sold'' and p_closed_on is not null\n'
        || E'     and (p_closed_on > (now() at time zone public.business_tz())::date + 1 or p_closed_on < date ''2000-01-01'') then\n'
        || E'    raise exception ''The date closed can''''t be after today'' using errcode = ''22023'';\n'
        || E'  end if;\n\n'
        || '  v_prev := public.appointment_update_status(');
      def := replace(def, 'written_premium = case when p_status = ''sold'' then v_total else null end',
        'written_premium = case when p_status = ''sold'' then v_total else null end,'
        || E'\n    sold_on = case when p_status = ''sold'' then coalesce(p_closed_on, (now() at time zone public.business_tz())::date) end');
      def := replace(def, 'sold_lines, total_premium, created_by)', 'sold_lines, total_premium, closed_on, created_by)');
      def := replace(def, 'case when p_status = ''sold'' then v_lines end, v_total, v_me.id)',
        'case when p_status = ''sold'' then v_lines end, v_total,'
        || E'\n    case when p_status = ''sold'' then coalesce(p_closed_on, (now() at time zone public.business_tz())::date) end, v_me.id)');
      def := replace(def, '''Total premium $'' || to_char(v_total, ''FM999,999,999,990.00'') end,',
        '''Total premium $'' || to_char(v_total, ''FM999,999,999,990.00'') end,'
        || E'\n        case when p_status = ''sold'' then ''Closed '' || to_char(coalesce(p_closed_on, (now() at time zone public.business_tz())::date), ''FMMM/FMDD/YYYY'') end,');
      execute def;
      drop function public.update_appointment_status(bigint, text, text, numeric, jsonb);
    end if;
  end if;

  -- client_sales(): a sale on the day it closed.
  select pg_get_functiondef('public.client_sales(bigint,bigint)'::regprocedure) into def;
  a := '(ap.client_result_at at time zone z.tz)::date as at';
  if position('ap.sold_on' in def) = 0 then
    if position(a in def) = 0 then
      raise warning 'date closed: client_sales() not as expected; the pipeline still dates a sale by when it was entered';
    else
      execute replace(def, a, 'coalesce(ap.sold_on, (ap.client_result_at at time zone z.tz)::date) as at');
    end if;
  end if;
end $$;

revoke all on function public.update_appointment_status(bigint, text, text, numeric, jsonb, date) from public, anon;
grant execute on function public.update_appointment_status(bigint, text, text, numeric, jsonb, date) to authenticated;
