-- Phase 2 results (2026-11-26): enable every bursary/scholarship source that crawled successfully.
update public.sources set enabled = true, status = 'active', status_reason = null, last_error = null
where slug in (
  'chevening', 'funza-lushaka', 'cscuk', 'daad-database', 'daad-sa', 'erasmus-mundus-catalogue', 'careerhelp-lists',
  'uct-external-bursaries', 'wits-external-bursaries', 'nwu-external-bursaries', 'ru-overseas-funding',
  'mandela-rhodes', 'rhodes-oxford', 'mastercard-uct', 'saica-thuthuka', 'allan-gray-orbis', 'nrf-funding',
  'nyda', 'gov-za-youth', 'dhet-intl-scholarships', 'sasol-careers'
);

-- Eskom works but lists no bursaries at the moment.
update public.sources set enabled = true, status = 'active',
  status_reason = 'Crawled 2026-11-26: the bursary page says "No records have been found". Re-checked every 48 h.'
where slug = 'eskom-careers';

update public.sources set status = 'broken',
  status_reason = 'Timed out again on 2026-11-26 (plain and browser). Re-test from GitHub Actions.'
where slug in ('wcg-youth-hub', 'transnet-bursary');
