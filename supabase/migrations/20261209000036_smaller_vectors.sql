-- Smaller search vectors, so Adzuna's volume of jobs fits the free plan.
--
-- Vectors go from 768 numbers to 256, stored at half precision (halfvec): about a sixth of the
-- space, for the column and its index. Gemini's embedding model puts the most meaning in the
-- first numbers, so the first 256 of each existing vector are kept rather than re-embedding.
-- Matching compares vectors by cosine distance, which works unchanged on the shorter ones.
-- New embeddings are requested at 256 numbers (GEMINI_EMBED_DIM).
--
-- Undated jobs are now kept 14 days after posting, down from 60.

-- The public view selects o.*, so it has to be rebuilt around the type change (same definition
-- as 20261126000023).
drop view public.opportunities_public;
drop index if exists public.jobs_embedding_idx;

alter table public.opportunities
  alter column embedding type extensions.halfvec(256)
  using extensions.subvector(embedding, 1, 256)::extensions.halfvec(256);

alter table public.profiles
  alter column embedding type extensions.halfvec(256)
  using extensions.subvector(embedding, 1, 256)::extensions.halfvec(256);

create index jobs_embedding_idx on public.opportunities using hnsw (embedding extensions.halfvec_cosine_ops);

create view public.opportunities_public
with (security_invoker = true)
as
select o.*,
  public.opportunity_status(o.closing_date, o.withdrawn) as status,
  (o.closing_date - current_date) as days_left
from public.opportunities o
where o.review_status in ('approved', 'auto_approved')
  and not o.withdrawn
  and o.duplicate_of is null;

create or replace function public.housekeeping()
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
  -- 1. Dead listings: jobs and internships that closed over 30 days ago or were withdrawn over
  --    30 days ago. Without a closing date: jobs go 14 days after posting (Adzuna sends thousands
  --    a day), internships after 60. Matches and evidence for them go too (on delete cascade).
  with dead as (
    delete from public.opportunities o
    where o.type not in ('bursary', 'scholarship', 'learnership', 'apprenticeship')
      and not coalesce(o.is_recurring, false)
      and coalesce(o.review_status, 'approved') in ('approved', 'auto_approved')
      and (
        o.closing_date < current_date - 30
        or (o.withdrawn and coalesce(o.last_seen_at, o.first_seen_at) < now() - interval '30 days')
        or (o.closing_date is null and coalesce(o.posted_at, o.first_seen_at)
            < now() - case when o.type = 'job' then interval '14 days' else interval '60 days' end)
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

