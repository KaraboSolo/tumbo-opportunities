-- Mehlo on the home page talks through Gemini (text, and voice through Gemini Live).
-- Visitors aren't signed in, so their limits are kept per hashed IP address here.

create table public.visitor_rate_events (
  id bigint generated always as identity primary key,
  key text not null,            -- sha-256 of the IP address, never the address itself
  action text not null,
  created_at timestamptz not null default now()
);
create index visitor_rate_events_lookup_idx on public.visitor_rate_events (key, action, created_at);
create index visitor_rate_events_action_idx on public.visitor_rate_events (action, created_at);
alter table public.visitor_rate_events enable row level security;
revoke all on public.visitor_rate_events from anon, authenticated;

insert into public.app_settings (key, value) values
  ('mehlo_chat_enabled', 'true'::jsonb),
  ('mehlo_voice_enabled', 'true'::jsonb)
on conflict (key) do nothing;

-- Two days is enough for hourly and daily limits.
select cron.schedule('purge-visitor-rate-events', '55 2 * * *',
  $$ delete from public.visitor_rate_events where created_at < now() - interval '2 days'; $$);
