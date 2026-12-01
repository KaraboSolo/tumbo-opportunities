-- Phase 3: leads and verification (Tier 4). Additive only.

-- Triage output kept on the lead (never the third party's text).
alter table public.leads
  add column search_queries text[] not null default '{}',
  add column scam_signals text[] not null default '{}',
  add column confidence numeric,
  add column note text;
create index leads_due_idx on public.leads (status, last_checked_at);

-- Official pages found by resolving a lead are stored under this source. It is never crawled on its own.
insert into public.sources
  (slug, name, organisation, tier, kind, start_urls, opp_types, fetch_method, crawl_frequency_hours, max_pages_per_run,
   allowed_domains, apply_domains, is_official, discovery_only, terms_status, status, status_reason, enabled, hints)
values
('lead-resolved', 'Official page (found via a lead)', null, 1, 'html_listing',
  '{}', '{bursary,scholarship}', 'http', 168, 0,
  '{*}', '{*}', true, false, 'unchecked', 'paused',
  'Holds opportunities extracted from official pages that a Tier 4 lead pointed to. Not crawled directly.', false,
  '{"notes": "Written by the lead pipeline only."}');

-- Tier 4 discovery: where each site lists its items. Only titles, links and claimed dates are kept.
update public.sources set enabled = true, max_pages_per_run = 40, crawl_frequency_hours = 72,
  hints = '{"feeds": ["https://www.studentroom.co.za/category/bursaries/feed/", "https://www.studentroom.co.za/category/bursaries/feed/?paged=2", "https://www.studentroom.co.za/category/bursaries/feed/?paged=3"], "notes": "WordPress. Bursary category RSS (10 items a page). The scholarships category feed is empty. The sitemap mixes jobs and learnerships, so it is not used."}'::jsonb
where slug = 'studentroom';

update public.sources set enabled = true, max_pages_per_run = 40, crawl_frequency_hours = 72,
  hints = '{"sitemaps": ["https://allbursaries.co.za/sitemap.xml"], "lead_url_pattern": "^https://allbursaries\\.co\\.za/(accounting|agriculture|computer-science|education-teaching|engineering|finance|general|government|medical|postgraduate|universities|tvet-colleges)/[^/]+$", "notes": "No RSS. The sitemap lists one page per bursary under a category path. Each page links to the funder (Apply on official site)."}'::jsonb
where slug = 'allbursaries';

-- Domains that are never accepted as official (aggregators, social media, file sharing).
insert into public.app_settings (key, value)
values ('aggregator_domains', '["studentroom.co.za", "allbursaries.co.za", "zabursaries.co.za", "careerdrive.co.za", "scholarshipsads.com", "scholarshiptab.com", "opportunitiesforafricans.com", "opportunitydesk.org", "scholars4dev.com", "bursaries-portal.co.za", "bursaries.co.za", "southafricaportal.com", "graduates24.com", "puffandpass.co.za", "nasiispani.com", "careerportal.co.za", "afterschool.co.za", "studysa.co.za", "facebook.com", "x.com", "twitter.com", "instagram.com", "linkedin.com", "youtube.com", "tiktok.com", "whatsapp.com", "wa.me", "t.me", "drive.google.com", "docs.google.com", "dropbox.com", "wetransfer.com", "bit.ly", "tinyurl.com"]'::jsonb)
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- Admin reads
-- ---------------------------------------------------------------------------
create function public.admin_leads(p_status text default null, p_limit int default 300)
returns table (lead jsonb, source_slug text, opportunity_title text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform public.require_admin();
  return query
  select to_jsonb(l), s.slug, o.title
  from public.leads l
  join public.sources s on s.id = l.source_id
  left join public.opportunities o on o.id = l.opportunity_id
  where p_status is null or l.status = p_status
  order by l.first_seen_at desc
  limit least(p_limit, 1000);
end;
$$;

create function public.admin_lead_stats()
returns table (source_slug text, status text, leads bigint, lead_accuracy numeric)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform public.require_admin();
  return query
  select s.slug, l.status, count(*), s.lead_accuracy
  from public.leads l join public.sources s on s.id = l.source_id
  group by s.slug, l.status, s.lead_accuracy
  order by s.slug, l.status;
end;
$$;

create function public.admin_conflicts(p_limit int default 200)
returns table (evidence jsonb, opportunity_id bigint, title text, organisation text, closing_date date, intake_year int,
               official_url text, trust_score numeric)
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform public.require_admin();
  return query
  select to_jsonb(e), o.id, o.title, o.organisation, o.closing_date, o.intake_year, o.official_url, o.trust_score
  from public.opportunity_evidence e join public.opportunities o on o.id = e.opportunity_id
  where e.conflicts <> '{}'::jsonb
  order by e.fetched_at desc
  limit least(p_limit, 1000);
end;
$$;

create function public.admin_organisations()
returns setof public.organisations
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform public.require_admin();
  return query select * from public.organisations order by name;
end;
$$;

revoke all on function public.admin_leads(text, int), public.admin_lead_stats(), public.admin_conflicts(int),
  public.admin_organisations() from public, anon;
grant execute on function public.admin_leads(text, int), public.admin_lead_stats(), public.admin_conflicts(int),
  public.admin_organisations() to authenticated;
