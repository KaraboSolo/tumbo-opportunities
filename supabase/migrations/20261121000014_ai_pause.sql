-- Admin switch that pauses everything that spends AI tokens (Gemini) or runs in the
-- background: crawler, Adzuna sync, embeddings, matching, circular reading.
-- Browsing keeps working. Turning it off resumes and catches up.
insert into public.app_settings (key, value) values ('ai_paused', 'false'::jsonb)
on conflict (key) do nothing;

-- Profiles saved while paused wait here and are embedded and matched on resume.
alter table public.profiles add column awaiting_ai boolean not null default false;
grant select (awaiting_ai) on public.profiles to authenticated;
