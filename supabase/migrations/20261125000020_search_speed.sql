-- Explore search was timing out on a cold or busy database. It counted every match in the
-- same pass (count(*) over ()), which made it build the full row - snippet and "is this my
-- match?" lookup - for up to ~30k rows before keeping 20, and the "no words OR text match"
-- condition kept it off the text index. Now: pick the page first (index when there are words),
-- build full rows only for that page, and count separately, stopping at 1001.
-- Same signature and columns, so existing front ends keep working.

-- Temporary diagnostics used to find this (their migrations were reverted from history).
drop function if exists public.debug_search_opportunities(uuid, text);
drop function if exists public.debug_search_step(int, text);

create or replace function public.search_opportunities(
  p_query text default '',
  p_types text[] default null,
  p_province text default null,
  p_job_type text default null,
  p_remote boolean default false,
  p_include_closed boolean default false,
  p_limit int default 20,
  p_offset int default 0
)
returns table (
  id bigint,
  type text,
  title text,
  organisation text,
  location_display text,
  salary_min_monthly numeric,
  salary_max_monthly numeric,
  salary_is_predicted boolean,
  stipend_text text,
  funding_text text,
  contract_type text,
  contract_time text,
  category_label text,
  apply_url text,
  how_to_apply text,
  source_url text,
  source_name text,
  last_checked_at timestamptz,
  closing_date date,
  status text,
  days_left int,
  posted_at timestamptz,
  snippet text,
  is_match boolean,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  words text;
  tsq tsquery;
  page bigint[];
  total bigint;
  lim int := least(greatest(p_limit, 1), 50);
  off int := greatest(p_offset, 0);
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  select string_agg(w || ':*', ' & ')
  into words
  from unnest(regexp_split_to_array(
    lower(regexp_replace(coalesce(p_query, ''), '[^[:alnum:][:space:]]', ' ', 'g')), '\s+'
  )) as w
  where length(w) > 0;
  if words is not null then
    tsq := to_tsquery('english', words);
  end if;

  -- 1. The page of ids. Two static branches so the text branch can use the GIN index.
  if tsq is not null then
    select array_agg(x.id order by x.ord) into page from (
      select o.id, row_number() over (order by
        case o.status when 'closing_soon' then 0 when 'open' then 0 when 'unknown' then 1 else 2 end,
        ts_rank(o.search, tsq) desc, o.posted_at desc nulls last) as ord
      from public.opportunities_public o
      where o.search @@ tsq
        and (o.closing_date is not null or o.posted_at is null or o.posted_at > now() - interval '30 days')
        and (p_include_closed or o.status <> 'expired')
        and (p_types is null or cardinality(p_types) = 0 or o.type = any (p_types))
        and (p_province is null or o.province = p_province)
        and (p_job_type is null
          or (p_job_type in ('full_time', 'part_time') and o.contract_time = p_job_type)
          or (p_job_type in ('permanent', 'contract') and o.contract_type = p_job_type))
        and (not p_remote or o.work_mode = 'remote' or o.title ~* '\m(remote|work from home|wfh)\M' or o.location_display ~* 'remote')
      order by 2
      limit lim offset off
    ) x;
    select count(*) into total from (
      select 1 from public.opportunities_public o
      where o.search @@ tsq
        and (o.closing_date is not null or o.posted_at is null or o.posted_at > now() - interval '30 days')
        and (p_include_closed or o.status <> 'expired')
        and (p_types is null or cardinality(p_types) = 0 or o.type = any (p_types))
        and (p_province is null or o.province = p_province)
        and (p_job_type is null
          or (p_job_type in ('full_time', 'part_time') and o.contract_time = p_job_type)
          or (p_job_type in ('permanent', 'contract') and o.contract_type = p_job_type))
        and (not p_remote or o.work_mode = 'remote' or o.title ~* '\m(remote|work from home|wfh)\M' or o.location_display ~* 'remote')
      limit 1001
    ) c;
  else
    select array_agg(x.id order by x.ord) into page from (
      select o.id, row_number() over (order by
        case o.status when 'closing_soon' then 0 when 'open' then 0 when 'unknown' then 1 else 2 end,
        case when o.status in ('open', 'closing_soon') then o.closing_date end asc nulls last,
        case when o.status = 'expired' then o.closing_date end desc nulls last,
        o.posted_at desc nulls last) as ord
      from public.opportunities_public o
      where (o.closing_date is not null or o.posted_at is null or o.posted_at > now() - interval '30 days')
        and (p_include_closed or o.status <> 'expired')
        and (p_types is null or cardinality(p_types) = 0 or o.type = any (p_types))
        and (p_province is null or o.province = p_province)
        and (p_job_type is null
          or (p_job_type in ('full_time', 'part_time') and o.contract_time = p_job_type)
          or (p_job_type in ('permanent', 'contract') and o.contract_type = p_job_type))
        and (not p_remote or o.work_mode = 'remote' or o.title ~* '\m(remote|work from home|wfh)\M' or o.location_display ~* 'remote')
      order by 2
      limit lim offset off
    ) x;
    select count(*) into total from (
      select 1 from public.opportunities_public o
      where (o.closing_date is not null or o.posted_at is null or o.posted_at > now() - interval '30 days')
        and (p_include_closed or o.status <> 'expired')
        and (p_types is null or cardinality(p_types) = 0 or o.type = any (p_types))
        and (p_province is null or o.province = p_province)
        and (p_job_type is null
          or (p_job_type in ('full_time', 'part_time') and o.contract_time = p_job_type)
          or (p_job_type in ('permanent', 'contract') and o.contract_type = p_job_type))
        and (not p_remote or o.work_mode = 'remote' or o.title ~* '\m(remote|work from home|wfh)\M' or o.location_display ~* 'remote')
      limit 1001
    ) c;
  end if;

  -- 2. Full rows for the page only.
  return query
  select
    o.id, o.type, o.title, o.organisation, o.location_display, o.salary_min, o.salary_max, o.salary_is_predicted,
    o.stipend_text, o.funding_text, o.contract_type, o.contract_time, o.category_label, o.apply_url, o.how_to_apply,
    o.source_url, o.source_name, o.last_checked_at, o.closing_date,
    public.opportunity_status(o.closing_date, o.withdrawn),
    (o.closing_date - current_date)::int,
    o.posted_at,
    left(o.description, 220),
    exists (select 1 from public.matches m where m.user_id = uid and m.job_id = o.id),
    total
  from unnest(coalesce(page, '{}')) with ordinality as pg(id, ord)
  join public.opportunities o on o.id = pg.id
  order by pg.ord;
end;
$$;
