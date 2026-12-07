-- 195: 주제 묶음 페이지 (/topic/:slug) 용 읽기 함수 2개 (2026-12-08, 라이브 적용 완료)
-- 지어낸 글이 아니라 이미 발행한 기사를 인물·브랜드·행사 태그별로 모아 보여 주는 페이지다.
-- 어떤 태그가 어느 묶음인지는 api/_lib/topicHubs.js 의 허용 목록이 정한다(자동으로 늘지 않는다).
-- 태그 다듬기(소문자, 앞뒤 공백, 여러 칸 공백)는 여기 한 곳에서만 한다.

create or replace function public.topic_hub_stats(p_map jsonb)
returns table(slug text, n bigint, first_date date, last_date date)
language sql stable
set search_path = public
as $$
  with m as (select key as variant, value as slug from jsonb_each_text(p_map)),
  hit as (
    select distinct a.id, a.published_date, m.slug
    from public.articles a
    cross join lateral jsonb_array_elements_text(
      case when jsonb_typeof(a.tags) = 'array' then a.tags else '[]'::jsonb end) x
    join m on m.variant = regexp_replace(lower(btrim(x)), '\s+', ' ', 'g')
    where a.status = 'published' and a.slug is not null
  )
  select hit.slug, count(*), min(hit.published_date)::date, max(hit.published_date)::date
  from hit group by hit.slug
$$;

create or replace function public.topic_hub_articles(p_tags text[], p_limit integer default 200)
returns table(id uuid, slug text, title text, title_en text, published_date date, thumbnail_url text, tags jsonb)
language sql stable
set search_path = public
as $$
  select a.id, a.slug::text, a.title::text, a.title_en::text, a.published_date::date, a.thumbnail_url::text, a.tags
  from public.articles a
  where a.status = 'published' and a.slug is not null
    and exists (
      select 1 from jsonb_array_elements_text(
        case when jsonb_typeof(a.tags) = 'array' then a.tags else '[]'::jsonb end) x
      where regexp_replace(lower(btrim(x)), '\s+', ' ', 'g') = any(p_tags)
    )
  order by a.published_date desc nulls last, a.created_at desc
  limit greatest(least(coalesce(p_limit, 200), 300), 1)
$$;

revoke all on function public.topic_hub_stats(jsonb) from public, anon, authenticated;
revoke all on function public.topic_hub_articles(text[], integer) from public, anon, authenticated;
grant execute on function public.topic_hub_stats(jsonb) to service_role;
grant execute on function public.topic_hub_articles(text[], integer) to service_role;
