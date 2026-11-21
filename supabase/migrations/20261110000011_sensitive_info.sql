-- Optional sensitive details a user chooses to share (income band, disability, other).
-- Never sent to Gemini and never used to score; only the income band can feed a bursary hard filter.
alter table public.profiles add column sensitive_info jsonb;
grant select (sensitive_info) on public.profiles to authenticated;
