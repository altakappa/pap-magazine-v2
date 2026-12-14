-- 199 — 인스타 아이디 → 표시 이름(실명 후보) 표 (2026-12-14)
-- 도메니코 "근데 왜 이렇게 적게 올리고 있어?" → "전부진행"
--
-- 왜 ─────────────────────────────────────────────────────────
-- 2025년 6월 이전 화보의 크레딧 이름은 실명이 아니라 인스타 아이디를 붙여 쓴 것이다
-- (예: @leowhicher → "Leowhicher"). models.com 은 실명으로만 사람을 찾을 수 있어서,
-- 옛 화보 아이디 6,808개 중 4,273개(63%)가 조회조차 안 됐다.
-- 이 표는 그 아이디의 인스타 '표시 이름'을 받아 적어 두는 공책이다.
-- 채우는 쪽: api/cron/ig-handle-names.js (30분마다 10개씩, business_discovery).
-- 읽는 쪽: models.com 업로드 회차(볼트 45_Business/models-com-업로드-대장.md).
--
-- · 덧붙이기만 한다. 기존 표·행은 건드리지 않는다.
-- · 공개된 표시 이름만 담는다. RLS 를 켜고 정책을 두지 않는다(= 서비스 롤만 읽고 쓴다).
-- · 다시 돌려도 안전하다(IF NOT EXISTS · ON CONFLICT DO NOTHING).

CREATE TABLE IF NOT EXISTS public.ig_handle_names (
  handle        text PRIMARY KEY,                 -- 소문자, @ 없음
  name          text,                             -- 인스타 표시 이름 원문
  name_clean    text,                             -- 이모지·직함 꼬리를 뗀 이름 후보
  name_ok       boolean NOT NULL DEFAULT false,   -- 사람 이름처럼 보이는가(라틴 문자 2~4 단어)
  status        text NOT NULL DEFAULT 'pending',  -- pending | ok | no_name | not_found | error
  attempts      integer NOT NULL DEFAULT 0,
  last_error    text,
  source_latest date,                             -- 이 아이디가 나온 가장 최근 화보 날짜(최신부터 처리)
  checked_at    timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ig_handle_names_queue_idx
  ON public.ig_handle_names (status, attempts, source_latest DESC);

ALTER TABLE public.ig_handle_names ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE public.ig_handle_names IS '옛 화보 크레딧의 인스타 아이디 → 표시 이름. models.com 이름 조회용. 채움: cron/ig-handle-names';

-- 씨앗: 옛 형식 크레딧([{r, h:[{n, id}]}]) 중 이름이 한 단어인 사람 크레딧의 아이디.
-- 여러 단어 이름(alec.buca → "Alec Buca")은 이미 조회가 되므로 넣지 않는다.
INSERT INTO public.ig_handle_names (handle, source_latest)
SELECT hd, max(published_date)
FROM (
  SELECT lower(regexp_replace(h->>'id', '^@', '')) AS hd, e.published_date
  FROM public.editorials e,
       jsonb_array_elements(e.credits::jsonb) cr,
       jsonb_array_elements(cr->'h') h
  WHERE e.published_date IS NOT NULL
    AND e.status = 'published'
    AND jsonb_typeof(cr->'h') = 'array'
    AND NOT ((cr->>'r') ~* 'fashion by|special|agency|management|brand|jewel|shoes|location')
    AND (h->>'n') !~ ' '
) t
WHERE hd ~ '^[a-z0-9._]{1,30}$'
GROUP BY hd
ON CONFLICT (handle) DO NOTHING;
