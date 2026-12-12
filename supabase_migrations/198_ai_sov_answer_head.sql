-- 198: ai_sov_probes 에 answer_head 칸 (2026-12-13, 라이브 적용 완료, 도메니코 승인)
-- 클로드 검색 답의 앞 1,500자를 남긴다. 다른 칸(챗GPT, 검색 없는 답, 실패)은 null.
-- 왜: 12/10 회차에서 클로드는 답 5개 중 4개의 검색 결과에 PAP 주소가 있었는데 1개에서만 PAP 를 말했다.
-- 지금까지는 PAP 가 나온 답의 소개 문장(described)만 남아서, PAP 를 뺀 답이 무엇을 대신 말했는지 볼 수 없었다.
-- 140 번은 "원문 답변은 저장하지 않는다(쓸모 대비 부피가 크다)"고 했다. 그 원칙은 그대로 두고
-- 예외를 하나 둔다: 클로드 검색 칸만, 앞부분만. 한 주에 열 줄 남짓이라 부피 걱정이 없다.
-- 판정(present, rivals, desc_ok)에는 쓰지 않는다. 점수 계산은 그대로다.

alter table public.ai_sov_probes add column if not exists answer_head text;
comment on column public.ai_sov_probes.answer_head is '클로드 검색 답의 앞 1,500자. 다른 칸은 null. 판정에는 쓰지 않는다. 2026-12-13 추가: PAP 페이지를 읽고도 PAP 를 뺀 답이 무엇을 대신 말했는지 보려고.';
