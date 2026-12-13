-- 198 — 웹 전용 기사 표시 (2026-12-13)
-- 도메니코 "웹사이트 전용 기사들은 홈화면에는 띄우지 말고 아티클 페이지에서만 볼 수 있게"
--
-- · web_only = true  → 인스타그램에 올리지 않는 웹 전용 기사(주로 셀럽 기사).
--   홈 '최신기사' 캐러셀에서만 빠진다. 아티클 목록(/articles)·개별 기사(/article/:slug)·
--   사이트맵·검색에는 그대로 나온다.
-- · 덧붙이기만 한다. 기존 행은 전부 false(= 지금과 똑같이 홈에 나옴).
-- · ⚠ 이 마이그레이션을 먼저 적용한 뒤 코드를 배포한다. 코드는 열이 없을 때 web_only 를
--   빼고 다시 읽도록 되어 있어 사이트가 멈추지는 않지만, 그동안 플래그는 저장되지 않는다.

ALTER TABLE public.articles
  ADD COLUMN IF NOT EXISTS web_only boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.articles.web_only IS '웹 전용 기사(인스타그램 미게시). true 면 홈 최신기사 캐러셀에서 제외, 아티클 목록·상세에는 노출';
