-- Mehlo recommended a postgraduate bursary to a matric learner: its search didn't say who each
-- listing is for. Return the study level and field so it can check the fit.
drop function public.mehlo_search(text, text[], int);
create function public.mehlo_search(p_query text, p_types text[] default null, p_limit int default 8)
returns table (
  id bigint, type text, title text, organisation text, location_display text,
  closing_date date, days_left int, funding_text text, stipend_text text,
  degree_level text, field_of_study_text text, who_for text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  tsq tsquery;
begin
  select to_tsquery('english', string_agg(w || ':*', ' | '))
  into tsq
  from unnest(regexp_split_to_array(lower(regexp_replace(coalesce(p_query, ''), '[^[:alnum:][:space:]]', ' ', 'g')), '\s+')) w
  where length(w) > 2
    and w not in ('bursary', 'bursaries', 'scholarship', 'scholarships', 'learnership', 'learnerships', 'internship',
                  'internships', 'job', 'jobs', 'the', 'and', 'for', 'south', 'africa');
  return query
  select o.id, o.type, o.title, o.organisation, o.location_display, o.closing_date,
    (o.closing_date - current_date)::int, o.funding_text, o.stipend_text,
    o.degree_level::text, o.field_of_study_text,
    left(coalesce(o.requirements_text, o.eligibility::text, ''), 300)
  from public.opportunities o
  where o.review_status in ('approved', 'auto_approved')
    and o.duplicate_of is null and not o.withdrawn
    and (o.closing_date >= current_date or (o.closing_date is null and o.posted_at > now() - interval '30 days'))
    and (p_types is null or cardinality(p_types) = 0 or o.type = any (p_types))
    and (tsq is null or o.search @@ tsq)
  order by (case when tsq is null then 0 else ts_rank(o.search, tsq) end) desc, o.closing_date nulls last
  limit least(greatest(p_limit, 1), 12);
end;
$$;
revoke all on function public.mehlo_search(text, text[], int) from public, anon, authenticated;
