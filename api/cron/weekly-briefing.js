/**
 * PAP Magazine — 주간 경영 브리핑 크론 (guide/AUTOMATION_PROMPTS_ADVANCED.md 06)
 * Route: /api/cron/weekly-briefing  (vercel.json: 매주 월 07:30 KST = 일 22:30 UTC)
 *
 * 데일리 진단(growth_reports)이 "오늘 뭐가 문제인가"라면,
 * 주간 브리핑은 "이번 주는 어떤 한 주였고 다음 주엔 무엇에 베팅하나"의 서사.
 *
 * 흐름:
 *   1. 지난 7일 growth_reports + 그 전 7일 (전주 비교)
 *   2. growth_events (지난 14일 이벤트 + 검증 기한 도래 결정)
 *   3. affiliate_clicks 주간 집계 (수익 신호)
 *   4. Claude 가 '한 문장 → 잘된 것 2/안된 것 2 → 원인 → 다음 주 베팅 1개
 *      → 대표 결정 요청(예/아니오 질문 최대 3개)' 구조로 생성
 *   5. weekly_briefings upsert (week_start 기준 주 1건)
 *
 * 수동 트리거: 관리자 토큰 POST 허용.
 */

const { claudeModel } = require('../_lib/claudeModel');
const { readDiagnosis, diagnosisNote, MAX_OUT, TIMEOUT_MS } = require('../_lib/briefingAi'); // 2026-12-31 빈 답을 성공으로 넘기지 않는다
const { bearerOk } = require('../_lib/secretCompare');
const { reportAiResponse } = require('../_lib/aiCreditWatch');   // AI 장애 알림 (2026-07-30)
const { supabaseAdmin } = require('../_lib/supabase');
const { affiliateClickLine } = require('../_lib/clickGuard'); // 2026-11-15 크롤러 의심 표시
const { withCronGuard } = require('../_lib/cronGuard');
const { requireAdmin } = require('../_lib/auth');
const { sendEmail } = require('../_lib/email');
const { briefingEmailHtml, weeklyBriefingRecipients } = require('../_lib/mdEmail');
// 2026-08-08 — 성장 가이드라인 6번: 채널 성적은 "두 도달점(IG·웹)으로 몇 명을
// 보냈나"로만 잰다. 결정론 집계(AI 아님)라 서사 생성이 실패해도 성적표는 나간다.
const { buildChannelScorecard, renderScorecardMd } = require('../_lib/channelScorecard');
// 2026-08-22 — IG 일별 장부. 팔로워 증가의 61% 가 게시물로 설명 안 되는데
// (릴스는 인스타가 per-media 지표를 안 줌 — 확정), 그 사각지대를 하루 단위
// 잔차로 재는 유일한 계기다. 성적표와 같은 원칙: 결정론 집계라 AI 가 죽어도 나간다.
const { buildIgLedger, renderIgLedgerMd } = require('../_lib/igLedger');
// 2026-09-07 — 소재 유형별 성적표 (히트·팔로우를 만드는 소재를 매주 같은 자로)
const { buildIgContentMix, renderContentMixMd } = require('../_lib/igContentMix');
/* 2026-08-28 — AI 답변 점유율. 교재 8장("클릭이 아니라 점유율")이 비어 있었다.
   **읽기만 한다** — 수집은 별도 주간 크론(ai-sov-probe)이 40분 먼저 끝낸다.
   프로브는 32콜(웹검색 포함)이라 브리핑 함수 안에서 돌리면 브리핑이 인질이 된다. */
const { buildSovReport, renderSovMd } = require('../_lib/aiVisibility');
const { buildPublishLedger, renderPublishLedgerMd } = require('../_lib/publishLedger');
const { buildSubscribeFunnel, renderSubscribeFunnelMd } = require('../_lib/subscribeFunnelLedger'); // 2026-10-02 구독 출처별 전환
/* 2026-10-19 — 추세·계절 맥락. 10/19 브리핑이 파리 패션위크가 끝난 주를 "ChatGPT 유입 40% 붕괴,
   랭킹 재조정" 으로 읽고 근거 없는 베팅(기사 말미 '관련 질문 3개' 삽입)을 걸었다. 9/21 과 같은 병:
   7일 두 점만 보면 성수기 끝이 붕괴로 보인다. 6주 표 + 행사 달력 + 기사당 효율 + 선행지표를 같이 넘긴다. */
