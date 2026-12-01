-- NRF: the home page lists no programmes; start from the funding page.
update public.sources set start_urls = '{https://www.nrf.ac.za/funding/}',
  hints = hints || '{"notes": "Start from /funding/. Calls for proposals are announced as posts, e.g. /nrf-call-for-proposals-for-funding-in-2025-and-2026/."}'::jsonb
where slug = 'nrf-funding';

-- Fulbright: the embassy site returns HTTP 403 to the identified crawler, also in the browser. Not bypassed.
update public.sources set status = 'broken',
  status_reason = 'HTTP 403 to our identified crawler (plain and browser) on 2026-11-26. Not bypassed; use the Fulbright/IIE pages or ask the embassy.'
where slug = 'fulbright-sa';
