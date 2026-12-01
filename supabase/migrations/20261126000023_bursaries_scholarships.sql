-- Verified bursaries and scholarships (CLAUDE_CODE_PROMPT_BURSARIES_SCHOLARSHIPS_FULL.md, phase 1).
-- Additive only: new nullable columns, new admin-only tables, seeds. Existing job rows and the
-- job flow are not changed. Verification rules apply only to bursary and scholarship rows.

-- ---------------------------------------------------------------------------
-- sources: tiers and discovery-only sources
-- ---------------------------------------------------------------------------
alter table public.sources
  add column tier int check (tier in (1, 2, 4)),
  add column discovery_only boolean not null default false,
  add column status_reason text,
  add column lead_accuracy numeric;

alter table public.sources drop constraint sources_kind_check;
alter table public.sources add constraint sources_kind_check
  check (kind in ('api', 'pdf_circular', 'html_listing', 'html_portal', 'directory', 'database', 'catalogue', 'pdf'));
alter table public.sources drop constraint sources_terms_status_check;
alter table public.sources add constraint sources_terms_status_check
  check (terms_status in ('unchecked', 'ok', 'ask_permission', 'manual_only', 'discovery_only'));

-- ---------------------------------------------------------------------------
-- opportunities: bursary and scholarship fields (all nullable)
-- ---------------------------------------------------------------------------
alter table public.opportunities
  add column coverage text[] not null default '{}',
  add column other_costs_text text,
  add column is_international boolean,
  add column host_country text,
  add column host_institution text,
  add column degree_level text check (degree_level in
    ('undergraduate', 'postgraduate_diploma', 'honours', 'masters', 'phd', 'postdoc', 'research_visit', 'tvet', 'other')),
  add column field_of_study_text text,
  add column requires_admission_offer boolean,
  add column language_requirements text,
  add column typical_window_text text,
  add column is_recurring boolean,
  add column official_url text,
  add column verification_status text check (verification_status in
    ('official_verified', 'registry_verified', 'unverified', 'conflict')),
  add column trust_score numeric,
  add column last_verified_at timestamptz;

create index opportunities_degree_level_idx on public.opportunities (degree_level);
create index opportunities_host_country_idx on public.opportunities (host_country);

grant select (
  coverage, other_costs_text, is_international, host_country, host_institution, degree_level, field_of_study_text,
  requires_admission_offer, language_requirements, typical_window_text, is_recurring, official_url,
  verification_status, last_verified_at
) on public.opportunities to authenticated;

-- Rebuild the public view so it carries the new columns (status stays computed, never stored).
drop view public.opportunities_public;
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

-- ---------------------------------------------------------------------------
-- New tables
-- ---------------------------------------------------------------------------
create table public.organisations (
  id bigint generated always as identity primary key,
  name text not null unique,
  aliases text[] not null default '{}',
  org_type text not null default 'other'
    check (org_type in ('employer', 'funder', 'university', 'government', 'seta', 'ngo', 'other')),
  official_domains text[] not null default '{}',
  apply_domains text[] not null default '{}',
  careers_urls text[] not null default '{}',
  country text,
  created_by text not null default 'seed' check (created_by in ('seed', 'admin', 'suggested')),
  created_at timestamptz not null default now()
);

create table public.leads (
  id bigint generated always as identity primary key,
  source_id bigint not null references public.sources (id) on delete cascade,
  lead_url text not null,
  title text,
  organisation_guess text,
  type_guess text check (type_guess in ('bursary', 'scholarship', 'other', 'unknown')),
  claimed jsonb not null default '{}', -- closing date, intake year, host country, degree level, outbound links
  official_url_candidates text[] not null default '{}',
  status text not null default 'new' check (status in
    ('new', 'resolving', 'matched_existing', 'resolved', 'no_official_found', 'rejected', 'duplicate', 'suspected_scam')),
  opportunity_id bigint references public.opportunities (id) on delete set null,
  attempts int not null default 0,
  first_seen_at timestamptz not null default now(),
  last_checked_at timestamptz,
  unique (source_id, lead_url)
);
create index leads_status_idx on public.leads (status);

