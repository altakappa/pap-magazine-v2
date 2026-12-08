-- 197 — 아티클 기고 심사: 보완 요청 + 정해진 사유 항목 (2026-12-08)
-- 도메니코 "홈페이지 아티클 기고시 수정 피드백이나 거절 항목이 필요해"
--
-- · status 에 'revision' 이 새로 쓰인다 (status 는 text 이고 CHECK 제약이 없다 → 스키마 변경 불필요)
-- · review_reasons : 관리자가 체크한 사유 코드 배열. 문장은 api/_lib/articleReviewReasons.js 가 회원 언어로 만든다
-- · revision_count / resubmitted_at : 보완 후 재제출 횟수와 마지막 재제출 시각
-- 덧붙이기만 한다. 기존 행은 기본값으로 채워진다 (review_reasons='[]', revision_count=0).

ALTER TABLE public.article_submissions
  ADD COLUMN IF NOT EXISTS review_reasons jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS revision_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS resubmitted_at timestamptz;

COMMENT ON COLUMN public.article_submissions.review_reasons IS '심사 사유 코드 배열 (articleReviewReasons.js CODES)';
COMMENT ON COLUMN public.article_submissions.revision_count IS '보완 요청 후 재제출 횟수';
COMMENT ON COLUMN public.article_submissions.resubmitted_at IS '마지막 재제출 시각';
