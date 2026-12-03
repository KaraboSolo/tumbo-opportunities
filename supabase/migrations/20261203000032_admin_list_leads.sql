-- Lists of bursaries and scholarships that the admin supplies (research lists, spreadsheets) go in
-- as Tier 4 leads under one discovery-only source. Like every lead they are never shown to users:
-- the lead pipeline finds each one's official page, and only what is read there is published.
-- Duplicates are found in code (same funder, similar title), against published records and leads.
insert into public.sources
  (slug, name, organisation, tier, kind, start_urls, opp_types, fetch_method, crawl_frequency_hours, max_pages_per_run,
   allowed_domains, apply_domains, is_official, discovery_only, terms_status, status, status_reason, enabled, hints)
values
('manual-list', 'Admin lists (leads only)', null, 4, 'html_listing',
  '{}', '{bursary,scholarship}', 'http', 168, 0,
  '{}', '{*}', false, true, 'discovery_only', 'paused',
  'Holds leads imported from lists the admin supplies (crawler/imports). Not crawled.', false,
  '{"notes": "Import with: node dist/import-leads.js imports/<file>.txt"}')
on conflict (slug) do nothing;

-- More bursary listing sites seen in those lists: never official pages.
update public.app_settings
set value = (
  select jsonb_agg(distinct d)
  from (
    select jsonb_array_elements_text(value) as d from public.app_settings where key = 'aggregator_domains'
    union
    select unnest(array['bursaryza.co.za', 'youthscope.co.za', 'bursariesportal.co.za', 'bursariesafrica.co.za',
      'studentbursaries.co.za', 'openbursaries.co.za', 'rbi.ac.za', 'nstf.org.za', 'zabursaries.co.za'])
  ) all_domains
),
updated_at = now()
where key = 'aggregator_domains';
