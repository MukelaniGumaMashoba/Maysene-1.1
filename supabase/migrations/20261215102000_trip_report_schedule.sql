-- ============================================================================
-- Trip reports: nightly summary refresh
-- ----------------------------------------------------------------------------
-- Runs at 00:05 Africa/Johannesburg (22:05 UTC) and rebuilds daily summary
-- rows up to yesterday. Today's data is computed live by get_trip_report_daily.
-- ============================================================================

do $do$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (select 1 from cron.job where jobname = 'refresh-trip-report-daily') then
      perform cron.unschedule('refresh-trip-report-daily');
    end if;

    perform cron.schedule(
      'refresh-trip-report-daily',
      '5 22 * * *',
      'select public.refresh_trip_report_daily();'
    );

    raise notice 'Scheduled refresh-trip-report-daily at 00:05 SAST (22:05 UTC)';
  else
    raise notice 'pg_cron is not installed. Enable it and schedule: select public.refresh_trip_report_daily();';
  end if;
exception when others then
  raise notice 'pg_cron schedule skipped: %', sqlerrm;
end $do$;
