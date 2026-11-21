-- Daily crawler health check at 09:00 SAST: emails admins if no crawl finished in 3 days.
select cron.schedule(
  'crawler-health-check',
  '0 7 * * *',
  $$ select public.invoke_edge_function('health-check', '{}'::jsonb); $$
);
