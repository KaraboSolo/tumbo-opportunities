-- Addendum: six opportunity types, the source registry, the crawler tables, and
-- computed status. See OPPORTUNITIES_AND_CRAWLER_SPEC.md sections 3, 4, 7 and 13.
-- The existing jobs table becomes opportunities; its rows are kept.

-- ---------------------------------------------------------------------------
-- Source registry
-- ---------------------------------------------------------------------------
create table public.sources (
  id bigint generated always as identity primary key,
  slug text not null unique,
  name text not null,
  organisation text,
  kind text not null check (kind in ('api', 'pdf_circular', 'html_listing', 'html_portal', 'directory')),
  start_urls text[] not null default '{}',
  opp_types text[] not null default '{}',
  fetch_method text not null default 'http' check (fetch_method in ('http', 'playwright')),
  crawl_frequency_hours int not null default 168,
  max_pages_per_run int not null default 30,
  allowed_domains text[] not null default '{}',
  apply_domains text[] not null default '{}', -- empty = same as allowed; '*' = any domain, always reviewed
  is_official boolean not null default true,
  auto_approve boolean not null default false,
  terms_status text not null default 'unchecked' check (terms_status in ('unchecked', 'ok', 'ask_permission', 'manual_only')),
  status text not null default 'active' check (status in ('active', 'paused', 'blocked_login', 'broken')),
  hints jsonb not null default '{}',
  last_crawled_at timestamptz,
  last_success_at timestamptz,
  last_error text,
  enabled boolean not null default true,
  created_at timestamptz not null default now()
);

insert into public.sources (slug, name, organisation, kind, start_urls, opp_types, fetch_method, crawl_frequency_hours, max_pages_per_run, allowed_domains, apply_domains, is_official, status, hints) values
('adzuna', 'Adzuna', null, 'api', '{https://api.adzuna.com/v1/api/jobs/za/search/}', '{job,learnership,internship,apprenticeship}', 'http', 24, 0,
  '{adzuna.co.za,api.adzuna.com}', '{}', false, 'active',
  '{"handled_by": "adzuna-sync", "notes": "Not crawled. The adzuna-sync Edge Function pulls it daily, with extra searches for learnership, internship and apprentice."}'),
('dpsa-psvc', 'DPSA Public Service Vacancy Circular', 'Department of Public Service and Administration', 'pdf_circular', '{https://www.dpsa.gov.za/newsroom/psvc/}', '{job}', 'http', 168, 5,
  '{dpsa.gov.za,gov.za}', '{}', true, 'active',
  '{"handled_by": "ingest-gov-circular", "pdf_link_pattern": "/documents/vacancies/Circular[^\"'']*\\.pdf", "skip_months": [12], "notes": "The crawler only finds new circular PDFs and hands them to the Government vacancies reader (browse-only, never matched)."}'),
('ekurhuleni-erecruitment', 'Ekurhuleni eRecruitment', 'City of Ekurhuleni', 'html_portal', '{https://rems.ekurhuleni.gov.za/eRecruitment/}', '{job,internship}', 'playwright', 48, 40,
  '{rems.ekurhuleni.gov.za,ekurhuleni.gov.za}', '{}', true, 'active',
  '{"notes": "Loads in curl, but Node fetch rejects its TLS chain, so it uses the browser. Municipal posts incl. temporary and EPWP; applications online only."}'),
('sayouth', 'SAYouth.mobi', null, 'html_portal', '{https://sayouth.mobi}', '{learnership,internship,job,apprenticeship}', 'playwright', 48, 20,
  '{sayouth.mobi}', '{}', true, 'active',
  '{"notes": "Home page says the full experience needs registration. If listings need a login, the crawler marks it blocked_login. Partner route is a business conversation."}'),
('yes4youth', 'Youth Employment Service (YES)', 'Youth Employment Service', 'html_listing', '{https://www.yes4youth.co.za}', '{internship}', 'http', 72, 10,
  '{yes4youth.co.za}', '{}', true, 'blocked_login',
  '{"notes": "Checked 2026-11-10: no public listings. Placements are only in the logged-in portal (portal.yes4youth.co.za/login). Not logged in."}'),
('eskom-careers', 'Eskom careers portal', 'Eskom', 'html_portal', '{https://eskomcareers.ci.hr/?controller=Page&name=jobsearch,https://eskomcareers.ci.hr/?controller=Page&name=bursaries}', '{job,apprenticeship,bursary,internship}', 'playwright', 48, 60,
  '{eskomcareers.ci.hr}', '{}', true, 'active',
  '{"link_patterns": ["controller=Listings&method=view&listingid="], "notes": "Listings are rendered by JavaScript; detail pages use listingid."}'),