create table public.opportunity_evidence (
  id bigint generated always as identity primary key,
  opportunity_id bigint not null references public.opportunities (id) on delete cascade,
  kind text not null check (kind in ('official_page', 'registry_listing', 'third_party')),
  url text not null,
  observed_fields jsonb not null default '{}',
  matches_official boolean,
  conflicts jsonb not null default '{}', -- e.g. { "closing_date": ["2026-11-30", "2027-01-31"] }
  fetched_at timestamptz not null default now()
);
create index opportunity_evidence_opp_idx on public.opportunity_evidence (opportunity_id);

alter table public.source_suggestions
  add column organisation_name text,
  add column domain text,
  add column sample_url text,
  add column from_lead_id bigint references public.leads (id) on delete set null;
alter table public.source_suggestions alter column name drop not null;

-- ---------------------------------------------------------------------------
-- RLS: admins only (admins table or app_metadata.role = 'admin', via is_admin()).
-- Writes go through Edge Functions with the service role.
-- ---------------------------------------------------------------------------
alter table public.organisations enable row level security;
alter table public.leads enable row level security;
alter table public.opportunity_evidence enable row level security;

do $$
declare
  t text;
begin
  foreach t in array array[
    'sources', 'organisations', 'leads', 'opportunity_evidence', 'crawl_runs', 'crawl_log',
    'source_suggestions', 'extraction_cache'
  ] loop
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy "%s: admins read" on public.%I for select to authenticated using (public.is_admin())', t, t);
  end loop;
end;
$$;

-- Admins can read every opportunity row (pending ones included); normal users still only
-- see their matched rows through my_matches, with the same column grants (never a score).
create policy "opportunities: admins read" on public.opportunities
  for select to authenticated using (public.is_admin());

-- ---------------------------------------------------------------------------
-- Seed: sources. New rows start disabled until phase 2 shows they work.
-- Addresses were opened once on 2026-11-26 and corrected; unreachable ones are 'broken' with a reason.
-- ---------------------------------------------------------------------------

