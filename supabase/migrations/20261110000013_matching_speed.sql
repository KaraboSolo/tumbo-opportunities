-- 1. Classify existing Adzuna rows by title, as adzuna-sync now does for new ones.
update public.opportunities set type = case
  when title ~* '\mlearner\s?ships?\M' then 'learnership'
  when title ~* '\m(apprentice(ship)?s?|learner artisan|artisan trainee)\M' then 'apprenticeship'
  when title ~* '\m(intern(ship)?s?|graduate (programme|program|trainee)|in-service|work[- ]integrated learning)\M' then 'internship'
  else 'job'
end
where source_id = (select id from public.sources where slug = 'adzuna') and type = 'job';

-- 2. Pure helpers without SET clauses so Postgres can inline them per row.
create or replace function public.opportunity_status(p_closing date, p_withdrawn boolean)
returns text
language sql
stable
as $$
  select case
    when p_withdrawn then 'withdrawn'
    when p_closing is null then 'unknown'
    when p_closing < current_date then 'expired'
    when p_closing <= current_date + 14 then 'closing_soon'
    else 'open'
  end;
$$;

create or replace function public.education_rank(p text)
returns int
language sql
immutable
as $$
  select case p
    when 'grade_9' then 1 when 'grade_10' then 2 when 'grade_11' then 3 when 'matric' then 4
    when 'nqf5' then 5 when 'nqf6' then 6 when 'diploma' then 6 when 'degree' then 7
    when 'honours' then 8 when 'masters' then 9 when 'phd' then 10 else null end;
$$;