('transnet-talent', 'Transnet Talent Portal', 'Transnet', 'html_portal', '{https://transnettalentportal.csod.com/ux/ats/careersite/1/home,https://www.transnet.net/YouthDevelopmentProgrammes}', '{job,apprenticeship,learnership,internship}', 'playwright', 48, 60,
  '{transnettalentportal.csod.com,transnet.net}', '{}', true, 'active',
  '{"link_patterns": ["/careersite/1/home/requisition/"], "notes": "Cornerstone portal, heavy JavaScript; requisition detail pages. Youth Development Programmes page links the bursary form."}'),
('transnet-bursary', 'Transnet bursary portal', 'Transnet', 'html_portal', '{https://bursaryconnect.transnet.net}', '{bursary}', 'playwright', 168, 20,
  '{bursaryconnect.transnet.net,transnet.net}', '{}', true, 'active',
  '{"notes": "Timed out from a South African test connection on 2026-11-10. Annual cycle, usually closes around October."}'),
('sasol-careers', 'Sasol careers', 'Sasol', 'html_portal', '{https://www.sasol.com/careers/learnerships,https://www.sasol.com/careers/graduates,https://www.sasolbursaries.com/welcome/,https://jobs.sasol.com/}', '{apprenticeship,bursary,internship,job,learnership}', 'playwright', 72, 60,
  '{sasol.com,sasolbursaries.com}', '{}', true, 'active',
  '{"notes": "careers.sasol.com does not resolve (checked 2026-11-10); start URLs corrected from www.sasol.com/careers."}'),
('merseta', 'merSETA', 'merSETA', 'html_listing', '{https://www.merseta.org.za}', '{learnership,apprenticeship,bursary}', 'http', 168, 30,
  '{merseta.org.za}', '{}', true, 'active',
  '{"notes": "Timed out from a South African test connection on 2026-11-10."}'),
('mict-seta', 'MICT SETA', 'MICT SETA', 'html_listing', '{https://www.mict.org.za}', '{learnership,internship,bursary}', 'http', 168, 30,
  '{mict.org.za}', '{}', true, 'active',
  '{"notes": "Served a bot-verification page on 2026-11-10. The crawler does not try to get past it; it marks the source broken."}'),
('services-seta', 'Services SETA', 'Services SETA', 'html_listing', '{https://www.servicesseta.org.za}', '{learnership,internship,bursary}', 'http', 168, 30,
  '{servicesseta.org.za}', '{}', true, 'active',
  '{"notes": "TLS handshake failed from a South African test connection on 2026-11-10. Also find the official Learner Portal link."}'),
('dhet-setalinks', 'DHET SETA directory', 'Department of Higher Education and Training', 'directory', '{https://www.dhet.gov.za/SitePages/SETAlinks.aspx}', '{}', 'http', 720, 2,
  '{dhet.gov.za}', '{}', true, 'active',
  '{"notes": "Not an opportunity source. Produces SETA suggestions for the admin page."}'),
('nyda', 'NYDA', 'National Youth Development Agency', 'html_listing', '{https://www.nyda.gov.za/Opportunities.html}', '{bursary,learnership,internship,job,scholarship}', 'http', 168, 10,
  '{nyda.gov.za}', '{*}', true, 'active',
  '{"mode": "listing_page", "notes": "Opportunities page lists other organisations'' openings as short links (tinyurl). Extracted from the listing itself; short links are resolved; items always go to review."}');

-- ---------------------------------------------------------------------------
-- jobs -> opportunities
-- ---------------------------------------------------------------------------
alter table public.jobs rename to opportunities;
alter table public.opportunities rename column adzuna_id to source_key;
alter table public.opportunities rename column company to organisation;
alter table public.opportunities rename column redirect_url to apply_url;
alter table public.opportunities drop constraint jobs_adzuna_id_key;
drop index public.jobs_content_hash_key;

alter table public.opportunities
  add column type text not null default 'job'
    check (type in ('job', 'learnership', 'internship', 'apprenticeship', 'bursary', 'scholarship')),
  add column source_id bigint references public.sources (id),
  add column source_name text,
  add column requirements_text text,
  add column work_mode text not null default 'unknown' check (work_mode in ('onsite', 'hybrid', 'remote', 'unknown')),
  add column stipend_text text,
  add column funding_text text,
  add column work_back_obligation text,
  add column reference_number text,
  add column opens_date date,
  add column closing_date date,
  add column closing_date_text text,
  add column intake_year int,
  add column eligibility jsonb not null default '{}',
  add column how_to_apply text,
  add column apply_email text,
  add column source_url text,
  add column mentions_fee boolean not null default false,
  add column extraction_confidence numeric,
  add column extraction_notes text,
  add column review_status text not null default 'pending'
    check (review_status in ('pending', 'approved', 'rejected', 'auto_approved')),
  add column review_note text,
  add column withdrawn boolean not null default false,
  add column page_hash text,
  add column last_seen_at timestamptz,
  add column last_checked_at timestamptz,
  add column duplicate_of bigint references public.opportunities (id) on delete set null,
  add column reopened_from bigint references public.opportunities (id) on delete set null;

