/*
 * briefing-diagnosis.test.js (2026-12-31)
 *
 * [사건] 12/01 모델 교체 뒤 데일리 진단 30일, 주간 브리핑 4주 연속으로 AI 진단 글이 비었다. 둘 다 ok=true, 사유 없음.
 *        같은 브리핑의 '챗GPT가 글 읽은 횟수' 는 2만 행 상한 탓에 최근 주가 0 으로 찍혔다(실제 26,062).
 * 두 크론을 가짜 응답·가짜 DB 로 통째로 돌린다. 네트워크·DB·메일은 쓰지 않는다.
 */
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
const t = (n, c, d) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n, d === undefined ? '' : String(d).slice(0, 300)); } };
const put = (rel, exports) => { const f = path.join(ROOT, rel); require.cache[f] = { id: f, filename: f, loaded: true, exports }; };

/* 가짜 DB: eq/gte/lte/range 를 실제로 적용하고, 나머지는 받아만 준다. */
let tables = {}, saved = {}, failDay = null;
function from(table) {
  const q = { f: [], r: null };
  const p = new Proxy(function () {}, { get(_, k) {
    if (k === 'then') return (ok) => {
      if (failDay && table === 'ai_crawl_daily' && q.f.some(([o, c, v]) => o === 'gte' && v === failDay)) return ok({ data: null, error: new Error('boom') });
      let rows = (tables[table] || []).filter((row) => q.f.every(([o, c, v]) => !(c in row) || (o === 'eq' ? row[c] === v : o === 'gte' ? row[c] >= v : row[c] <= v)));
      if (q.r) rows = rows.slice(q.r[0], q.r[1] + 1);
      return ok({ data: rows, error: null, count: rows.length });
    };
    return (...a) => {
      if (k === 'eq' || k === 'gte' || k === 'lte') q.f.push([k, a[0], a[1]]);
      if (k === 'range') q.r = a;
      if (k === 'upsert') saved[table] = a[0];
      return p;
    };
  } });
  return p;
}
put('api/_lib/supabase.js', { supabaseAdmin: { from, rpc: () => from('rpc') }, supabase: {} });
put('api/_lib/growthAudit.js', { runGrowthAudit: async () => ({ summary: { ok: 1 }, sections: {} }) });
const mails = [];
put('api/_lib/email.js', { sendEmail: async (to, m) => { mails.push(m); return { sent: true }; } });
process.env.ANTHROPIC_API_KEY = 'test';
process.env.CRON_SECRET = 'test-secret';
delete process.env.GROWTH_BRIEFING_EMAIL;

const { readDiagnosis, diagnosisNote, MAX_OUT, TIMEOUT_MS } = require('../api/_lib/briefingAi');
const { buildTrendContext, ROW_CAP } = require('../api/_lib/trendContext');
const weekly = require('../api/cron/weekly-briefing');
const daily = require('../api/cron/daily-growth-feedback');

const T = (text) => ({ type: 'text', text });
const TH = { type: 'thinking', thinking: '속생각' };
const ans = (content, stop, n) => ({ content, stop_reason: stop, usage: { output_tokens: n } });
let answer = null, bodies = [];
global.fetch = async (url, init) => {
  if (!String(url).includes('api.anthropic.com')) throw new Error('바깥 호출: ' + url);
  bodies.push(JSON.parse(init.body));
  if (answer instanceof Error) throw answer;
  return { ok: true, status: 200, json: async () => answer, text: async () => '' };
};
async function run(h) {
  bodies = []; saved = {}; mails.length = 0;
  const res = { locals: {}, headers: {}, statusCode: 200, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; }, setHeader() {}, getHeader() {}, end() { return this; } };
  await h({ method: 'GET', headers: { authorization: 'Bearer test-secret' }, query: {}, url: '/' }, res);
  return res;
}

