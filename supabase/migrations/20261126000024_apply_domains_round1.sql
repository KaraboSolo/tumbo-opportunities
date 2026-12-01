-- Official application systems found on the first crawls (2026-11-26).
-- Funza Lushaka applications go through the government e-services portal;
-- Commonwealth scholarships through the CSC's own application portal.
update public.sources set apply_domains = '{funzalushaka.doe.gov.za,education.gov.za,eservices.gov.za}'
where slug = 'funza-lushaka';
update public.sources set apply_domains = '{cscuk.fcdo.gov.uk,fcdo.gov.uk,csccentralonline.org.uk}'
where slug = 'cscuk';

update public.organisations set apply_domains = '{funzalushaka.doe.gov.za,eservices.gov.za}'
where name = 'Department of Basic Education';
update public.organisations set apply_domains = '{cscuk.fcdo.gov.uk,csccentralonline.org.uk}'
where name = 'Commonwealth Scholarship Commission in the UK';