-- Existing rows all came from Adzuna. Salaries become monthly ZAR (Adzuna reports annual).
update public.opportunities set
  source_id = (select id from public.sources where slug = 'adzuna'),
  source_name = 'Adzuna',
  source_url = apply_url,
  salary_min = round(salary_min / 12),
  salary_max = round(salary_max / 12),
  review_status = 'auto_approved',
  last_seen_at = first_seen_at,
  last_checked_at = first_seen_at;
alter table public.opportunities alter column source_id set not null;

create unique index opportunities_source_key_idx on public.opportunities (source_id, source_key);
create index opportunities_content_hash_idx on public.opportunities (content_hash);
create index opportunities_type_idx on public.opportunities (type);
create index opportunities_closing_date_idx on public.opportunities (closing_date);
create index opportunities_review_status_idx on public.opportunities (review_status);

-- Browser roles read opportunities only through my_matches (RLS "read matched") and the search function.
grant select (
  type, organisation, apply_url, source_url, source_name, stipend_text, funding_text, work_back_obligation,
  closing_date, closing_date_text, intake_year, how_to_apply, apply_email, reference_number, last_checked_at,
  work_mode, withdrawn, review_status, duplicate_of
) on public.opportunities to authenticated;

-- ---------------------------------------------------------------------------
-- Computed status (never stored). Only reviewed, not withdrawn, not duplicate rows.
-- ---------------------------------------------------------------------------
create function public.opportunity_status(p_closing date, p_withdrawn boolean)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when p_withdrawn then 'withdrawn'
    when p_closing is null then 'unknown'
    when p_closing < current_date then 'expired'
    when p_closing <= current_date + 14 then 'closing_soon'
    else 'open'
  end;
$$;
grant execute on function public.opportunity_status(date, boolean) to authenticated;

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
-- Used by security-definer functions only; no browser grants.

-- ---------------------------------------------------------------------------
-- Crawler bookkeeping
-- ---------------------------------------------------------------------------
create table public.crawl_runs (
  id bigint generated always as identity primary key,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  trigger text not null default 'schedule',
  sources_attempted int not null default 0,
  pages_fetched int not null default 0,
  extractions int not null default 0,
  inserted int not null default 0,
  updated int not null default 0,
  flagged int not null default 0,
  errors jsonb not null default '[]'
);

create table public.crawl_log (
  id bigint generated always as identity primary key,
  run_id bigint references public.crawl_runs (id) on delete cascade,
  source_id bigint references public.sources (id) on delete cascade,
  url text,
  event text not null,
  detail jsonb,
  created_at timestamptz not null default now()
);
create index crawl_log_run_idx on public.crawl_log (run_id);
create index crawl_log_event_idx on public.crawl_log (event, created_at desc);

create table public.extraction_cache (
  url_hash text primary key,
  url text not null,
  page_hash text not null,
  result jsonb not null,
  model text,
  created_at timestamptz not null default now()
);

-- SETA suggestions from the DHET directory (prompt C).
create table public.source_suggestions (
  id bigint generated always as identity primary key,
  name text not null,
  abbreviation text,
  website text,
  status text not null default 'new' check (status in ('new', 'added', 'dismissed')),
  created_at timestamptz not null default now(),
  unique (website)
);

alter table public.sources enable row level security;
alter table public.crawl_runs enable row level security;
alter table public.crawl_log enable row level security;
alter table public.extraction_cache enable row level security;
alter table public.source_suggestions enable row level security;
-- No browser policies: admins read through admin_* functions, the crawler writes through ingest-opportunities.

-- ---------------------------------------------------------------------------
-- Matches: expired items can be matched (marked closed), never emailed.
-- Profiles: computed eligibility facts, guardian consent, sensitive-data consent.
-- ---------------------------------------------------------------------------
alter table public.matches add column closed boolean not null default false;

alter table public.profiles
  add column match_facts jsonb not null default '{}',
  add column guardian_consent_at timestamptz,
  add column guardian_name text,
  add column guardian_contact text,
  add column sensitive_consent_at timestamptz;
grant select (match_facts, guardian_consent_at, guardian_name, guardian_contact, sensitive_consent_at)
  on public.profiles to authenticated;