(async () => {
  console.log('\n[1] 답 읽기 경계값');
  let r = readDiagnosis(ans([TH], 'max_tokens', MAX_OUT));
  t('생각만 하다 끝난 답은 오류다', r.text === null && /^빈 답 stop=max_tokens 칸=thinking /.test(r.error), r.error);
  t('속생각은 기록에 싣지 않는다', !/속생각/.test(r.error + r.shape));
  t('빈칸뿐인 글도 빈 답', readDiagnosis(ans([T(' \n')], 'end_turn', 1)).text === null);
  for (const bad of [null, {}, { content: 'x' }]) t('이상한 모양에도 안 죽고 사유가 있다: ' + JSON.stringify(bad), !!readDiagnosis(bad).error);
  r = readDiagnosis(ans([TH, T('앞'), T('뒤')], 'end_turn', 5));
  t('글자 칸을 전부 잇고 오류가 없다', r.text === '앞뒤' && r.error === null);
  t('끊긴 글은 끊겼다고 적는다', /끊겼습니다/.test(readDiagnosis(ans([T('앞')], 'max_tokens', MAX_OUT)).text));
  t('호출 제한 + 집계 시간이 함수 상한 120초 안', TIMEOUT_MS + 20000 <= 120000);
  t('사유가 비어도 note 는 비지 않는다', /사유 모름/.test(diagnosisNote('x', false, null, null)));

  console.log('\n[2] 주간 브리핑');
  answer = ans([TH], 'max_tokens', MAX_OUT);
  let res = await run(weekly);
  t('빈 답이어도 표는 저장·발송된다', res.statusCode === 200 && /채널 성적표/.test(saved.weekly_briefings.briefing) && mails.length === 1, JSON.stringify(res.body));
  t('받는 사람에게 진단이 없다고 말한다', /^> ⚠️ 이번 주는 AI 진단 글이/.test(saved.weekly_briefings.briefing));
  t('model 칸에 사유', /실패: 빈 답 stop=max_tokens/.test(saved.weekly_briefings.model), saved.weekly_briefings.model);
  t('note 에 진단 없음', /^⚠️ 주간 브리핑 .*진단 없음 \[빈 답 stop=max_tokens/.test(res.locals.cronNote), res.locals.cronNote);
  t('응답도 진단 없음을 가린다', res.body.diagnosis_generated === false && !!res.body.ai_error);
  answer = ans([TH, T('# 주간 브리핑\n본문')], 'end_turn', 4100);
  res = await run(weekly);
  t('정상이면 진단이 맨 앞, 경고 없음', /^# 주간 브리핑\n본문\n\n---/.test(saved.weekly_briefings.briefing) && !/⚠️ 이번 주는/.test(saved.weekly_briefings.briefing));
  t('정상이면 model 은 이름만, note 에 쓴 양', !/실패/.test(saved.weekly_briefings.model) && /진단 있음 \[stop=end_turn .*4100\//.test(res.locals.cronNote), res.locals.cronNote);
  t('새 상한으로 부른다', bodies.length === 1 && bodies[0].max_tokens === MAX_OUT);
  answer = new Error('The operation was aborted due to timeout');
  res = await run(weekly);
  t('시간 초과여도 표는 나간다', mails.length === 1 && /진단 없음 \[The operation/.test(res.locals.cronNote), res.locals.cronNote);

  console.log('\n[3] 데일리 진단');
  answer = ans([TH], 'max_tokens', MAX_OUT);
  res = await run(daily);
  t('빈 답: 스냅샷은 저장, 사유가 남는다', saved.growth_reports.feedback === null && /실패: 빈 답/.test(saved.growth_reports.model) && /^⚠️ 데일리 진단/.test(res.locals.cronNote), res.locals.cronNote);
  answer = ans([TH, T('## 오늘의 진단 요약')], 'end_turn', 3900);
  res = await run(daily);
  t('정상: 진단 저장', saved.growth_reports.feedback === '## 오늘의 진단 요약' && /진단 있음/.test(res.locals.cronNote) && bodies[0].max_tokens === MAX_OUT);
  t('데일리 메일은 종전처럼 안 나간다', mails.length === 0 && res.body.emailed === false);

  console.log('\n[4] 봇 읽기: 2만 행을 넘어도 최근 주가 0 이 되지 않는다');
  const nowMs = Date.parse('2026-12-28T01:00:00Z');
  const row = (day, i, x) => Object.assign({ day, hits: 1, path: '/a/' + i, platform: 'chatgpt', kind: 'live' }, x);
  const days = ['2026-10-26', '2026-11-16', '2026-12-07', '2026-12-21', '2026-12-27'];   // 월요일·일요일 경계 포함
  tables = { ai_crawl_daily: days.flatMap((d) => Array.from({ length: 6000 }, (_, i) => row(d, i))) };
  tables.ai_crawl_daily.push(row('2026-10-25', 0), row('2026-12-21', 9, { kind: 'train' }), row('2026-12-21', 9, { platform: 'claude' }));
  let c = await buildTrendContext({ weeks: 10, nowMs });
  const w = {}; c.rows.forEach((x) => { w[x.week] = x.chatgpt_user_fetches; });
  t('30,000행이 ROW_CAP 을 넘는 상황이다', tables.ai_crawl_daily.length > ROW_CAP);
  t('가장 최근 완결 주 = 12,000 (월·일 포함, 겹침 없음)', w['2026-12-21'] === 12000, w['2026-12-21']);
  t('나머지 주도 전부 맞다', w['2026-10-26'] === 6000 && w['2026-11-16'] === 6000 && w['2026-12-07'] === 6000 && w['2026-12-14'] === 0, JSON.stringify(w));
  t('주마다 상한 안이면 경고 없음', c.capped === false);
  tables.ai_crawl_daily = Array.from({ length: ROW_CAP }, (_, i) => row('2026-12-22', i));
  t('한 주가 혼자 상한에 닿으면 경고', (await buildTrendContext({ weeks: 10, nowMs })).capped === true);
  failDay = '2026-12-14';
  let threw = false; try { await buildTrendContext({ weeks: 10, nowMs }); } catch (_) { threw = true; }
  t('한 주라도 못 읽으면 0 으로 적지 않고 실패로 알린다', threw);

  console.log('\npassed: ' + pass + '   failed: ' + fail);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
