-- Application helper: one saved pack per user and opportunity (bursaries and scholarships first).
-- The apply-helper function writes the plan and drafts; the user can edit their drafts, tick off
-- documents and delete the pack. Filled PDF forms are made in the browser and never stored here.
create table public.application_packs (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  opportunity_id bigint not null references public.opportunities (id) on delete cascade,
  plan jsonb,                                   -- summary, eligibility, documents, questions, steps, forms
  facts jsonb not null default '{}'::jsonb,     -- the user's answers to the plan's questions
  pasted_questions text,                        -- questions the user copied from the application form
  drafts jsonb not null default '[]'::jsonb,    -- [{heading, text, word_limit}]
  checks jsonb not null default '[]'::jsonb,    -- claims in the drafts the user must confirm
  documents_done text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, opportunity_id)
);

create index application_packs_user_idx on public.application_packs (user_id, updated_at desc);

alter table public.application_packs enable row level security;
revoke all on public.application_packs from anon, authenticated;
grant select, delete on public.application_packs to authenticated;
-- Users edit their own drafts and checklist; everything else goes through the function.
grant update (drafts, documents_done, updated_at) on public.application_packs to authenticated;

create policy "packs: read own" on public.application_packs
  for select to authenticated using (user_id = auth.uid());
create policy "packs: update own" on public.application_packs
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "packs: delete own" on public.application_packs
  for delete to authenticated using (user_id = auth.uid());

insert into public.app_settings (key, value)
values ('apply_helper_daily_limit', '5'::jsonb)
on conflict (key) do nothing;