const { buildTrendContext, renderTrendMd } = require('../_lib/trendContext');

const SYSTEM = [
  '너는 PAP 매거진(아트 기반 패션·뷰티·컬쳐 디지털 매거진, IG @pap_magazine 38만, 웹 pap-magazine.com, 자매지 페퍼릿 @pepperitmag 14만 — 두 매체 지표는 절대 합산 금지)의 주간 경영 브리핑을 쓰는 전략 컨설턴트다.',
  '입력: 지난 7일 데일리 감사 요약 배열, 전주 7일 요약 배열, 운영 이벤트 로그, 어필리에이트 클릭 수, **발행 장부**.',
  '',
  '발행 장부 규칙 (2026-09-21 신설 — 이걸 안 지키면 9/21 사고가 반복된다):',
  '· 발행 장부는 DB 실측이다. 채널별로 우리가 실제로 내보낸 건수가 들어 있다.',
  '· 따라서 "발행이 멈췄나" "포스팅이 중단됐나" 를 **추측하지 마라**. 장부를 읽어라.',
  '· 발행량이 그대로인데 유입이 줄었으면 그건 발행 문제가 아니다. 그렇게 쓰라 —',
  '  "같은 양을 내보냈는데 유입만 줄었다" 가 훨씬 유용한 문장이다.',
  '· 장부에 error 가 있는 채널은 **0건이 아니라 모르는 것**이다. 0으로 읽지 마라.',
  '· 발행량 회복을 베팅으로 제안하려면 장부에서 실제로 줄어든 것을 먼저 보여라.',
  '',
  '추세·계절 규칙 (2026-10-19 신설 — 10/19 브리핑이 패션위크 끝을 "붕괴"로 읽었다):',
  '· 7일 vs 전 7일은 두 점이다. 유입이 크게 변했으면 **추세·계절 맥락 표(6주)** 를 먼저 읽어라.',
  '· 전주가 행사 창(패션위크 등) 안이었으면 이번 주 하락은 "성수기 종료" 다. 기준선(행사 없는 주 중앙값)과 비교해 쓰라.',
  '· 기사당 유입이 그대로면 효율 문제가 아니다. 기사 수가 줄어서 유입이 준 것이다. 그렇게 쓰라.',
  '· "챗GPT가 글 읽은 횟수" 가 안 줄었으면 "랭킹에서 밀렸다" 는 가설은 쓰지 마라. 선행지표가 반대다.',
  '· AI 답변 점유율은 **같은 질문끼리** 비교한 값(sovSameKeys)만 전회 대비로 쓴다. 질문이 추가된 회차의 전체 비율 변화는 분모 변화다.',
  '· 꼼수 금지: 기사에 질문 문장을 끼워 넣기, 발행량만 늘리기 같은 베팅은 제안하지 않는다. 자료 9장 원칙.',
  '',
  '숫자 읽기 규칙 (2026-11-02 신설 — 11/02 브리핑이 세 숫자를 잘못 읽어 틀린 결정 요청을 냈다):',
  '· "웹 → 인스타그램 (ig-out)" 은 웹사이트에서 인스타로 **나간** 클릭이다. 인스타에서 웹으로 들어온 유입이 아니다.',
  '  둘을 나눠 "전환율" 을 만들지 마라. 방향이 반대인 숫자다.',
  '· 같은 지표가 두 표에서 다르면(예: 채널 성적표 chatgpt 894 vs 추세 표 0) **계측 장애로 단정하지 마라**.',
  '  두 표의 기간·집계 방식이 다르거나 집계 버그일 수 있다. "숫자가 서로 안 맞는다 — 확인 필요" 로 쓰라.',
  '· AI 답변 점유율 표의 "서술 정확도" 는 답변 성공률이 아니다. 점유율 칸의 숫자만 점유율이다.',
  '',
  '출력 (한국어 마크다운, 구조 고정):',
  '# 주간 브리핑 — {week_start} 주',
  '## 이번 주의 한 문장',
  '(이번 주를 정의하는 단 한 문장.)',
  '## 잘된 것 2 / 안된 것 2',
  '(각각 수치 근거 필수. 전주 대비 변화율 계산해 인용.)',
  '## 원인 분석',
  '(지표 변화를 **발행 장부부터** 대조하고, 그 다음 이벤트 로그와 대조해 가설을 랭킹.',
  ' 발행 장부로 이미 배제되는 가설은 쓰지 않는다. 이벤트 로그에 없는 원인만 "미기록 요인 가능성"으로 표시.)',
  '## 다음 주의 베팅 1개',
  '(리소스를 집중할 단 하나. 무엇을 — 왜 지금 — 성공 판정 기준(수치)까지.)',
  '## 대표 결정 요청',
  '(도메니코가 예/아니오로 답할 수 있는 질문 최대 3개. 없으면 "없음". 검증 기한이 지난 과거 결정이 입력에 있으면 반드시 1번 질문으로 회수한다.)',
  '',
  '원칙: 숫자는 근거로만, 서사가 주인공. 데이터에 없는 것은 지어내지 않는다. 1인 운영 규모에 맞는 실행 크기.',
].join('\n');