-- 3. Candidates: nearest 500 visible opportunities by the HNSW index first, then the hard filters.
create or replace function public.candidate_opportunities(p_user_id uuid, p_limit int default 40, p_only_new boolean default false)
returns table (
  id bigint,
  type text,
  title text,
  organisation text,
  location_display text,
  province text,
  salary_min numeric,
  salary_max numeric,
  salary_is_predicted boolean,
  stipend_text text,
  funding_text text,
  contract_type text,
  contract_time text,
  category_label text,
  description text,
  requirements_text text,
  eligibility jsonb,
  closing_date date,
  status text,
  posted_at timestamptz,
  distance double precision
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  p public.profiles%rowtype;
  prefs jsonb;
  facts jsonb;
  provinces text[];
  cities text[];
  remote_ok boolean;
  min_salary numeric;
  types text[];
  time_types text[];
  contract_types text[];
  opp_types text[];
  u_age int;
  u_edu int;
  u_agg numeric;
  u_study text;
  u_citizen text;
  u_unemployed boolean;
  u_income numeric;
  since timestamptz;
begin
  select * into p from public.profiles where profiles.id = p_user_id;
  if p.id is null or p.embedding is null then
    return;
  end if;

  -- Let the HNSW scan look further so filters still leave enough candidates (pgvector >= 0.8 iterates).
  perform set_config('hnsw.ef_search', '500', true);
  perform set_config('hnsw.iterative_scan', 'relaxed_order', true);

  prefs := coalesce(p.preferences, '{}'::jsonb);
  facts := coalesce(p.match_facts, '{}'::jsonb);
  provinces := array(select lower(jsonb_array_elements_text(coalesce(prefs -> 'provinces', '[]'))));
  cities := array(select lower(jsonb_array_elements_text(coalesce(prefs -> 'cities', '[]'))));
  remote_ok := coalesce((prefs ->> 'remote_ok')::boolean, false);
  min_salary := nullif(prefs ->> 'min_salary_zar', '')::numeric;
  types := array(select jsonb_array_elements_text(coalesce(prefs -> 'job_types', '[]')));
  time_types := array(select t from unnest(types) t where t in ('full_time', 'part_time'));
  contract_types := array(select t from unnest(types) t where t in ('permanent', 'contract'));
  opp_types := array(select jsonb_array_elements_text(coalesce(prefs -> 'opportunity_types',
    '["job","learnership","internship","apprenticeship","bursary","scholarship"]')));
  u_age := nullif(facts ->> 'age', '')::int;
  u_edu := nullif(facts ->> 'education_rank', '')::int;
  u_agg := nullif(facts ->> 'aggregate_percent', '')::numeric;
  u_study := facts ->> 'study_level';
  u_citizen := facts ->> 'citizenship';
  u_unemployed := (facts ->> 'unemployed')::boolean;
  u_income := nullif(facts ->> 'income_per_year', '')::numeric;
  since := case when p_only_new then coalesce(p.last_matched_at, '-infinity'::timestamptz) else '-infinity'::timestamptz end;

  return query
  with near as materialized (
    select o.id, (o.embedding operator(extensions.<=>) p.embedding)::double precision as dist
    from public.opportunities o
    where o.embedding is not null
      and o.review_status in ('approved', 'auto_approved')
      and not o.withdrawn
      and o.duplicate_of is null
      and o.type = any (opp_types)
      and o.first_seen_at > since
    order by o.embedding operator(extensions.<=>) p.embedding
    limit 500
  ),
  base as (
    select o.*, n.dist
    from near n
    join public.opportunities_public o on o.id = n.id
    where (o.closing_date is not null or o.posted_at is null or o.posted_at > now() - interval '30 days')
      and (
        (cardinality(provinces) = 0 and cardinality(cities) = 0)
        or o.type in ('bursary', 'scholarship')
        or lower(o.province) = any (provinces)
        or exists (select 1 from unnest(cities) c where lower(coalesce(o.area_path, o.city, o.location_display, '')) like '%' || c || '%')
        or (remote_ok and (o.work_mode = 'remote' or o.title ~* '\m(remote|work from home|wfh)\M'))
        or (o.province is null and o.location_display is null)
      )
      and (not (o.eligibility ? 'provinces') or cardinality(provinces) = 0
           or exists (select 1 from jsonb_array_elements_text(o.eligibility -> 'provinces') ep where lower(ep) = any (provinces)))
      and (o.type <> 'job' or min_salary is null or o.salary_max is null or o.salary_is_predicted or o.salary_max >= min_salary)
      and (o.type <> 'job' or cardinality(time_types) = 0 or o.contract_time is null or o.contract_time = any (time_types))
      and (o.type <> 'job' or cardinality(contract_types) = 0 or o.contract_type is null or o.contract_type = any (contract_types))
      and (o.type not in ('learnership', 'internship', 'apprenticeship') or (
        (u_age is null or nullif(o.eligibility ->> 'min_age', '') is null or u_age >= (o.eligibility ->> 'min_age')::int)
        and (u_age is null or nullif(o.eligibility ->> 'max_age', '') is null or u_age <= (o.eligibility ->> 'max_age')::int)
        and (u_citizen is null or coalesce(o.eligibility ->> 'citizenship', 'any') = 'any'
             or (o.eligibility ->> 'citizenship' = 'sa_citizen' and u_citizen = 'sa_citizen')
             or (o.eligibility ->> 'citizenship' = 'sa_citizen_or_pr' and u_citizen in ('sa_citizen', 'permanent_resident')))
        and (u_unemployed is null or not coalesce((o.eligibility ->> 'must_be_unemployed')::boolean, false) or u_unemployed)
        and (u_edu is null or public.education_rank(o.eligibility ->> 'min_education') is null
             or public.education_rank(o.eligibility ->> 'min_education') <= u_edu)
      ))
      and (o.type not in ('bursary', 'scholarship') or (
        (u_study is null or not (o.eligibility ? 'study_level') or jsonb_array_length(o.eligibility -> 'study_level') = 0
         or (o.eligibility -> 'study_level') ? u_study)
        and (u_agg is null or nullif(o.eligibility ->> 'min_aggregate_percent', '') is null
             or u_agg >= (o.eligibility ->> 'min_aggregate_percent')::numeric)
        and (not (facts ? 'marks') or not (o.eligibility ? 'subjects_required') or not exists (
          select 1 from jsonb_array_elements(o.eligibility -> 'subjects_required') sr
          where nullif(sr ->> 'min_percent', '') is not null
            and (facts -> 'marks') ? (sr ->> 'subject')
            and ((facts -> 'marks' ->> (sr ->> 'subject'))::numeric < (sr ->> 'min_percent')::numeric)
        ))
        and (u_income is null or nullif(o.eligibility ->> 'household_income_max_zar_per_year', '') is null
             or u_income <= (o.eligibility ->> 'household_income_max_zar_per_year')::numeric)
      ))
      and not exists (select 1 from public.matches m where m.user_id = p_user_id and m.job_id = o.id)
  ),
  ranked as (
    select b.*, row_number() over (partition by b.type, (b.status = 'expired') order by b.dist) as rn
    from base b
  )
  select r.id, r.type, r.title, r.organisation, r.location_display, r.province, r.salary_min, r.salary_max,
    r.salary_is_predicted, r.stipend_text, r.funding_text, r.contract_type, r.contract_time, r.category_label,
    r.description, r.requirements_text, r.eligibility, r.closing_date, r.status, r.posted_at, r.dist
  from ranked r
  where r.status <> 'expired' or r.rn <= 3
  order by (r.status = 'expired'), r.dist
  limit p_limit;
end;
$$;
