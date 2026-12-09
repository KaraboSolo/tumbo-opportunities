-- Home page live data and My Slip.
--
-- 1. home_feed(): read-only, callable by visitors. Returns totals and the soonest-closing open
--    opportunities with only public listing facts (no apply links, no descriptions). Full details,
--    apply links and Help me apply stay behind sign-in.
-- 2. slip_items: a signed-in user's saved opportunities ("My Slip"), with my_slip() to read them
--    with their listing details.

-- ---------------------------------------------------------------------------
-- 1. home_feed
-- ---------------------------------------------------------------------------
create function public.home_feed()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with live as (
    select o.id, o.type, o.title, o.organisation, o.location_display, o.closing_date,
      (o.closing_date - current_date) as days_left,
      o.salary_min as salary_min_monthly, o.salary_max as salary_max_monthly,
      o.stipend_text, o.funding_text, o.first_seen_at
    from public.opportunities o
    where o.review_status in ('approved', 'auto_approved')
      and not o.withdrawn
      and o.duplicate_of is null
      and (o.closing_date is null or o.closing_date >= current_date)
  )
  select jsonb_build_object(
    'by_type', (select coalesce(jsonb_object_agg(type, n), '{}'::jsonb) from (
      select type, count(*) n from live where closing_date is not null or first_seen_at > now() - interval '60 days' group by type) t),
    'new_today', (select count(*) from live where first_seen_at >= current_date),
    'closing_today', (select count(*) from live where closing_date = current_date),
    'closing_week', (select count(*) from live where closing_date <= current_date + 7),
    'funding_closing_month', (select count(*) from live
      where type in ('bursary', 'scholarship') and closing_date <= current_date + 30),
    'funders', (select count(distinct lower(organisation)) from live
      where type in ('bursary', 'scholarship') and organisation is not null),
    'packs_week', (select count(*) from public.application_packs where created_at > now() - interval '7 days'),
    'closing_soon', (select coalesce(jsonb_agg(to_jsonb(c) order by c.closing_date, c.id), '[]'::jsonb) from (
      select id, type, title, organisation, location_display, closing_date, days_left,
        salary_min_monthly, salary_max_monthly, stipend_text, funding_text
      from live
      where closing_date is not null
      order by closing_date, id
      limit 40) c)
  );
$$;

revoke all on function public.home_feed() from public;
grant execute on function public.home_feed() to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. My Slip
-- ---------------------------------------------------------------------------
create table public.slip_items (
  user_id uuid not null references auth.users (id) on delete cascade,
  opportunity_id bigint not null references public.opportunities (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, opportunity_id)
);

alter table public.slip_items enable row level security;
revoke all on public.slip_items from anon, authenticated;
-- Reads and writes go through my_slip() and slip_set(); users can also read their own rows.
grant select on public.slip_items to authenticated;

create policy "slip: read own" on public.slip_items
  for select to authenticated using (user_id = auth.uid());

-- Add or remove by opportunity id (home page, Explore) or by match id (My matches cards, whose
-- view does not expose the opportunity id). A match can only be resolved for its own user.
create function public.slip_set(p_in boolean, p_opportunity_id bigint default null, p_match_id bigint default null)
returns bigint
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_opp bigint := p_opportunity_id;
begin
  if auth.uid() is null then
    raise exception 'Sign in to use My Slip';
  end if;
  if v_opp is null and p_match_id is not null then
    select m.job_id into v_opp from public.matches m where m.id = p_match_id and m.user_id = auth.uid();
  end if;
  if v_opp is null then
    raise exception 'Opportunity not found';
  end if;
  if p_in then
    insert into public.slip_items (user_id, opportunity_id)
    select auth.uid(), o.id from public.opportunities o
    where o.id = v_opp and o.review_status in ('approved', 'auto_approved') and o.duplicate_of is null
    on conflict do nothing;
  else
    delete from public.slip_items where user_id = auth.uid() and opportunity_id = v_opp;
  end if;
  return v_opp;
end;
$$;

revoke all on function public.slip_set(boolean, bigint, bigint) from public;
grant execute on function public.slip_set(boolean, bigint, bigint) to authenticated;

-- The signed-in user's slip with listing details, soonest closing first, plus the match id when the
-- item is also one of their matches. Hidden rows (rejected, duplicates) drop out; closed ones stay.
create function public.my_slip()
returns table (
  opportunity_id bigint, match_id bigint, added_at timestamptz, type text, title text, organisation text,
  location_display text, closing_date date, days_left int, status text,
  apply_url text, source_url text, funding_text text, stipend_text text,
  salary_min_monthly numeric, salary_max_monthly numeric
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
    o.apply_url, o.source_url, o.funding_text, o.stipend_text, o.salary_min, o.salary_max
  from public.slip_items s
  join public.opportunities o on o.id = s.opportunity_id
  where s.user_id = auth.uid()
    and o.review_status in ('approved', 'auto_approved')
    and o.duplicate_of is null
  order by o.closing_date nulls last, s.created_at;
$$;

revoke all on function public.my_slip() from public;
grant execute on function public.my_slip() to authenticated;
