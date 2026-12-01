-- DAAD database is a registry: entries link to each funder's own site (Humboldt Foundation,
-- foundations, universities), so any apply domain is accepted and every item is reviewed.
-- 40 browser pages fit comfortably in one run.
update public.sources set apply_domains = '{*}', max_pages_per_run = 40
where slug = 'daad-database';