-- ---------------------------------------------------------------------------
-- my_matches: now with type, status and per-type details. Still no score.
-- ---------------------------------------------------------------------------
drop view public.my_matches;
create view public.my_matches
with (security_invoker = true)
as
select
  m.id,
  m.reason,
  m.viewed_at,
  m.created_at,
  o.type,
  o.title,
  o.organisation,
  o.location_display,
  o.salary_min as salary_min_monthly,
  o.salary_max as salary_max_monthly,
  o.salary_is_predicted,
  o.stipend_text,
  o.funding_text,
  o.work_back_obligation,
  o.contract_type,
  o.contract_time,
  o.apply_url,
  o.apply_email,
  o.how_to_apply,
  o.source_url,
  o.source_name,
  o.last_checked_at,
  o.closing_date,
  o.closing_date_text,
  o.intake_year,
  o.posted_at,
  public.opportunity_status(o.closing_date, o.withdrawn) as status,
  (o.closing_date - current_date) as days_left
from public.matches m
join public.opportunities o on o.id = m.job_id
where m.user_id = (select auth.uid())
  and o.review_status in ('approved', 'auto_approved')
  and o.duplicate_of is null;
grant select on public.my_matches to authenticated;

-- ---------------------------------------------------------------------------
-- Adzuna ingest (replaces ingest_jobs)
-- ---------------------------------------------------------------------------
drop function public.ingest_jobs(jsonb);
create function public.ingest_adzuna(p_jobs jsonb)
returns int
language sql
security definer
set search_path = ''
as $$
  with src as (select id from public.sources where slug = 'adzuna'),
  ins as (
    insert into public.opportunities (
      type, source_id, source_name, source_key, title, organisation, description, location_display, province, city,
      area_path, salary_min, salary_max, salary_is_predicted, contract_type, contract_time, category_tag,
      category_label, apply_url, source_url, posted_at, content_hash, review_status, last_seen_at, last_checked_at
    )
    select
      r.type, (select id from src), 'Adzuna', r.source_key, r.title, r.organisation, r.description, r.location_display,
      r.province, r.city, r.area_path, r.salary_min, r.salary_max, coalesce(r.salary_is_predicted, false),
      r.contract_type, r.contract_time, r.category_tag, r.category_label, r.apply_url, r.apply_url, r.posted_at,
      r.content_hash, 'auto_approved', now(), now()
    from jsonb_to_recordset(p_jobs) as r (
      type text, source_key text, title text, organisation text, description text, location_display text,
      province text, city text, area_path text, salary_min numeric, salary_max numeric, salary_is_predicted boolean,
      contract_type text, contract_time text, category_tag text, category_label text, apply_url text,
      posted_at timestamptz, content_hash text
    )
    -- Near-duplicate guard within Adzuna: same title + organisation + location.
    where not exists (
      select 1 from public.opportunities o where o.source_id = (select id from src) and o.content_hash = r.content_hash
    )
    on conflict (source_id, source_key) do update set last_seen_at = now()
    returning (xmax = 0) as inserted
  )
  select count(*) filter (where inserted)::int from ins;
