-- Web push: one row per device a member has allowed notifications on. Written only by the push
-- function (service role); members can see and remove their own devices.
create table public.push_subscriptions (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  device text,
  created_at timestamptz not null default now(),
  last_ok_at timestamptz,
  failures int not null default 0
);
create index push_subscriptions_user_idx on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
create policy "own push devices: read" on public.push_subscriptions for select to authenticated using (user_id = (select auth.uid()));
create policy "own push devices: delete" on public.push_subscriptions for delete to authenticated using (user_id = (select auth.uid()));

alter table public.profiles add column if not exists notify_push boolean not null default true;

insert into public.app_settings (key, value) values ('push_enabled', 'true'::jsonb)
on conflict (key) do nothing;