function kstDate(offsetDays) {
  return new Date(Date.now() + 9 * 3600 * 1000 - (offsetDays || 0) * 86400000).toISOString().slice(0, 10);
}

module.exports = withCronGuard('weekly-briefing', async function handler(req, res) {
  const auth = (req.headers && req.headers['authorization']) || '';
  const cronOk = bearerOk(auth, process.env.CRON_SECRET); // 2026-09-04 timing-safe
  if (!cronOk) {
    const user = await requireAdmin(req, res);
    if (!user) return;
  }
  if (!process.env.ANTHROPIC_API_KEY) return res.status(503).json({ error: 'ANTHROPIC_API_KEY 미설정' });

  try {
    const today = kstDate(0);
    const d7 = kstDate(7);
    const d14 = kstDate(14);
    // 이번 주 월요일 (KST) — 실행 시점이 월요일이므로 오늘이 곧 week_start
    const now = new Date(Date.now() + 9 * 3600 * 1000);
    const dow = now.getUTCDay(); // KST 보정된 요일
    const weekStart = kstDate(dow === 0 ? 6 : dow - 1);

    const [reports, events, clicks, clicksMobile] = await Promise.all([
      supabaseAdmin.from('growth_reports').select('report_date, audit')
        .gte('report_date', d14).order('report_date', { ascending: true }).limit(20),
      supabaseAdmin.from('growth_events').select('event_date, kind, title, detail, expected, review_date, outcome')
        .gte('event_date', d14).order('event_date', { ascending: true }).limit(50),
      // 2026-08-17 — 컬럼명 버그 수정. 이 테이블의 시각 컬럼은 clicked_at 인데
      // created_at 으로 걸러서 쿼리가 조용히 실패 → count null → '클릭 0건'으로
      // 브리핑에 실렸다 (실제 7일 클릭 773건). 존재하지 않는 컬럼은 에러가
      // 나야지 0이 되면 안 된다 — 아래 error 체크도 함께 추가.
      // 2026-08-17 ② — 원본이 아니라 인간필터 뷰(127)를 센다. 8월 초 봇
      // 함대가 어필리에이트 클릭의 70%를 만들었다.
      // 2026-08-17 ③ — counted=true + 리퍼러 있는 클릭만: 크롤러 직접 히트
      // (리퍼러 없음, 7일 773건 중 731건)와 24h 중복은 유효 클릭이 아니다.
      supabaseAdmin.from('affiliate_clicks_human').select('*', { count: 'exact', head: true })
        .eq('counted', true).not('referrer_path', 'is', null)
        .gte('clicked_at', new Date(Date.now() - 7 * 86400000).toISOString()),
      // 2026-11-15 — 같은 조건에서 휴대폰만 따로 센다. 11월의 새 크롤러는 리퍼러를
      // 달고 와서 위 필터를 통과한다 (30일 유효 7,057건 중 3,241건이 매일 00시 UTC
      // 폭주, 휴대폰 0건). 이 줄을 "브랜드 클릭 7배 성장"으로 읽고 수익 계획을
      // 세웠다가 철회했다. 숫자 옆에 휴대폰 몫을 같이 실어 AI 도 사람도 속지 않게 한다.
      supabaseAdmin.from('affiliate_clicks_human').select('*', { count: 'exact', head: true })
        .eq('counted', true).not('referrer_path', 'is', null).eq('device_type', 'mobile')
        .gte('clicked_at', new Date(Date.now() - 7 * 86400000).toISOString()),
    ]);
    const clicksMobileN = (clicksMobile && !clicksMobile.error) ? (clicksMobile.count || 0) : null;

    // 채널 성적표 — 실패해도 브리핑 본체를 막지 않는다 (best-effort).
    let scorecard = null;
    try { scorecard = await buildChannelScorecard(Date.now()); }
    catch (e) { console.warn('[weekly-briefing] scorecard failed:', e && e.message); }

    // IG 일별 장부 — best-effort, 실패해도 브리핑 본체를 막지 않는다.
    let igLedger = null;
    try { igLedger = await buildIgLedger(28); }
    catch (e) { console.warn('[weekly-briefing] igLedger failed:', e && e.message); }

    // IG 소재 유형별 성적표 — best-effort (2026-09-07)
    let contentMix = null;
    try { contentMix = await buildIgContentMix(Date.now()); }
    catch (e) { console.warn('[weekly-briefing] contentMix failed:', e && e.message); }

    /* 발행 장부 — 2026-09-21 신설. best-effort 지만 **가장 먼저** 넘긴다.
       유입이 떨어졌을 때 "우리가 덜 내보냈나" 를 AI 가 추측으로 채우는 것을
       막는 것이 목적이다. 9/21 브리핑이 그 추측으로 한 주를 통째로 날렸다. */
    let pubLedger = null;
    try { pubLedger = await buildPublishLedger(); }
    catch (e) { console.warn('[weekly-briefing] publishLedger failed:', e && e.message); }

    // 구독 출처별 전환 — best-effort (2026-10-02). 10/1~10/2 에 만든 문들이 실제로 결제를 만드는지.
    let subFunnel = null;
    try { subFunnel = await buildSubscribeFunnel({ days: 28 }); }
    catch (e) { console.warn('[weekly-briefing] subscribeFunnel failed:', e && e.message); }

    // 추세·계절 맥락 — best-effort (2026-10-19). 실패해도 브리핑 본체를 막지 않는다.
    let trend = null;
    try { trend = await buildTrendContext({ weeks: 10 }); }
    catch (e) { console.warn('[weekly-briefing] trendContext failed:', e && e.message); }

    // AI 답변 점유율 — best-effort. DB 읽기뿐이라 싸다. 기록이 없으면 null.
    let sov = null;
    try { sov = await buildSovReport({ days: 60 }); }
    catch (e) { console.warn('[weekly-briefing] sov failed:', e && e.message); }

    const rows = reports.data || [];
    const thisWeek = rows.filter((r) => r.report_date >= d7).map((r) => ({ d: r.report_date, s: r.audit && r.audit.summary }));
    const lastWeek = rows.filter((r) => r.report_date < d7).map((r) => ({ d: r.report_date, s: r.audit && r.audit.summary }));
    const evs = events.data || [];
    const dueDecisions = evs.filter((e) => e.kind === 'decision' && !e.outcome && e.review_date && e.review_date <= today);

    const userMsg = [
      'week_start: ' + weekStart,
      /* 맨 앞에 둔다. AI 가 원인을 찾을 때 가장 먼저 읽어야 하는 표다. */
      '발행 장부(우리가 내보낸 양 — 7일 vs 전 7일. error 가 있으면 0이 아니라 모르는 것):',
      JSON.stringify((pubLedger && pubLedger.rows) || []),
      /* 발행 장부 바로 다음. "유입이 왜 변했나" 를 두 점이 아니라 6주로 보게 한다. */
      '추세·계절 맥락(주별 chatgpt 유입·웹 기사·기사당 유입·챗GPT가 글 읽은 횟수·행사 창. baseline=행사 없는 주 중앙값):',
      JSON.stringify(trend ? { baseline: trend.baseline, upcoming: trend.upcoming, rows: trend.rows } : {}),
      '이번 주 데일리 요약(' + thisWeek.length + '일):', JSON.stringify(thisWeek),
      '전주 데일리 요약(' + lastWeek.length + '일):', JSON.stringify(lastWeek),
      '운영 이벤트 로그(14일):', JSON.stringify(evs),
      '검증 기한 도래한 미검증 결정:', JSON.stringify(dueDecisions),
      '어필리에이트 클릭(7일): ' + (clicks.error ? '집계 실패(0 아님 — 원인 확인 필요)' : affiliateClickLine(clicks.count || 0, clicksMobileN)),
      // 성적표 원자료도 AI 서사의 근거로 넘긴다 (표 자체는 아래에서 결정론으로 붙는다).
      '채널 성적표(7일 vs 전 7일 — 두 도달점 유입):', JSON.stringify(scorecard || {}),
      'IG 일별 장부 요약(28일 — 팔로워 증가 출처, 잔차=릴스·스토리·프로필):',
      JSON.stringify((igLedger && igLedger.summary) || {}),
      // SoV 도 서사의 근거로 넘긴다 (표 자체는 아래에서 결정론으로 붙는다).
      'AI 답변 점유율(학습 레이어=웹검색 끔 / 답변 레이어=웹검색 켬 — 절대 합산 금지):',
      JSON.stringify(sov || {}),
      '구독 출처별 전환(28일 — 조회 utm → 14일 안 결제 귀속. 표본 작음, 순위만):',
      JSON.stringify(subFunnel || {}),
    ].join('\n');

    const model = claudeModel(process.env.ANTHROPIC_MODEL);
    let briefing = null;
    let aiError = null;
    let aiShape = null;
    try {
      const resp = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model, max_tokens: MAX_OUT, system: SYSTEM, messages: [{ role: 'user', content: userMsg }] }),
        signal: AbortSignal.timeout(TIMEOUT_MS), // maxDuration 120s (전역 글롭 — 개별 functions 키 금지)
      });
      if (!resp.ok) { await reportAiResponse(resp, 'weekly-briefing'); throw new Error('Claude ' + resp.status); }
      const j = await resp.json();
      const got = readDiagnosis(j);
      briefing = got.text; aiError = got.error; aiShape = got.shape;
    } catch (err) {
      aiError = String(err && err.message || err);
    }

    /* 성적표를 브리핑 뒤에 결정론으로 덧붙인다. AI 가 죽었으면(briefing null)
       성적표 단독으로라도 내보낸다 — 숫자는 AI 가용성에 인질 잡히지 않는다. */
    const aiOk = !!briefing; // model 필드의 실패 표기는 AI 기준을 유지
    if (scorecard) {
      const scMd = renderScorecardMd(scorecard);
      briefing = briefing ? (briefing + '\n\n---\n\n' + scMd) : scMd;
    }
    /* 발행 장부 표는 채널 성적표 **바로 뒤**에 붙인다. 유입 표를 본 직후에
       "그럼 우리가 얼마나 내보냈나" 가 바로 보여야 대조가 된다. */
    {
      const plMd = renderPublishLedgerMd(pubLedger);
      if (plMd) briefing = briefing ? (briefing + '\n\n---\n\n' + plMd) : plMd;
    }
    if (trend) {
      const trMd = renderTrendMd(trend);
      if (trMd) briefing = briefing ? (briefing + '\n\n---\n\n' + trMd) : trMd;
    }
    if (igLedger) {
      const lgMd = renderIgLedgerMd(igLedger);
      if (lgMd) briefing = briefing ? (briefing + '\n\n---\n\n' + lgMd) : lgMd;
    }
    if (contentMix) {
      const cmMd = renderContentMixMd(contentMix);
      if (cmMd) briefing = briefing ? (briefing + '\n\n---\n\n' + cmMd) : cmMd;
    }
    if (subFunnel) {
      const sfMd = renderSubscribeFunnelMd(subFunnel);
      if (sfMd) briefing = briefing ? (briefing + '\n\n---\n\n' + sfMd) : sfMd;
    }
    if (sov) {
      const sovMd = renderSovMd(sov);
      if (sovMd) briefing = briefing ? (briefing + '\n\n---\n\n' + sovMd) : sovMd;
    }

    /* 진단 글이 없으면 받는 사람에게도 말한다. 12/07~12/28 네 번은 표만 갔는데 아무 표시가 없었다. */
    if (!aiOk && briefing) {
      briefing = '> ⚠️ 이번 주는 AI 진단 글이 만들어지지 않았습니다. 아래는 자동 집계 표뿐입니다.\n\n' + briefing;
    }

    const metrics = {
      daily_reports: thisWeek.length,
      affiliate_clicks_7d: clicks.error ? null : (clicks.count || 0),
      affiliate_clicks_mobile_7d: clicksMobileN, // 2026-11-15 크롤러를 뺀 하한선
      events_14d: evs.length,
      decisions_due: dueDecisions.length,
      // 2026-08-08 — 북극성·플라이휠 수치 (대시보드 시계열용)
      inflow_7d: scorecard ? scorecard.inflow.reduce((s, r) => s + r.cur, 0) : null,
      ig_out_7d: scorecard ? scorecard.igOut.cur : null,
      new_members_7d: scorecard ? scorecard.newMembers.cur : null,
      paid_total: scorecard ? scorecard.paidTotal : null,
      // 2026-08-22 — 장부 요약 (대시보드 시계열용): 팔로워 증가·게시물 귀속·잔차
      ig_follower_delta_28d: igLedger ? igLedger.summary.totalDelta : null,
      ig_attributed_28d: igLedger ? igLedger.summary.totalAttributed : null,
      ig_residual_28d: igLedger ? igLedger.summary.totalResidual : null,
    };
    const { error } = await supabaseAdmin.from('weekly_briefings').upsert({
      week_start: weekStart, briefing, metrics,
      model: aiOk ? model : (model + (aiError ? ' (실패: ' + aiError.slice(0, 100) + ')' : '')),
    }, { onConflict: 'week_start' });
    if (error) throw error;

    // 2026-07-21 (도메니코 지시) — 주간 브리핑도 이메일 발송.
    // 기존엔 weekly_briefings 저장만 해서 대시보드를 열어봐야 했다. 데일리와
    // 2026-09-21 — 수신자를 DIGEST_TO 에서 떼어냈다(도메니코 지시: 주간 브리핑은
    // 본인 메일로만). 기본값은 domenicokang@pap-magazine.com (2026-12-14 도메니코 지시로
    // contact@ 에서 옮김), 바꾸려면 WEEKLY_BRIEFING_TO.
    // 월요일 아침 메일로 도착시킨다. 이로써 맥 앱이
    // 꺼져 있어도 주간 브리핑이 전달된다(Cowork 예약 의존 제거).
    // 발송 실패는 삼킨다 — 저장(핵심)은 이미 끝났으므로 크론을 실패로 만들지 않는다.
    let emailed = false;
    if (briefing) {
      try {
        const html = briefingEmailHtml({
          title: '주간 브리핑',
          dateLabel: weekStart + ' 주',
          markdown: briefing,
          footerHtml: '지표 상세는 <a href="https://www.pap-magazine.com/site-analysis" style="color:#2980b9">/site-analysis</a> 대시보드에서',
        });
        const r = await sendEmail(weeklyBriefingRecipients(), { subject: '[PAP] 주간 브리핑 — ' + weekStart + ' 주', html });
        emailed = !!(r && r.sent);
      } catch (e) {
        console.warn('[weekly-briefing] email failed:', e && e.message);
      }
    }

    res.locals = res.locals || {};
    res.locals.cronNote = diagnosisNote('주간 브리핑 ' + weekStart, aiOk, aiError, aiShape) + (emailed ? ' · 메일 보냄' : ' · 메일 안 보냄');
    return res.status(200).json({ ok: true, week_start: weekStart, briefing_generated: !!briefing, diagnosis_generated: aiOk, emailed, ai_error: aiError || undefined });
  } catch (err) {
    console.error('[weekly-briefing] error:', err);
    return res.status(500).json({ error: 'weekly briefing failed', detail: String(err && err.message || err).slice(0, 150) });
  }
});
