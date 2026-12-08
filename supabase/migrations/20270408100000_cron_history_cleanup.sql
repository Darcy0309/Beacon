-- pg_cron's run history kept short (Supabase's Disk IO check on live, Dec 2026: about 100,000 rows written to
-- cron.job_run_details, never cleared, and pg_cron's own update of it read 20 MiB in two calls). Every scheduled job
-- (reminders every minute, texts every five, the hourly ones) logs two writes a run and nothing ever removed them.
--
--   now                      history older than 7 days removed
--   cron-history-cleanup     every night at 03:30 UTC, the same
--
-- Only where pg_cron is installed. Re-running this file replaces the job rather than adding a second.

do $$
begin
  if to_regclass('cron.job_run_details') is null then
    raise notice 'pg_cron is not installed: nothing to clean';
    return;
  end if;

  delete from cron.job_run_details where end_time < now() - interval '7 days';

  perform cron.unschedule(jobid) from cron.job where jobname = 'cron-history-cleanup';
  perform cron.schedule('cron-history-cleanup', '30 3 * * *',
    $job$delete from cron.job_run_details where end_time < now() - interval '7 days'$job$);
end $$;