$$;
revoke all on function public.ingest_adzuna(jsonb) from public, anon, authenticated;
grant execute on function public.ingest_adzuna(jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- Matching candidates (replaces candidate_jobs). Hard filters by type, then
-- vector similarity. Open items first; expired ones capped per type.
-- match_facts keys: age, education_rank, aggregate_percent, marks{subject:pct},
-- study_level, citizenship, unemployed, income_per_year (only if shared).
-- ---------------------------------------------------------------------------
drop function public.candidate_jobs(uuid, int, boolean);

create function public.education_rank(p text)
returns int
language sql
immutable
set search_path = ''
as $$
  select case p
    when 'grade_9' then 1 when 'grade_10' then 2 when 'grade_11' then 3 when 'matric' then 4
    when 'nqf5' then 5 when 'nqf6' then 6 when 'diploma' then 6 when 'degree' then 7
    when 'honours' then 8 when 'masters' then 9 when 'phd' then 10 else null end;
$$;

create function public.candidate_opportunities(p_user_id uuid, p_limit int default 40, p_only_new boolean default false)
returns table (
  id bigint,
  type text,
  title text,
  organisation text,
  location_display text,
  province text,
  salary_min numeric,
  salary_max numeric,
  salary_is_predicted boolean,
  stipend_text text,
  funding_text text,
  contract_type text,
  contract_time text,
  category_label text,
  description text,
  requirements_text text,
  eligibility jsonb,
  closing_date date,
  status text,
  posted_at timestamptz,
  distance double precision
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  p public.profiles%rowtype;
  prefs jsonb;
  facts jsonb;
  provinces text[];
  cities text[];
  remote_ok boolean;
  min_salary numeric;
  types text[];
  time_types text[];
  contract_types text[];
  opp_types text[];
  u_age int;
  u_edu int;
  u_agg numeric;
  u_study text;
  u_citizen text;
  u_unemployed boolean;
  u_income numeric;
begin
  select * into p from public.profiles where profiles.id = p_user_id;
  if p.id is null or p.embedding is null then
    return;
  end if;

  prefs := coalesce(p.preferences, '{}'::jsonb);
  facts := coalesce(p.match_facts, '{}'::jsonb);
  provinces := array(select lower(jsonb_array_elements_text(coalesce(prefs -> 'provinces', '[]'))));
  cities := array(select lower(jsonb_array_elements_text(coalesce(prefs -> 'cities', '[]'))));
  remote_ok := coalesce((prefs ->> 'remote_ok')::boolean, false);
  min_salary := nullif(prefs ->> 'min_salary_zar', '')::numeric;
  types := array(select jsonb_array_elements_text(coalesce(prefs -> 'job_types', '[]')));
  time_types := array(select t from unnest(types) t where t in ('full_time', 'part_time'));
  contract_types := array(select t from unnest(types) t where t in ('permanent', 'contract'));
  opp_types := array(select jsonb_array_elements_text(coalesce(prefs -> 'opportunity_types',
    '["job","learnership","internship","apprenticeship","bursary","scholarship"]')));
  u_age := nullif(facts ->> 'age', '')::int;
  u_edu := nullif(facts ->> 'education_rank', '')::int;
  u_agg := nullif(facts ->> 'aggregate_percent', '')::numeric;
  u_study := facts ->> 'study_level';
  u_citizen := facts ->> 'citizenship';
  u_unemployed := (facts ->> 'unemployed')::boolean;
  u_income := nullif(facts ->> 'income_per_year', '')::numeric;

  return query
  with base as (
    select o.*, (o.embedding operator(extensions.<=>) p.embedding)::double precision as dist
    from public.opportunities_public o
    where o.embedding is not null
      and o.type = any (opp_types)
      and o.status <> 'withdrawn'
      -- Items without a closing date (mostly Adzuna) go stale after 30 days.
      and (o.closing_date is not null or o.posted_at is null or o.posted_at > now() - interval '30 days')
      and (not p_only_new or o.first_seen_at > coalesce(p.last_matched_at, '-infinity'::timestamptz))
      -- Location: preferred province or city, remote, or the opportunity is not place-bound (bursaries).
      and (
        (cardinality(provinces) = 0 and cardinality(cities) = 0)
        or o.type in ('bursary', 'scholarship')
        or lower(o.province) = any (provinces)
        or exists (select 1 from unnest(cities) c where lower(coalesce(o.area_path, o.city, o.location_display, '')) like '%' || c || '%')
        or (remote_ok and (o.work_mode = 'remote' or o.title ~* '\m(remote|work from home|wfh)\M'))
        or (o.province is null and o.location_display is null)
      )
      -- Eligibility province list, when stated.
      and (not (o.eligibility ? 'provinces') or cardinality(provinces) = 0
           or exists (select 1 from jsonb_array_elements_text(o.eligibility -> 'provinces') ep where lower(ep) = any (provinces)))
      -- Jobs: salary floor (stated monthly amounts only) and job type.
      and (o.type <> 'job' or min_salary is null or o.salary_max is null or o.salary_is_predicted or o.salary_max >= min_salary)
      and (o.type <> 'job' or cardinality(time_types) = 0 or o.contract_time is null or o.contract_time = any (time_types))
      and (o.type <> 'job' or cardinality(contract_types) = 0 or o.contract_type is null or o.contract_type = any (contract_types))
      -- Learnerships, internships, apprenticeships: age, citizenship, unemployed, education.
      and (o.type not in ('learnership', 'internship', 'apprenticeship') or (
        (u_age is null or nullif(o.eligibility ->> 'min_age', '') is null or u_age >= (o.eligibility ->> 'min_age')::int)
        and (u_age is null or nullif(o.eligibility ->> 'max_age', '') is null or u_age <= (o.eligibility ->> 'max_age')::int)
        and (u_citizen is null or coalesce(o.eligibility ->> 'citizenship', 'any') = 'any'
             or (o.eligibility ->> 'citizenship' = 'sa_citizen' and u_citizen = 'sa_citizen')
             or (o.eligibility ->> 'citizenship' = 'sa_citizen_or_pr' and u_citizen in ('sa_citizen', 'permanent_resident')))
        and (u_unemployed is null or not coalesce((o.eligibility ->> 'must_be_unemployed')::boolean, false) or u_unemployed)
        and (u_edu is null or public.education_rank(o.eligibility ->> 'min_education') is null
             or public.education_rank(o.eligibility ->> 'min_education') <= u_edu)
      ))
      -- Bursaries and scholarships: study level, marks, income (only if shared).
      and (o.type not in ('bursary', 'scholarship') or (
        (u_study is null or not (o.eligibility ? 'study_level') or jsonb_array_length(o.eligibility -> 'study_level') = 0
         or (o.eligibility -> 'study_level') ? u_study)
        and (u_agg is null or nullif(o.eligibility ->> 'min_aggregate_percent', '') is null
             or u_agg >= (o.eligibility ->> 'min_aggregate_percent')::numeric)
        and (not (facts ? 'marks') or not (o.eligibility ? 'subjects_required') or not exists (
          select 1 from jsonb_array_elements(o.eligibility -> 'subjects_required') sr
          where nullif(sr ->> 'min_percent', '') is not null
            and (facts -> 'marks') ? (sr ->> 'subject')
            and ((facts -> 'marks' ->> (sr ->> 'subject'))::numeric < (sr ->> 'min_percent')::numeric)
        ))
        and (u_income is null or nullif(o.eligibility ->> 'household_income_max_zar_per_year', '') is null
             or u_income <= (o.eligibility ->> 'household_income_max_zar_per_year')::numeric)
      ))
      and not exists (select 1 from public.matches m where m.user_id = p_user_id and m.job_id = o.id)
  ),
  ranked as (
    select b.*, row_number() over (partition by b.type, (b.status = 'expired') order by b.dist) as rn
    from base b
  )
  select r.id, r.type, r.title, r.organisation, r.location_display, r.province, r.salary_min, r.salary_max,
    r.salary_is_predicted, r.stipend_text, r.funding_text, r.contract_type, r.contract_time, r.category_label,
    r.description, r.requirements_text, r.eligibility, r.closing_date, r.status, r.posted_at, r.dist
  from ranked r
  where r.status <> 'expired' or r.rn <= 3
  order by (r.status = 'expired'), r.dist
  limit p_limit;
end;
$$;
revoke all on function public.candidate_opportunities(uuid, int, boolean) from public, anon, authenticated;
grant execute on function public.candidate_opportunities(uuid, int, boolean) to service_role;

create or replace function public.users_due_for_matching(p_exclude uuid[] default '{}')
returns table (user_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id
  from public.profiles p
  where p.onboarding_status = 'matched'
    and p.embedding is not null
    and not (p.id = any (p_exclude))
    and exists (
      select 1 from public.opportunities_public o
      where o.embedding is not null
        and o.first_seen_at > coalesce(p.last_matched_at, '-infinity'::timestamptz)
    )
  order by p.last_matched_at nulls first;
$$;

-- ---------------------------------------------------------------------------
-- Explore search (replaces search_jobs): types, status, ordering by status.
-- ---------------------------------------------------------------------------
drop function public.search_jobs(text, text, text, boolean, int, int);
create function public.search_opportunities(
  p_query text default '',
  p_types text[] default null,
  p_province text default null,
  p_job_type text default null,
  p_remote boolean default false,
  p_include_closed boolean default false,
  p_limit int default 20,
  p_offset int default 0
)
returns table (
  id bigint,
  type text,
  title text,
  organisation text,
  location_display text,
  salary_min_monthly numeric,
  salary_max_monthly numeric,
  salary_is_predicted boolean,
  stipend_text text,
  funding_text text,
  contract_type text,
  contract_time text,
  category_label text,
  apply_url text,
  how_to_apply text,
  source_url text,
  source_name text,
  last_checked_at timestamptz,
  closing_date date,
  status text,
  days_left int,
  posted_at timestamptz,
  snippet text,
  is_match boolean,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  words text;
  tsq tsquery;
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  select string_agg(w || ':*', ' & ')
  into words
  from unnest(regexp_split_to_array(
    lower(regexp_replace(coalesce(p_query, ''), '[^[:alnum:][:space:]]', ' ', 'g')), '\s+'
  )) as w
  where length(w) > 0;
  if words is not null then
    tsq := to_tsquery('english', words);
  end if;

  return query
  select
    o.id, o.type, o.title, o.organisation, o.location_display, o.salary_min, o.salary_max, o.salary_is_predicted,
    o.stipend_text, o.funding_text, o.contract_type, o.contract_time, o.category_label, o.apply_url, o.how_to_apply,
    o.source_url, o.source_name, o.last_checked_at, o.closing_date, o.status, o.days_left, o.posted_at,
    left(o.description, 220),
    exists (select 1 from public.matches m where m.user_id = uid and m.job_id = o.id),
    count(*) over ()
  from public.opportunities_public o
  where (o.closing_date is not null or o.posted_at is null or o.posted_at > now() - interval '30 days')
    and (p_include_closed or o.status <> 'expired')
    and (tsq is null or o.search @@ tsq)
    and (p_types is null or cardinality(p_types) = 0 or o.type = any (p_types))
    and (p_province is null or o.province = p_province)
    and (
      p_job_type is null
      or (p_job_type in ('full_time', 'part_time') and o.contract_time = p_job_type)
      or (p_job_type in ('permanent', 'contract') and o.contract_type = p_job_type)
    )
    and (not p_remote or o.work_mode = 'remote' or o.title ~* '\m(remote|work from home|wfh)\M' or o.location_display ~* 'remote')
  order by
    case o.status when 'closing_soon' then 0 when 'open' then 0 when 'unknown' then 1 else 2 end,
    case when tsq is null then 0 else ts_rank(o.search, tsq) end desc,
    case when o.status in ('open', 'closing_soon') then o.closing_date end asc nulls last,
    case when o.status = 'expired' then o.closing_date end desc nulls last,
    o.posted_at desc nulls last
  limit least(greatest(p_limit, 1), 50)
  offset greatest(p_offset, 0);
end;
$$;
revoke all on function public.search_opportunities(text, text[], text, text, boolean, boolean, int, int) from public, anon;
grant execute on function public.search_opportunities(text, text[], text, text, boolean, boolean, int, int) to authenticated;

-- ---------------------------------------------------------------------------
-- DPSA amendments for the Government section
-- ---------------------------------------------------------------------------
alter table public.gov_vacancies add column withdrawn boolean not null default false;
alter table public.gov_circulars add column source_url text;
grant select (source_url) on public.gov_circulars to authenticated;

create table public.gov_amendments (
  id bigint generated always as identity primary key,
  circular_id bigint not null references public.gov_circulars (id) on delete cascade,
  kind text not null check (kind in ('withdrawn', 'closing_date_extended', 'correction', 'other')),
  department text,
  reference_number text,
  new_closing_date date,
  original_circular_number text,
  text text,
  applied_to bigint[] not null default '{}',
  status text not null default 'unmatched' check (status in ('applied', 'unmatched', 'dismissed')),
  created_at timestamptz not null default now()
);
alter table public.gov_amendments enable row level security;

drop function public.search_gov_vacancies(text, text, text, text, int, int, text, boolean, boolean, int, boolean, text, int, int);
create function public.search_gov_vacancies(
  p_query text default '',
  p_department text default null,
  p_province text default null,
  p_sector text default null,
  p_level_min int default null,
  p_level_max int default null,
  p_qualification text default null,
  p_entry_level boolean default false,
  p_online_only boolean default false,
  p_closing_within_days int default null,
  p_include_closed boolean default false,
  p_sort text default 'closing_soon',
  p_limit int default 20,
  p_offset int default 0
)
returns table (
  id bigint,
  post_number text,
  title text,
  department text,
  sector text,
  province text,
  centres jsonb,
  num_posts int,
  salary_min numeric,
  salary_max numeric,
  salary_level int,
  all_inclusive boolean,
  employment_type text,
  closing_date date,
  reference_numbers text[],
  application_methods text[],
  withdrawn boolean,
  total_count bigint
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  words text;
  tsq tsquery;
begin
  select string_agg(w || ':*', ' & ')
  into words
  from unnest(regexp_split_to_array(
    lower(regexp_replace(coalesce(p_query, ''), '[^[:alnum:][:space:]/]', ' ', 'g')), '\s+'
  )) as w
  where length(w) > 0;
  if words is not null then
    tsq := to_tsquery('english', replace(words, '/', ' & '));
  end if;

  return query
  select
    v.id, v.post_number, v.title, v.department, v.sector, v.province, v.centres, v.num_posts,
    v.salary_min, v.salary_max, v.salary_level, v.all_inclusive, v.employment_type, v.closing_date,
    v.reference_numbers, v.application_methods, v.withdrawn,
    count(*) over ()
  from public.gov_vacancies v
  where (tsq is null or v.search @@ tsq)
    and (p_include_closed or ((v.closing_date is null or v.closing_date >= current_date) and not v.withdrawn))
    and (p_department is null or v.department = p_department)
    and (p_province is null or v.province = p_province)
    and (p_sector is null or v.sector = p_sector)
    and (p_level_min is null or v.salary_level >= p_level_min)
    and (p_level_max is null or v.salary_level <= p_level_max)
    and (p_qualification is null or v.qualification_level = p_qualification)
    and (not p_entry_level or coalesce(v.min_years_experience, 99) = 0)
    and (not p_online_only or 'online' = any (v.application_methods))
    and (p_closing_within_days is null or v.closing_date between current_date and current_date + p_closing_within_days)
  order by
    -- Open posts first, then closed and withdrawn (most recently closed first).
    (v.withdrawn or v.closing_date < current_date),
    case when p_sort = 'relevance' and tsq is not null then ts_rank(v.search, tsq) end desc nulls last,
    case when p_sort = 'closing_soon' and not (v.withdrawn or v.closing_date < current_date) then v.closing_date end asc nulls last,
    case when v.withdrawn or v.closing_date < current_date then v.closing_date end desc nulls last,
    case when p_sort = 'salary_high' then v.salary_max end desc nulls last,
    case when p_sort = 'salary_low' then v.salary_min end asc nulls last,
    case when p_sort = 'title' then v.title end asc,
    case when p_sort = 'newest' then v.circular_id end desc,
    v.post_seq asc
  limit least(greatest(p_limit, 1), 50)
  offset greatest(p_offset, 0);
end;
$$;
revoke all on function public.search_gov_vacancies(text, text, text, text, int, int, text, boolean, boolean, int, boolean, text, int, int) from public, anon;
grant execute on function public.search_gov_vacancies(text, text, text, text, int, int, text, boolean, boolean, int, boolean, text, int, int) to authenticated;

-- ---------------------------------------------------------------------------
-- Admins: the admins table, or app_metadata.role = 'admin' (addendum section 3).
-- ---------------------------------------------------------------------------
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.admins where user_id = auth.uid())
    or coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'admin';
$$;

-- Admin overview and daily counts now read opportunities.
create or replace function public.admin_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  result jsonb;
begin
  perform public.require_admin();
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

create or replace function public.admin_daily(p_days int default 14)
returns table (day date, signups bigint, matches bigint, jobs bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.require_admin();
  return query
  select d::date,
    (select count(*) from public.profiles p where p.created_at::date = d::date),
    (select count(*) from public.matches m where m.created_at::date = d::date),
    (select count(*) from public.opportunities j where j.first_seen_at::date = d::date)
  from generate_series(current_date - (p_days - 1), current_date, interval '1 day') d
  order by 1;
end;
$$;

-- ---------------------------------------------------------------------------
-- Admin: review queue, sources, crawl log, suggestions, fee warnings, amendments
-- ---------------------------------------------------------------------------
create function public.admin_review_queue(p_status text default 'pending', p_limit int default 50)
returns setof jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.require_admin();
  return query
  select to_jsonb(o) - 'embedding' - 'search' || jsonb_build_object(
    'source_slug', s.slug, 'source_auto_approve', s.auto_approve,
    'status', public.opportunity_status(o.closing_date, o.withdrawn))
  from public.opportunities o join public.sources s on s.id = o.source_id
  where o.review_status = p_status and s.slug <> 'adzuna'
  order by o.first_seen_at desc
  limit least(p_limit, 200);
end;
$$;

create function public.admin_sources()
returns table (source jsonb, opportunities bigint, pending bigint, last_run_events jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.require_admin();
  return query
  select to_jsonb(s),
    (select count(*) from public.opportunities o where o.source_id = s.id),
    (select count(*) from public.opportunities o where o.source_id = s.id and o.review_status = 'pending'),
    (select coalesce(jsonb_object_agg(event, n), '{}') from (
      select l.event, count(*) n from public.crawl_log l
      where l.source_id = s.id and l.run_id = (select max(run_id) from public.crawl_log where source_id = s.id)
      group by l.event) e)
  from public.sources s
  order by s.id;
end;
$$;

create function public.admin_crawl_runs(p_limit int default 20)
returns setof public.crawl_runs
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.require_admin();
  return query select * from public.crawl_runs order by started_at desc limit least(p_limit, 100);
end;
$$;

create function public.admin_crawl_log(p_run_id bigint default null, p_events text[] default null, p_limit int default 200)
returns table (id bigint, run_id bigint, source_slug text, url text, event text, detail jsonb, created_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.require_admin();
  return query
  select l.id, l.run_id, s.slug, l.url, l.event, l.detail, l.created_at
  from public.crawl_log l left join public.sources s on s.id = l.source_id
  where (p_run_id is null or l.run_id = p_run_id)
    and (p_events is null or l.event = any (p_events))
  order by l.created_at desc
  limit least(p_limit, 1000);
end;
$$;

create function public.admin_suggestions()
returns setof public.source_suggestions
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.require_admin();
  return query select * from public.source_suggestions where status = 'new' order by name;
end;
$$;

create function public.admin_amendments()
returns table (amendment jsonb, circular_number int, year int)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.require_admin();
  return query
  select to_jsonb(a), c.circular_number, c.year
  from public.gov_amendments a join public.gov_circulars c on c.id = a.circular_id
  order by a.created_at desc limit 200;
end;
$$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'admin_review_queue(text, int)', 'admin_sources()', 'admin_crawl_runs(int)', 'admin_crawl_log(bigint, text[], int)',
    'admin_suggestions()', 'admin_amendments()'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end;
$$;
