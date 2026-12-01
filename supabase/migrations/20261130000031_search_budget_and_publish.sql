-- 1. Google Search grounding budget: keep the crawler inside Google's free 5,000 searches a
--    month. The limit is 4,500 (a margin for searches Google counts that we don't log), spread
--    evenly over the days left in the month, and never more than Google's 1,500 a day.
-- 2. Bursaries and scholarships from official or registry pages show to users automatically
--    (when nothing is flagged and trust is at least 0.6). Turn off with auto_approve_funding = false.
-- 3. Publish the bursaries and scholarships waiting in review, except the three newest, which
--    stay in the queue for the admin.

insert into public.app_settings (key, value) values
  ('lead_search_monthly_limit', '4500'::jsonb),
  ('auto_approve_funding', 'true'::jsonb)
on conflict (key) do nothing;

create function public.search_budget()
returns table (month_used bigint, today_used bigint, monthly_limit int, allowed_today int)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  local_now timestamp := now() at time zone 'Africa/Johannesburg';
  month_start timestamptz := date_trunc('month', local_now) at time zone 'Africa/Johannesburg';
  day_start timestamptz := date_trunc('day', local_now) at time zone 'Africa/Johannesburg';
  days_left int := (date_trunc('month', local_now) + interval '1 month')::date - local_now::date;
  lim int;
  before_today bigint;
begin
  select coalesce((value #>> '{}')::int, 4500) into lim from public.app_settings where key = 'lead_search_monthly_limit';
  lim := least(coalesce(lim, 4500), 5000);
  select coalesce(sum(l.input_tokens), 0) into month_used
  from public.llm_usage l where l.model = 'google-search-grounding' and l.created_at >= month_start;
  select coalesce(sum(l.input_tokens), 0) into today_used
  from public.llm_usage l where l.model = 'google-search-grounding' and l.created_at >= day_start;
  before_today := month_used - today_used;
  monthly_limit := lim;
  allowed_today := greatest(0, least(
    1500 - today_used,
    floor((lim - before_today)::numeric / greatest(days_left, 1))::int - today_used,
    lim - month_used
  ));
  return next;
end;
$$;

revoke all on function public.search_budget() from public, anon, authenticated;
grant execute on function public.search_budget() to service_role;

update public.opportunities o
set review_status = 'approved',
    review_note = 'Published in bulk by the admin on 2026-11-30.'
from public.sources s
where s.id = o.source_id
  and s.slug <> 'adzuna'
  and o.review_status = 'pending'
  and o.type in ('bursary', 'scholarship')
  and o.verification_status in ('official_verified', 'registry_verified')
  and o.id not in (98192, 98191, 98190);
