-- 196: ai_sov_probes 에 sources 칸 (2026-12-08, 라이브 적용 완료)
-- citations = 답에 실제로 인용한 주소, sources = 검색이 가져온 결과 주소(인용 여부와 무관).
-- 왜: 최근 28일 클로드 검색 답 51개 중 citations 가 잡힌 것은 5개뿐이었다. PAP 가 클로드 검색에서
-- 15/51 로 밀리는데(챗GPT 검색은 20/22) 클로드가 무엇을 읽고 답했는지 볼 수 없었다.
-- 판정(present, rivals)에는 쓰지 않는다. 점수 계산은 그대로다.

alter table public.ai_sov_probes add column if not exists sources text[];
comment on column public.ai_sov_probes.sources is '검색 모드에서 엔진이 검색해 가져온 결과 주소(인용 여부와 무관). citations 는 답에 실제로 인용한 주소. 2026-12-08 추가: 클로드 검색 답 51개 중 5개에서만 citations 가 잡혀 무엇을 읽는지 볼 수 없었다.';
