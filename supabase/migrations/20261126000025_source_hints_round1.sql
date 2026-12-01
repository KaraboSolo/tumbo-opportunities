-- Hints learned on the first crawls (2026-11-26).

-- DAAD database: the South Africa filter is origin=1 (rendered by JavaScript, so the browser is used).
-- Results are paginated; each scholarship has a "&detail=<id>" link.
update public.sources set
  fetch_method = 'playwright',
  start_urls = array(
    select 'https://www2.daad.de/deutschland/stipendium/datenbank/en/21148-scholarship-database/?origin=1&status=&subjectGrps=&daad=&q=&page=' || n || '&back=1'
    from generate_series(1, 5) n
  ),
  hints = hints || '{"link_patterns": ["&detail="], "query_string": "origin=1 (South Africa), page=1..5", "notes": "Each entry has its own deadline. Data files are JavaScript; the crawler reads the rendered page only."}'::jsonb
where slug = 'daad-database';

-- Erasmus Mundus catalogue: ten listing pages (?page=0..9). Programme links on
-- erasmus-plus.ec.europa.eu return 403, so the listing itself is extracted.
update public.sources set
  start_urls = array(
    select 'https://www.eacea.ec.europa.eu/scholarships/erasmus-mundus-catalogue_en?page=' || n from generate_series(0, 9) n
  ),
  hints = hints || '{"mode": "listing_page", "rss": "https://www.eacea.ec.europa.eu/node/253/rss_en", "notes": "Programme detail pages on erasmus-plus.ec.europa.eu return 403 to the crawler; listing entries are used."}'::jsonb
where slug = 'erasmus-mundus-catalogue';
