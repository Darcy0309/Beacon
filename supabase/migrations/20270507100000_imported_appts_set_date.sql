-- Imported appointments dated by when the old system set them, not the day they were imported (Sean, Dec 2026:
-- Projects' Appointments Set "is showing the appts for when I loaded the project"). An appointment the import dated
-- with its own day (its set date is the lead's import date to the instant) takes the old system's appointment set
-- date (QA_DATE_APPT, kept on the lead as a day), else the set date the import kept on the lead, else the day the
-- lead was developed (QA_DATE_DBDV): at noon in Arizona, as the import dates a day. One with none of those keeps
-- the import's day. Safe to run twice: one put right no longer matches its import date.
update public.appointments a
   set appt_create_date = coalesce(
         ((l.qa_date_appt at time zone 'UTC')::date + time '19:00') at time zone 'UTC',
         l.appt_created_date,
         ((l.qa_date_dbdv at time zone 'UTC')::date + time '19:00') at time zone 'UTC')
  from public.leads l
 where l.id = a.lead_id
   and l.import_date is not null
   and a.appt_create_date = l.import_date
   and coalesce(l.qa_date_appt, l.appt_created_date, l.qa_date_dbdv) is not null
   and l.appt_created_date is distinct from l.import_date;

