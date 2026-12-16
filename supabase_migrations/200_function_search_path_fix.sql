-- ──────────────────────────────────────────────────────────────────────
-- 200 — Supabase 보안 점검 WARN "function_search_path_mutable" 11건 정리
-- 2026-12-16 도메니코 요청 ([Supabase 보안 경고 13건 정리]).
--
-- 무엇을: 아래 11개 함수의 search_path 를 public, pg_temp 로 고정한다.
-- 왜: search_path 가 비어 있으면, 호출하는 쪽 세션의 search_path 에 따라
--     같은 이름의 다른 표·함수를 집어 쓸 수 있다(이름 가로채기).
-- 안전 근거(적용 전 본문을 모두 읽고 확인):
--   · 11개 모두 public 의 표(editorials, articles, seo_translations,
--     image_migration_failures)와 pg_catalog 기본 함수만 쓴다.
--   · vector, extensions 스키마, auth 스키마를 쓰는 함수는 없다.
--   · 함수 본문은 바꾸지 않는다. 설정 한 줄만 붙인다.
-- 손대지 않은 것: is_admin() (이미 search_path 고정됨, 권한 건은 보고만),
--   vector 확장 위치(옮기지 않음, 영향 범위만 보고).
-- 되돌리기: ALTER FUNCTION public.<이름>(<인자>) RESET search_path;
-- ──────────────────────────────────────────────────────────────────────

ALTER FUNCTION public.short_desc_editorials(integer)            SET search_path = public, pg_temp;
ALTER FUNCTION public.top_contributors(integer)                 SET search_path = public, pg_temp;
ALTER FUNCTION public.contributor_editorials(text)              SET search_path = public, pg_temp;
ALTER FUNCTION public.contributor_counts(text[])                SET search_path = public, pg_temp;
ALTER FUNCTION public.external_image_editorials(integer)        SET search_path = public, pg_temp;
ALTER FUNCTION public.editorials_fill_title_en()                SET search_path = public, pg_temp;
ALTER FUNCTION public.editorials_seo_defaults()                 SET search_path = public, pg_temp;
ALTER FUNCTION public.translate_health_stats(integer)           SET search_path = public, pg_temp;
ALTER FUNCTION public.seo_translate_queue(text, text, integer, integer, integer, integer)
  SET search_path = public, pg_temp;
ALTER FUNCTION public.seo_translate_counts(text, text, integer, integer, date, integer)
  SET search_path = public, pg_temp;
ALTER FUNCTION public.seo_translate_queue_article(text, integer, integer, integer, date, integer)
  SET search_path = public, pg_temp;
