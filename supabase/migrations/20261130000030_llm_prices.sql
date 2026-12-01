-- AI usage costs: Gemini prices per model with the date each price starts, and a daily
-- usage breakdown so the admin page can price every day at that day's rate and
-- exchange rate (USD to ZAR comes from Frankfurter in the browser).
-- Additive only: a new table and new admin RPCs. llm_usage is read, never changed.

create table public.llm_prices (
  id bigint generated always as identity primary key,
  model text not null,
  effective_from date not null,
  -- 'tokens': prices are USD per 1M tokens. 'requests': input price is USD per 1,000 requests
  -- (Google Search grounding, logged with the query count in input_tokens).
  unit text not null default 'tokens' check (unit in ('tokens', 'requests')),
  input_usd numeric not null default 0 check (input_usd >= 0),
  output_usd numeric not null default 0 check (output_usd >= 0),
  free_per_month int not null default 0 check (free_per_month >= 0),
  note text,
  created_at timestamptz not null default now(),
  unique (model, effective_from)
);

-- Admin-only through the RPCs below; no direct access.
alter table public.llm_prices enable row level security;
revoke all on public.llm_prices from anon, authenticated;

-- Paid tier, Standard, from aistudio.google.com/docs/pricing as read on 2026-11-30.
insert into public.llm_prices (model, effective_from, unit, input_usd, output_usd, free_per_month, note) values
  ('gemini-3.5-flash-lite', '2026-01-01', 'tokens', 0.30, 2.50, 0, 'Text, image, video and audio input. Output includes thinking.'),
  ('gemini-3.8-flash', '2026-01-01', 'tokens', 0.75, 3.75, 0, 'Introductory price, through 31 December 2026.'),
  ('gemini-3.8-flash', '2027-01-01', 'tokens', 1.50, 7.50, 0, 'Price from 1 January 2027.'),
  ('gemini-embedding-2', '2026-01-01', 'tokens', 0.20, 0, 0, 'Text input. Embedding tokens are estimated when logged.'),
  ('google-search-grounding', '2026-01-01', 'requests', 14.00, 0, 5000, '5,000 free a month across Gemini 3 models, then $14 per 1,000. Daily cap 1,500.');

create function public.admin_llm_usage_daily(p_days int default 30)
returns table (day date, function_name text, model text, calls bigint, input_tokens bigint, output_tokens bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.require_admin();
  return query
  select (l.created_at at time zone 'Africa/Johannesburg')::date, l.function_name, l.model,
         count(*), sum(l.input_tokens)::bigint, sum(l.output_tokens)::bigint
  from public.llm_usage l
  where l.created_at > now() - make_interval(days => least(greatest(p_days, 1), 400))
  group by 1, 2, 3
  order by 1;
end;
$$;

create function public.admin_llm_prices()
returns setof public.llm_prices
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.require_admin();
  return query select * from public.llm_prices order by model, effective_from;
end;
$$;

-- Adds a price, or updates the one for the same model and start date.
create function public.admin_set_llm_price(
  p_model text, p_effective_from date, p_unit text, p_input_usd numeric, p_output_usd numeric,
  p_free_per_month int default 0, p_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_admin();
  if coalesce(trim(p_model), '') = '' then raise exception 'Model is required'; end if;
  insert into public.llm_prices (model, effective_from, unit, input_usd, output_usd, free_per_month, note)
  values (trim(p_model), p_effective_from, p_unit, p_input_usd, p_output_usd, coalesce(p_free_per_month, 0), nullif(trim(p_note), ''))
  on conflict (model, effective_from) do update
    set unit = excluded.unit, input_usd = excluded.input_usd, output_usd = excluded.output_usd,
        free_per_month = excluded.free_per_month, note = excluded.note;
end;
$$;

create function public.admin_delete_llm_price(p_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_admin();
  delete from public.llm_prices where id = p_id;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'admin_llm_usage_daily(int)', 'admin_llm_prices()',
    'admin_set_llm_price(text, date, text, numeric, numeric, int, text)', 'admin_delete_llm_price(bigint)'
  ] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end;
$$;
