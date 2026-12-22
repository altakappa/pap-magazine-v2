-- 201 — 서브미션 패션 필름 자동 처리 대기열 (2026-12-22)
-- 도메니코: "에디토리얼 발행을 누르면 너가 비디오를 다운받아서 비디오의 가장 앞에 PAP 로고를 2초간
--           떴다가 사라지게 삽입하고 유튜브에 크레딧과 설명과 함께 올린다음에 다시 그걸 미러링해서
--           웹사이트 필름페이지에 올려주면돼"  (처리 장소: 맥미니 / 로고: 영상 위 겹치기 / 바로 공개)
--
-- 흐름 ─────────────────────────────────────────────────────
--   에디토리얼 발행(PUT) → 서브미션의 videoUrl 이 있으면 여기 한 줄(queued)
--   → 맥미니 tools/pap-film-worker.sh 가 /api/films/worker?action=next 로 가져감(claimed)
--   → 내려받기 · 로고 겹치기 · 유튜브 업로드(세션 주소는 서버가 만들어 줌)
--   → action=done → 서버가 films 에 공개 등록(done)
--
-- · 덧붙이기만 한다. 기존 표는 건드리지 않는다.
-- · RLS 를 켜고 정책을 두지 않는다(= 서비스 롤만 읽고 쓴다). 링크는 제출자의 비공개 다운로드 주소다.
-- · 다시 돌려도 안전하다(IF NOT EXISTS).

CREATE TABLE IF NOT EXISTS public.film_jobs (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  editorial_id   uuid NOT NULL UNIQUE,              -- 에디토리얼 하나에 필름 하나
  submission_id  uuid,
  source_url     text NOT NULL,                     -- 제출자가 준 링크(Swisstransfer·Dropbox·Drive·WeTransfer 등)
  status         text NOT NULL DEFAULT 'queued',    -- queued | claimed | uploading | done | failed | manual
  not_before     timestamptz,                       -- 예약 발행이면 공개 시각 전에는 처리하지 않는다
  attempts       integer NOT NULL DEFAULT 0,
  claimed_at     timestamptz,
  worker         text,
  stage          text,                              -- 마지막으로 보고된 단계(download·encode·upload …)
  youtube_id     text,
  film_id        uuid,
  bytes          bigint,
  last_error     text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS film_jobs_queue_idx ON public.film_jobs (status, not_before, created_at);

ALTER TABLE public.film_jobs ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE public.film_jobs IS '서브미션 패션 필름 → 로고 · 유튜브 · 필름 페이지 대기열. 채움: editorials PUT 발행 / 처리: 맥미니 pap-film-worker.sh + api/films/worker';
