-- The home feed counts across every open listing, which can take longer than the 3 second limit
-- Supabase gives visitor (anon) requests when the cache is cold, so the page showed nothing.
-- Build it every 10 minutes in the background and have home_feed() return the saved copy.

alter function public.home_feed() rename to home_feed_build;
revoke all on function public.home_feed_build() from public, anon, authenticated;

create table public.home_feed_cache (
  id int primary key default 1 check (id = 1),
  data jsonb not null,
  refreshed_at timestamptz not null default now()
);
alter table public.home_feed_cache enable row level security;
revoke all on public.home_feed_cache from anon, authenticated;

create function public.refresh_home_feed()
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  insert into public.home_feed_cache (id, data, refreshed_at) values (1, public.home_feed_build(), now())
  on conflict (id) do update set data = excluded.data, refreshed_at = excluded.refreshed_at;
$$;
revoke all on function public.refresh_home_feed() from public, anon, authenticated;

create function public.home_feed()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select data from public.home_feed_cache where id = 1), public.home_feed_build());
$$;
revoke all on function public.home_feed() from public;
grant execute on function public.home_feed() to anon, authenticated;

select public.refresh_home_feed();
select cron.schedule('refresh-home-feed', '*/10 * * * *', $$ select public.refresh_home_feed(); $$);