-- Existing shared sources: bursaries and scholarships only for now (owner's decision, 2026-11-26).
update public.sources set tier = 1, opp_types = '{bursary}', enabled = false,
  start_urls = '{https://eskomcareers.ci.hr/?controller=Page&name=bursaries}',
  status_reason = 'Bursaries only (2026-11-26). Vacancies ignored.'
where slug = 'eskom-careers';
update public.sources set tier = 1, opp_types = '{bursary}', enabled = false,
  start_urls = '{https://www.sasolbursaries.com/welcome/}', allowed_domains = '{sasol.com,sasolbursaries.com}',
  status_reason = 'Bursaries only (2026-11-26). careers.sasol.com does not resolve; bursaries live on sasolbursaries.com.'
where slug = 'sasol-careers';
update public.sources set tier = 1, opp_types = '{bursary}', enabled = false, status = 'broken',
  status_reason = 'Timed out from a South African connection on 2026-11-10; re-test from GitHub Actions in phase 2.'
where slug = 'transnet-bursary';
update public.sources set tier = 2, opp_types = '{bursary,scholarship}', enabled = false,
  start_urls = '{https://www.nyda.gov.za/Opportunities.html,https://www.nyda.gov.za/Products-Services/Solomon-Kalushi-Mahlangu-Scholarship-Fund.html}',
  status_reason = 'Bursaries and scholarships only (2026-11-26). Live bursary database address not found yet; Opportunities page links out via tinyurl.'
where slug = 'nyda';
update public.sources set tier = 4 where slug = 'adzuna';
update public.sources set tier = 1 where tier is null;

insert into public.sources
  (slug, name, organisation, tier, kind, start_urls, opp_types, fetch_method, crawl_frequency_hours, max_pages_per_run,
   allowed_domains, apply_domains, is_official, discovery_only, terms_status, status, status_reason, enabled, hints)
values
-- Tier 2: official registries and lists
('dhet-intl-scholarships', 'DHET International Scholarships portal', null, 2, 'database',
  '{https://www.internationalscholarships.dhet.gov.za}', '{scholarship}', 'http', 168, 60,
  '{internationalscholarships.dhet.gov.za,dhet.gov.za}', '{*}', true, false, 'unchecked', 'broken',
  'Timed out from a South African connection on 2026-11-26; re-test from GitHub Actions. High priority (DHET nominates for Commonwealth awards).', false,
  '{"notes": "One opportunity per scholarship; use the funder''s page as official_url. Apply links go to many funders, so they are always reviewed."}'),
('daad-database', 'DAAD scholarship database', 'DAAD', 2, 'database',
  '{https://www2.daad.de/deutschland/stipendium/datenbank/en/21148-scholarship-database/}', '{scholarship}', 'http', 168, 60,
  '{daad.de}', '{daad.de}', true, false, 'unchecked', 'active', null, false,
  '{"notes": "Filter for South African applicants and record the working query string here. Each entry has its own deadline; paginated."}'),
('daad-sa', 'DAAD South Africa information centre', 'DAAD', 2, 'html_listing',
  '{https://www.daad.org.za/en/}', '{scholarship}', 'http', 168, 30,
  '{daad.org.za,daad.de}', '{}', true, false, 'unchecked', 'active', null, false,
  '{"notes": "EPOS courses apply per German university; Helmut-Schmidt and research grants follow DAAD deadlines. NRF-DAAD in-country scholarship has is_international = false."}'),
('erasmus-mundus-catalogue', 'Erasmus Mundus catalogue', 'European Commission (EACEA)', 2, 'catalogue',
  '{https://www.eacea.ec.europa.eu/scholarships/erasmus-mundus-catalogue_en}', '{scholarship}', 'http', 168, 80,
  '{eacea.ec.europa.eu,ec.europa.eu}', '{*}', true, false, 'unchecked', 'active', null, false,
  '{"notes": "200+ joint Master''s programmes, each with its own site and deadline (usually opens ~October, closes December-January). Catalogue offers RSS. Programme sites vary, so apply links are reviewed."}'),
('cscuk', 'Commonwealth Scholarship Commission (UK)', 'Commonwealth Scholarship Commission in the UK', 2, 'html_listing',
  '{https://cscuk.fcdo.gov.uk/scholarships/commonwealth-shared-scholarships-applications/,https://cscuk.fcdo.gov.uk/scholarships/commonwealth-masters-scholarships/,https://cscuk.fcdo.gov.uk/scholarships/commonwealth-phd-scholarships-for-least-developed-countries-and-vulnerable-states/}',
  '{scholarship}', 'http', 168, 30,
  '{cscuk.fcdo.gov.uk,fcdo.gov.uk}', '{}', true, false, 'unchecked', 'active', null, false,
  '{"notes": "Master''s and Shared are different schemes: never merge them. South Africans also apply through the nominating agency (DHET). The PhD link now redirects to the least developed countries and vulnerable states scheme; check South African eligibility."}'),
('careerhelp-lists', 'DHET Career Development Services (Khetha)', 'Department of Higher Education and Training', 2, 'html_listing',
  '{https://www.careerhelp.org.za/main/funding-your-studies,https://www.careerhelp.org.za/latest-updates}', '{bursary,scholarship}', 'http', 168, 30,
  '{careerhelp.org.za}', '{*}', true, false, 'unchecked', 'active', null, false,
  '{"notes": "Official government lists; entries seen from 2025 (TETA, Volkswagen, AGSA), so check freshness."}'),
('uct-external-bursaries', 'UCT bursary noticeboard', 'University of Cape Town', 2, 'html_listing',
  '{https://uct.ac.za/dsa/student-funding-administration/bursary-noticeboard}', '{bursary,scholarship}', 'http', 168, 40,
  '{uct.ac.za}', '{*}', true, false, 'unchecked', 'active', null, false,
  '{"notes": "uct.ac.za/node/481839 redirects here. Large table with closing dates (company bursaries, NRF calls, Rhodes, Cambridge Trust, MEXT); many closed on 2026-09-30, good expiry test data. Organisation is the company, not UCT."}'),
('wits-external-bursaries', 'Wits external opportunities', 'University of the Witwatersrand', 2, 'html_listing',
  '{https://www.wits.ac.za/study-at-wits/financial-aid-and-scholarships-administration/scholarships-and-bursaries/external-opportunities/}',
  '{bursary,scholarship}', 'http', 168, 40,
  '{wits.ac.za}', '{*}', true, false, 'unchecked', 'active', null, false,
  '{"notes": "Company and trust bursaries with requirements and closing dates."}'),
('uj-external-bursaries', 'UJ external bursaries', 'University of Johannesburg', 2, 'html_listing',
  '{https://www.uj.ac.za/admission-aid/student-finance/bursaries/external-bursaries/}', '{bursary,scholarship}', 'playwright', 168, 40,
  '{uj.ac.za}', '{*}', true, false, 'unchecked', 'broken',
  'HTTP 403 to our identified crawler on 2026-11-26. Not bypassed; ask UJ or check from GitHub Actions.', false,
  '{"notes": "Includes standing bursaries with no closing date: closing_date null with closing_date_text."}'),
('nwu-external-bursaries', 'NWU external bursaries', 'North-West University', 2, 'html_listing',
  '{https://studies.nwu.ac.za/studies/external-bursaries}', '{bursary}', 'http', 168, 40,
  '{nwu.ac.za}', '{*}', true, false, 'unchecked', 'active', null, false,
  '{"notes": "Value, requirements, closing dates."}'),
('ru-overseas-funding', 'Rhodes University overseas funding', 'Rhodes University', 2, 'html_listing',
  '{https://www.ru.ac.za/researchgateway/postgraduates/funding/overseasstudy/}', '{scholarship}', 'http', 168, 30,
  '{ru.ac.za}', '{*}', true, false, 'unchecked', 'active', null, false,
  '{"notes": "Address corrected (redirect). Curated overseas list, useful for cross-referencing."}'),
('sun-postgrad-funding', 'Stellenbosch postgraduate funding', 'Stellenbosch University', 2, 'html_listing',
  '{https://www.su.ac.za/en/research-innovation/postgraduate-funding}', '{scholarship,bursary}', 'http', 168, 30,
  '{sun.ac.za,su.ac.za}', '{*}', true, false, 'unchecked', 'broken',
  'Old address redirects to su.ac.za; both returned HTTP 403 to our identified crawler on 2026-11-26. Confirm the address and ask permission.', false,
  '{"notes": "Also points to the Open4Research international mobility database."}'),
('wcg-youth-hub', 'Western Cape Government youth pages', 'Western Cape Government', 2, 'directory',
  '{https://www.westerncape.gov.za/bursaries-internships-and-learnerships,https://www.westerncape.gov.za/edat/youth}', '{bursary}', 'http', 168, 30,
  '{westerncape.gov.za}', '{}', true, false, 'unchecked', 'broken',
  'Timed out from a South African connection on 2026-11-26; re-test from GitHub Actions.', false,
  '{"notes": "Provincial bursaries (Masakh''iSizwe, Vulamathuba Empumelelo, Provincial Treasury, Agriculture, Health). Mainly for discovering official sources."}'),
('gov-za-youth', 'Government youth opportunities directory', 'Government of South Africa', 2, 'directory',
  '{https://www.gov.za/issues/government-and-opportunities-youth}', '{}', 'http', 336, 5,
  '{gov.za}', '{}', true, false, 'unchecked', 'active', null, false,
  '{"notes": "Directory of links. Suggests new sources only, never a data source."}'),
('funza-lushaka', 'Funza Lushaka Bursary (teaching)', 'Department of Basic Education', 2, 'html_listing',
  '{https://www.funzalushaka.doe.gov.za/}', '{bursary}', 'http', 168, 10,
  '{funzalushaka.doe.gov.za,education.gov.za}', '{}', true, false, 'unchecked', 'active', null, false,
  '{"notes": "Seen 2026-11-26: 2027 applications open 2026-10-01; new applications close 2027-01-31; re-applications for existing bursars close 2026-11-30. Test case 1."}'),
-- Tier 1: funders and employers
('chevening', 'Chevening (UK)', 'Chevening Scholarships (UK Government)', 1, 'html_listing',
  '{https://www.chevening.org/scholarship/south-africa/}', '{scholarship}', 'http', 168, 10,
  '{chevening.org}', '{}', true, false, 'unchecked', 'active', null, false,
  '{"notes": "Address corrected (redirect). Capture closed status, closing date and the usual window. Applicants also apply to UK universities."}'),
('fulbright-sa', 'Fulbright Foreign Student Program, South Africa', 'Fulbright Program (U.S. Embassy South Africa)', 1, 'html_listing',
  '{https://za.usembassy.gov/fulbright-foreign-student-program/}', '{scholarship}', 'playwright', 168, 10,
  '{za.usembassy.gov}', '{za.usembassy.gov,apply.iie.org}', true, false, 'unchecked', 'active',
  'Plain HTTP got 403 with full page content on 2026-11-26; try the browser.', false,
  '{"notes": "2027-28 deadline reported as 2026-04-08 (verify)."}'),
('mandela-rhodes', 'Mandela Rhodes Foundation', 'Mandela Rhodes Foundation', 1, 'html_listing',
  '{https://www.mandelarhodes.org/scholarship/apply/}', '{scholarship}', 'http', 168, 10,
  '{mandelarhodes.org}', '{}', true, false, 'unchecked', 'active', null, false,
  '{"notes": "Postgraduate study in South Africa for African citizens. Test case 2: 2027 can mean application year or intake year; do not mix cohorts."}'),
('rhodes-oxford', 'Rhodes Scholarship, Southern Africa', 'Rhodes Trust', 1, 'html_listing',
  '{https://www.rhodeshouse.ox.ac.uk/scholarships/applications/southern-africa/}', '{scholarship}', 'http', 168, 10,
  '{rhodeshouse.ox.ac.uk,ox.ac.uk}', '{}', true, false, 'unchecked', 'active', null, false,
  '{"notes": "Address corrected (redirect)."}'),
('mastercard-uct', 'Mastercard Foundation Scholars, UCT', 'Mastercard Foundation Scholars Program at UCT', 1, 'html_listing',
  '{https://www.uct.ac.za/mastercardfdn}', '{scholarship}', 'http', 168, 10,
  '{uct.ac.za}', '{}', true, false, 'unchecked', 'active', null, false,
  '{"notes": "UCT page said the 2027 intake is open. Other partner universities can be added later as separate sources."}'),
('saica-thuthuka', 'SAICA Thuthuka Bursary Fund', 'SAICA Thuthuka Bursary Fund', 1, 'html_listing',
  '{https://www.saica.org.za/initiatives/thuthuka}', '{bursary}', 'http', 168, 20,
  '{saica.org.za}', '{}', true, false, 'unchecked', 'active', null, false,
  '{"notes": "Address found 2026-11-26. 2027 intake reported closed 2026-08-31 (verify)."}'),
('allan-gray-orbis', 'Allan Gray Orbis Foundation', 'Allan Gray Orbis Foundation', 1, 'html_listing',
  '{https://allangrayorbis.org/}', '{scholarship}', 'http', 168, 20,
  '{allangrayorbis.org}', '{}', true, false, 'unchecked', 'active',
  'www.allangrayorbis.org reset the connection on 2026-11-26; the address without www works.', false,
  '{"notes": "Fellowship: full-cost undergraduate scholarship plus entrepreneurship programme. Reported closed 2026-04-30 (verify)."}'),
('nrf-funding', 'National Research Foundation', 'National Research Foundation', 1, 'html_listing',
  '{https://www.nrf.ac.za/}', '{bursary,scholarship}', 'http', 168, 30,
  '{nrf.ac.za}', '{}', true, false, 'unchecked', 'active', null, false,
  '{"notes": "Postgraduate bursaries and scholarships (honours to doctoral), incl. joint programmes. Find the funding-calls page and add link patterns."}'),
('firstrand-foundation', 'FirstRand Empowerment Foundation', 'FirstRand Empowerment Foundation', 1, 'html_listing',
  '{}', '{bursary}', 'http', 168, 20,
  '{firstrand.co.za}', '{}', true, false, 'unchecked', 'broken',
  'Official bursary page not found on 2026-11-26 (firstrandfoundation.org.za does not resolve; firstrand.co.za/csi path is 404). Add the address when confirmed.', false,
  '{}'),
-- Tier 4: discovery only (leads, never published)
('studentroom', 'StudentRoom (leads only)', null, 4, 'html_listing',
  '{https://www.studentroom.co.za/}', '{bursary,scholarship}', 'http', 72, 40,
  '{studentroom.co.za}', '{*}', false, true, 'discovery_only', 'active', null, false,
  '{"notes": "Discovery only: store title, organisation guess, type guess, link, official links, claimed dates. Never store their text. Find listing pages, RSS and sitemap."}'),
('allbursaries', 'AllBursaries (leads only)', null, 4, 'html_listing',
  '{https://allbursaries.co.za/}', '{bursary,scholarship}', 'http', 72, 40,
  '{allbursaries.co.za}', '{*}', false, true, 'discovery_only', 'active', null, false,
  '{"notes": "Discovery only, as above. www redirects to the bare domain."}');

-- ---------------------------------------------------------------------------
-- Seed: organisations (official and apply domains drive lead resolution and validation)
-- ---------------------------------------------------------------------------
insert into public.organisations (name, aliases, org_type, official_domains, apply_domains, careers_urls, country) values
('Department of Higher Education and Training', '{DHET}', 'government', '{dhet.gov.za,internationalscholarships.dhet.gov.za,careerhelp.org.za}', '{}', '{https://www.internationalscholarships.dhet.gov.za}', 'South Africa'),
('Department of Basic Education', '{DBE,Funza Lushaka}', 'government', '{education.gov.za,funzalushaka.doe.gov.za}', '{funzalushaka.doe.gov.za}', '{https://www.funzalushaka.doe.gov.za/}', 'South Africa'),
('DAAD', '{German Academic Exchange Service,Deutscher Akademischer Austauschdienst}', 'funder', '{daad.de,daad.org.za}', '{daad.de}', '{https://www2.daad.de/deutschland/stipendium/datenbank/en/21148-scholarship-database/}', 'Germany'),
('European Commission (EACEA)', '{Erasmus Mundus,Erasmus+}', 'funder', '{eacea.ec.europa.eu,ec.europa.eu,erasmus-plus.ec.europa.eu}', '{}', '{https://www.eacea.ec.europa.eu/scholarships/erasmus-mundus-catalogue_en}', 'European Union'),
('Commonwealth Scholarship Commission in the UK', '{CSC,Commonwealth Scholarships}', 'funder', '{cscuk.fcdo.gov.uk,fcdo.gov.uk}', '{cscuk.fcdo.gov.uk}', '{https://cscuk.fcdo.gov.uk/scholarships/}', 'United Kingdom'),
('National Youth Development Agency', '{NYDA}', 'government', '{nyda.gov.za}', '{nyda.gov.za}', '{https://www.nyda.gov.za/Opportunities.html}', 'South Africa'),
('University of Cape Town', '{UCT}', 'university', '{uct.ac.za}', '{uct.ac.za}', '{https://uct.ac.za/dsa/student-funding-administration/bursary-noticeboard}', 'South Africa'),
('University of the Witwatersrand', '{Wits}', 'university', '{wits.ac.za}', '{wits.ac.za}', '{}', 'South Africa'),
('University of Johannesburg', '{UJ}', 'university', '{uj.ac.za}', '{uj.ac.za}', '{}', 'South Africa'),
('North-West University', '{NWU}', 'university', '{nwu.ac.za}', '{nwu.ac.za}', '{}', 'South Africa'),
('Rhodes University', '{RU}', 'university', '{ru.ac.za}', '{ru.ac.za}', '{}', 'South Africa'),
('Stellenbosch University', '{SU,Maties}', 'university', '{sun.ac.za,su.ac.za}', '{sun.ac.za,su.ac.za}', '{}', 'South Africa'),
('Western Cape Government', '{WCG}', 'government', '{westerncape.gov.za}', '{westerncape.gov.za}', '{}', 'South Africa'),
('Government of South Africa', '{gov.za}', 'government', '{gov.za}', '{}', '{}', 'South Africa'),
('Chevening Scholarships (UK Government)', '{Chevening}', 'funder', '{chevening.org}', '{chevening.org}', '{https://www.chevening.org/scholarship/south-africa/}', 'United Kingdom'),
('Fulbright Program (U.S. Embassy South Africa)', '{Fulbright,Fulbright Foreign Student Program}', 'funder', '{za.usembassy.gov,fulbrightprogram.org}', '{apply.iie.org,za.usembassy.gov}', '{https://za.usembassy.gov/fulbright-foreign-student-program/}', 'United States'),
('Mandela Rhodes Foundation', '{Mandela Rhodes Scholarship}', 'funder', '{mandelarhodes.org}', '{mandelarhodes.org}', '{https://www.mandelarhodes.org/scholarship/apply/}', 'South Africa'),
('Rhodes Trust', '{Rhodes Scholarship,Rhodes House}', 'funder', '{rhodeshouse.ox.ac.uk,ox.ac.uk}', '{rhodeshouse.ox.ac.uk}', '{https://www.rhodeshouse.ox.ac.uk/scholarships/applications/southern-africa/}', 'United Kingdom'),
('Mastercard Foundation Scholars Program at UCT', '{Mastercard Foundation Scholars}', 'funder', '{uct.ac.za,mastercardfdn.org}', '{uct.ac.za}', '{https://www.uct.ac.za/mastercardfdn}', 'South Africa'),
('SAICA Thuthuka Bursary Fund', '{Thuthuka,SAICA}', 'funder', '{saica.org.za}', '{saica.org.za}', '{https://www.saica.org.za/initiatives/thuthuka}', 'South Africa'),
('Allan Gray Orbis Foundation', '{Allan Gray Orbis Fellowship}', 'funder', '{allangrayorbis.org}', '{allangrayorbis.org}', '{https://allangrayorbis.org/}', 'South Africa'),
('National Research Foundation', '{NRF}', 'funder', '{nrf.ac.za}', '{nrf.ac.za}', '{https://www.nrf.ac.za/}', 'South Africa'),
('FirstRand Empowerment Foundation', '{FirstRand Foundation}', 'funder', '{firstrand.co.za}', '{firstrand.co.za}', '{}', 'South Africa'),
('Transnet', '{Transnet SOC Ltd}', 'employer', '{transnet.net}', '{transnet.net,bursaryconnect.transnet.net}', '{https://bursaryconnect.transnet.net}', 'South Africa'),
('Eskom', '{Eskom Holdings}', 'employer', '{eskom.co.za,eskomcareers.ci.hr}', '{eskomcareers.ci.hr}', '{https://eskomcareers.ci.hr/?controller=Page&name=bursaries}', 'South Africa'),
('Sasol', '{Sasol Limited}', 'employer', '{sasol.com,sasolbursaries.com}', '{sasolbursaries.com,sasol.com}', '{https://www.sasolbursaries.com/welcome/}', 'South Africa');
