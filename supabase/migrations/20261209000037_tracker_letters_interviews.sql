-- My Slip becomes an application tracker, plus the letter writer and interview practice.
--
-- 1. slip_items.stage: saved, preparing, applied, interview, offer, unsuccessful.
-- 2. letters: one motivation or cover letter per user and opportunity, written by the
--    letter-writer function and edited by the user. fact_check holds the last check's notes.
-- 3. interview_sessions: practice interviews (transcript and feedback, never a score).
-- 4. Feature switches the admin can turn off: letter writer, fact checker, interview practice.

-- ---------------------------------------------------------------------------
-- 1. Tracker stages
-- ---------------------------------------------------------------------------
alter table public.slip_items
  add column stage text not null default 'saved'
    check (stage in ('saved', 'preparing', 'applied', 'interview', 'offer', 'unsuccessful')),
  add column stage_updated_at timestamptz not null default now();

create function public.slip_stage(p_opportunity_id bigint, p_stage text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in to use My Slip';
  end if;
  if p_stage not in ('saved', 'preparing', 'applied', 'interview', 'offer', 'unsuccessful') then
    raise exception 'Unknown stage';
  end if;
  -- Moving an item along also puts it on the slip if it isn't there yet.
  insert into public.slip_items (user_id, opportunity_id, stage, stage_updated_at)
  select auth.uid(), o.id, p_stage, now() from public.opportunities o
  where o.id = p_opportunity_id and o.review_status in ('approved', 'auto_approved') and o.duplicate_of is null
  on conflict (user_id, opportunity_id) do update set stage = excluded.stage, stage_updated_at = now();
end;
$$;

revoke all on function public.slip_stage(bigint, text) from public;
grant execute on function public.slip_stage(bigint, text) to authenticated;

-- Does the listing ask for a motivation or cover letter? A plain-text check, good enough to
-- decide which button to lead with.
create function public.asks_for_letter(o public.opportunities)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select concat_ws(' ', o.description, o.requirements_text, o.how_to_apply, o.eligibility::text)
    ~* '(motivation(al)?\s+letter|letter\s+of\s+motivation|cover(ing)?\s+letter|motivation\s+essay|personal\s+statement)';
$$;

-- ---------------------------------------------------------------------------
-- 2. Letters
-- ---------------------------------------------------------------------------
create table public.letters (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  opportunity_id bigint not null references public.opportunities (id) on delete cascade,
  kind text not null check (kind in ('motivation', 'cover')),
  sender text not null default '',        -- name and contact lines at the top
  recipient text not null default '',     -- who it's addressed to, one line per row
  subject text not null default '',
  greeting text not null default '',
  body text not null default '',          -- paragraphs separated by a blank line
  closing text not null default '',       -- sign-off and name
  notes text,                             -- what the user asked to include
  fact_check jsonb,                       -- {checked_at, body_hash, issues: [{quote, problem, fix}]}
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, opportunity_id)
);

alter table public.letters enable row level security;
revoke all on public.letters from anon, authenticated;
grant select, delete on public.letters to authenticated;
-- Users edit the words; writing and checking go through the letter-writer function.
grant update (sender, recipient, subject, greeting, body, closing, updated_at) on public.letters to authenticated;

create policy "letters: read own" on public.letters
  for select to authenticated using (user_id = auth.uid());
create policy "letters: update own" on public.letters
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "letters: delete own" on public.letters
  for delete to authenticated using (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- 3. Interview practice
-- ---------------------------------------------------------------------------
create table public.interview_sessions (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  opportunity_id bigint not null references public.opportunities (id) on delete cascade,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  transcript jsonb not null default '[]'::jsonb,  -- [{who: "interviewer" | "you", text}]
  feedback jsonb                                    -- {summary, went_well[], work_on[], answers[]}
);

create index interview_sessions_user_idx on public.interview_sessions (user_id, started_at desc);

alter table public.interview_sessions enable row level security;
revoke all on public.interview_sessions from anon, authenticated;
grant select, delete on public.interview_sessions to authenticated;
create policy "interviews: read own" on public.interview_sessions
  for select to authenticated using (user_id = auth.uid());
create policy "interviews: delete own" on public.interview_sessions
  for delete to authenticated using (user_id = auth.uid());

-- my_slip gains the stage, whether a letter is asked for, and what the user already has.
drop function public.my_slip();
create function public.my_slip()
returns table (
  opportunity_id bigint, match_id bigint, added_at timestamptz, type text, title text, organisation text,
  location_display text, closing_date date, days_left int, status text,
  apply_url text, source_url text, funding_text text, stipend_text text,
  salary_min_monthly numeric, salary_max_monthly numeric,
  stage text, stage_updated_at timestamptz, asks_for_letter boolean, letter_updated_at timestamptz,
  practice_count int
)
language sql
stable
security definer
set search_path = ''
as $$
  select o.id,
    (select m.id from public.matches m where m.job_id = o.id and m.user_id = s.user_id limit 1),
    s.created_at, o.type, o.title, o.organisation, o.location_display, o.closing_date,
    (o.closing_date - current_date)::int, public.opportunity_status(o.closing_date, o.withdrawn),
    o.apply_url, o.source_url, o.funding_text, o.stipend_text, o.salary_min, o.salary_max,
    s.stage, s.stage_updated_at, public.asks_for_letter(o),
    (select l.updated_at from public.letters l where l.user_id = s.user_id and l.opportunity_id = o.id),
    (select count(*)::int from public.interview_sessions i where i.user_id = s.user_id and i.opportunity_id = o.id and i.feedback is not null)
  from public.slip_items s
  join public.opportunities o on o.id = s.opportunity_id
  where s.user_id = auth.uid()
    and o.review_status in ('approved', 'auto_approved')
    and o.duplicate_of is null
  order by o.closing_date nulls last, s.created_at;
$$;

revoke all on function public.my_slip() from public;
grant execute on function public.my_slip() to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Feature switches (on by default)
-- ---------------------------------------------------------------------------
insert into public.app_settings (key, value) values
  ('letter_writer_enabled', 'true'::jsonb),
  ('fact_check_enabled', 'true'::jsonb),
  ('interview_practice_enabled', 'true'::jsonb)
on conflict (key) do nothing;

-- Housekeeping: interview transcripts older than a year go.
create or replace function public.purge_old_interviews()
returns int
language sql
volatile
security definer
set search_path = ''
as $$
  with d as (delete from public.interview_sessions where started_at < now() - interval '365 days' returning 1)
  select count(*)::int from d;
$$;
revoke all on function public.purge_old_interviews() from public, anon, authenticated;
select cron.schedule('purge-old-interviews', '50 2 * * *', $$ select public.purge_old_interviews(); $$);
