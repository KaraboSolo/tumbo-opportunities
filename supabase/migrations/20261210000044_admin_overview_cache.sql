-- The admin Overview counted the opportunities table (40k rows, 175 MB) six times per load and ran
-- past the 8 s limit for signed-in users. Build it every 10 minutes in the background instead, like
-- the home feed, and have admin_overview() return the saved copy.

create or replace function public.admin_overview_build()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  result jsonb;
begin
  select jsonb_build_object(
    'users', jsonb_build_object(
      'total', (select count(*) from public.profiles),
      'matched', (select count(*) from public.profiles where onboarding_status = 'matched'),
      'onboarding', (select count(*) from public.profiles where onboarding_status in ('new', 'cv_uploaded', 'profile_ready')),
      'errors', (select count(*) from public.profiles where onboarding_status = 'error'),
      'new_7d', (select count(*) from public.profiles where created_at > now() - interval '7 days'),
      'email_confirmed', (select count(*) from public.profiles where contact_email_verified_at is not null),
      'paused', (select count(*) from public.profiles where notifications_paused)
    ),
    'jobs', jsonb_build_object(
      'total', (select count(*) from public.opportunities),
      'active', (select count(*) from public.opportunities_public
                 where status in ('open', 'closing_soon') or (status = 'unknown' and posted_at > now() - interval '30 days')),
      'added_24h', (select count(*) from public.opportunities where first_seen_at > now() - interval '24 hours'),
      'unembedded', (select count(*) from public.opportunities where embedding is null),
      'pending_review', (select count(*) from public.opportunities where review_status = 'pending'),
      'last_sync', (select max(started_at) from public.ingest_runs),
      'last_crawl', (select max(started_at) from public.crawl_runs),
      'api_calls_today', (select coalesce(sum(api_calls), 0) from public.ingest_runs where started_at >= current_date),
      'by_type', (select coalesce(jsonb_object_agg(type, n), '{}') from (
        select type, count(*) n from public.opportunities_public group by type) t)
    ),
    'matches', jsonb_build_object(
      'total', (select count(*) from public.matches),
      'last_7d', (select count(*) from public.matches where created_at > now() - interval '7 days'),
      'viewed', (select count(*) from public.matches where viewed_at is not null)
    ),
    'emails', jsonb_build_object(
      'sent_7d', (select count(*) from public.notification_log where status = 'sent' and created_at > now() - interval '7 days'),
      'failed_7d', (select count(*) from public.notification_log where status = 'failed' and created_at > now() - interval '7 days')
    ),
    'llm', jsonb_build_object(
      'calls_7d', (select count(*) from public.llm_usage where created_at > now() - interval '7 days'),
      'input_tokens_7d', (select coalesce(sum(input_tokens), 0) from public.llm_usage where created_at > now() - interval '7 days'),
      'output_tokens_7d', (select coalesce(sum(output_tokens), 0) from public.llm_usage where created_at > now() - interval '7 days')
    ),
    'government', jsonb_build_object(
      'enabled', public.setting_enabled('gov_vacancies_enabled'),
      'open_posts', (select count(*) from public.gov_vacancies v join public.gov_circulars c on c.id = v.circular_id
                     where c.status = 'ready' and c.published and not v.withdrawn
                       and (v.closing_date is null or v.closing_date >= current_date))
    )
  ) into result;
  return result;
end;
$$;
revoke all on function public.admin_overview_build() from public, anon, authenticated;

create table if not exists public.admin_overview_cache (
  id int primary key default 1 check (id = 1),
  data jsonb not null,
  refreshed_at timestamptz not null default now()
);
alter table public.admin_overview_cache enable row level security; -- no policies: only definer functions read it

create or replace function public.refresh_admin_overview()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.admin_overview_cache (id, data, refreshed_at)
  values (1, public.admin_overview_build(), now())
  on conflict (id) do update set data = excluded.data, refreshed_at = excluded.refreshed_at;
end;
$$;
revoke all on function public.refresh_admin_overview() from public, anon, authenticated;

create or replace function public.admin_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  c record;
begin
  perform public.require_admin();
  select data, refreshed_at into c from public.admin_overview_cache where id = 1;
  if c.data is null then
    return public.admin_overview_build();
  end if;
  return c.data || jsonb_build_object('refreshed_at', c.refreshed_at);
end;
$$;

-- The 14-day chart: one grouped pass per table instead of a count per day.
create index if not exists opportunities_first_seen_idx on public.opportunities (first_seen_at);

create or replace function public.admin_daily(p_days int default 14)
returns table (day date, signups bigint, matches bigint, jobs bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  since date := current_date - (p_days - 1);
begin
  perform public.require_admin();
  return query
  with d as (select g::date as day from generate_series(since, current_date, interval '1 day') g),
  s as (select (created_at at time zone 'Africa/Johannesburg')::date as day, count(*) n from public.profiles
        where created_at >= since - interval '1 day' group by 1),
  m as (select (created_at at time zone 'Africa/Johannesburg')::date as day, count(*) n from public.matches
        where created_at >= since - interval '1 day' group by 1),
  j as (select (first_seen_at at time zone 'Africa/Johannesburg')::date as day, count(*) n from public.opportunities
        where first_seen_at >= since - interval '1 day' group by 1)
  select d.day, coalesce(s.n, 0), coalesce(m.n, 0), coalesce(j.n, 0)
  from d left join s using (day) left join m using (day) left join j using (day)
  order by 1;
end;
$$;

select public.refresh_admin_overview();
select cron.schedule('refresh-admin-overview', '*/10 * * * *', $$ select public.refresh_admin_overview(); $$);
