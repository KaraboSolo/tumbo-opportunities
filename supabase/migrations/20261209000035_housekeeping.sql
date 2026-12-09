-- Housekeeping: keep the database small enough for the free plan.
--
-- A nightly job deletes data nobody needs any more: dead listings, old logs and finished work
-- queues. Postgres reuses the freed space, so the database stays around the size of what's live
-- instead of growing every day. admin_storage_report() shows the size in the admin dashboard.
--
-- What is never deleted:
--   * anything on someone's slip or with an application pack (their work stays)
--   * bursaries, scholarships, learnerships and apprenticeships, and anything marked recurring.
--     These come back each year, and the old row is how a reopened programme is recognised.
--   * listings waiting for review or rejected by review, so the crawler doesn't add them again
--   * profiles, matches for live listings, settings, sources, organisations and prices

create function public.housekeeping()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  n_opps int; n_crawl_log int; n_runs int; n_cache int; n_rate int; n_verif int;
  n_notif int; n_llm int; n_chunks int; n_gov int; n_cron int;
begin
  -- 1. Dead listings: jobs and internships that closed over 30 days ago, were withdrawn over
  --    30 days ago, or (with no closing date) were posted over 60 days ago. Search already hides
  --    undated ones after 30 days. Matches and evidence for them go too (on delete cascade).
  with dead as (
    delete from public.opportunities o
    where o.type not in ('bursary', 'scholarship', 'learnership', 'apprenticeship')
      and not coalesce(o.is_recurring, false)
      and coalesce(o.review_status, 'approved') in ('approved', 'auto_approved')
      and (
        o.closing_date < current_date - 30
        or (o.withdrawn and coalesce(o.last_seen_at, o.first_seen_at) < now() - interval '30 days')
        or (o.closing_date is null and coalesce(o.posted_at, o.first_seen_at) < now() - interval '60 days')
      )
      and not exists (select 1 from public.slip_items s where s.opportunity_id = o.id)
      and not exists (select 1 from public.application_packs a where a.opportunity_id = o.id)
    returning 1
  )
  select count(*) into n_opps from dead;

  -- 2. Logs and finished work.
  delete from public.crawl_log where created_at < now() - interval '30 days';
  get diagnostics n_crawl_log = row_count;

  delete from public.crawl_runs where started_at < now() - interval '90 days';
  get diagnostics n_runs = row_count;
  delete from public.ingest_runs where started_at < now() - interval '90 days';

  -- Saved page extractions: an unchanged page older than this is read again (one AI call).
  delete from public.extraction_cache where created_at < now() - interval '90 days';
  get diagnostics n_cache = row_count;

  -- Rate limits look back a day at most.
  delete from public.rate_limit_events where created_at < now() - interval '7 days';
  get diagnostics n_rate = row_count;

  delete from public.email_verifications where created_at < now() - interval '30 days';
  get diagnostics n_verif = row_count;

  delete from public.notification_log where created_at < now() - interval '180 days';
  get diagnostics n_notif = row_count;

  -- AI costs are reported by month, so keep a little over a year.
  delete from public.llm_usage where created_at < now() - interval '400 days';
  get diagnostics n_llm = row_count;

  -- 3. Government circulars: the work queue of a finished circular, and posts closed 60+ days ago.
  delete from public.gov_ingest_chunks k
  using public.gov_circulars c
  where c.id = k.circular_id and c.status = 'ready' and c.processed_at < now() - interval '30 days';
  get diagnostics n_chunks = row_count;

  delete from public.gov_vacancies where closing_date < current_date - 60;
  get diagnostics n_gov = row_count;

  -- 4. Scheduled-job history.
  delete from cron.job_run_details where end_time < now() - interval '7 days';
  get diagnostics n_cron = row_count;

  return jsonb_build_object(
    'listings', n_opps, 'crawl_log', n_crawl_log, 'crawl_runs', n_runs, 'extraction_cache', n_cache,
    'rate_limit_events', n_rate, 'email_verifications', n_verif, 'notification_log', n_notif,
    'llm_usage', n_llm, 'gov_chunks', n_chunks, 'gov_vacancies', n_gov, 'cron_history', n_cron,
    'database_mb', round(pg_database_size(current_database()) / 1048576.0)
  );
end;
$$;

revoke all on function public.housekeeping() from public, anon, authenticated;

-- Every night at 02:45 UTC, before the Adzuna sync at 03:30.
select cron.schedule('housekeeping', '45 2 * * *', $$ select public.housekeeping(); $$);

-- ---------------------------------------------------------------------------
-- Size report for the admin dashboard.
-- ---------------------------------------------------------------------------
create function public.admin_storage_report()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.require_admin();
  return jsonb_build_object(
    'database_mb', round(pg_database_size(current_database()) / 1048576.0),
    'limit_mb', 500,
    'tables', (select coalesce(jsonb_agg(t order by t.mb desc), '[]') from (
      select c.relname as name, round(pg_total_relation_size(c.oid) / 1048576.0, 1) as mb
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      where c.relkind = 'r' and n.nspname in ('public', 'auth', 'storage', 'cron', 'net')
      order by pg_total_relation_size(c.oid) desc
      limit 8) t)
  );
end;
$$;

revoke all on function public.admin_storage_report() from public, anon;
grant execute on function public.admin_storage_report() to authenticated;
