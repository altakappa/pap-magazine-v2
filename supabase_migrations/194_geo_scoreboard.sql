-- 194: GEO 점수판 (2026-12-08, 라이브 적용 완료)
-- 목표(도메니코 2026-12-08): AI 답에서 다른 매거진 이름이 불린 횟수의 합 = PAP 이 불린 횟수.
-- 읽기 전용 보기 2개. 원본은 ai_sov_probes (월요일 core 8문항, 금요일 target 6문항, 엔진·모드 4칸).
-- 한 회차 = 월요일에 시작하는 한 주. 기준 문서: 볼트 60_Agents/SEO-GEO-학습-루프.md

create or replace view public.geo_scoreboard_weekly
with (security_invoker = true) as
with p as (
  select date_trunc('week', day)::date as wk, present, mode, engine,
         coalesce(cardinality(rivals), 0) as rival_n
  from public.ai_sov_probes
  where error is null
),
r as (
  select date_trunc('week', day)::date as wk, lower(btrim(x)) as rival, count(*) as n
  from public.ai_sov_probes, unnest(rivals) x
  where error is null
  group by 1, 2
),
top as (
  select distinct on (wk) wk, rival as top_rival, n as top_rival_mentions
  from r order by wk, n desc, rival
)
select p.wk,
       count(*)                                              as probes,
       count(*) filter (where p.present)                     as pap_mentions,
       sum(p.rival_n)                                        as rival_mentions,
       (select count(*) from r where r.wk = p.wk)            as rival_names,
       round(100.0 * count(*) filter (where p.present) / nullif(sum(p.rival_n), 0), 1) as pap_vs_rivals_pct,
       round(100.0 * count(*) filter (where p.present) / count(*), 1)                  as presence_pct,
       count(*) filter (where p.mode = 'search')                       as search_probes,
       count(*) filter (where p.mode = 'search' and p.present)         as search_pap,
       count(*) filter (where p.mode = 'pretrain')                     as pretrain_probes,
       count(*) filter (where p.mode = 'pretrain' and p.present)       as pretrain_pap,
       t.top_rival, t.top_rival_mentions
from p left join top t on t.wk = p.wk
group by p.wk, t.top_rival, t.top_rival_mentions;

create or replace view public.geo_scoreboard_question_28d
with (security_invoker = true) as
select question_key, lang,
       count(*)                                   as probes,
       count(*) filter (where present)            as pap_mentions,
       sum(coalesce(cardinality(rivals), 0))      as rival_mentions,
       count(*) filter (where not present)        as pap_absent,
       count(*) filter (where mode = 'search')                 as search_probes,
       count(*) filter (where mode = 'search' and present)     as search_pap,
       count(*) filter (where present and desc_ok is false)    as described_wrong
from public.ai_sov_probes
where error is null and day >= current_date - 28
group by question_key, lang;

revoke all on public.geo_scoreboard_weekly from anon, authenticated;
revoke all on public.geo_scoreboard_question_28d from anon, authenticated;
grant select on public.geo_scoreboard_weekly to service_role;
grant select on public.geo_scoreboard_question_28d to service_role;

comment on view public.geo_scoreboard_weekly is 'GEO 점수판(주간). 목표: pap_mentions = rival_mentions (pap_vs_rivals_pct = 100). 2026-12-08';
comment on view public.geo_scoreboard_question_28d is 'GEO 점수판(질문별, 최근 28일). 어느 질문에서 밀리는지 본다. 2026-12-08';
