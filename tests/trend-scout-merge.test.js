/**
 * trend-scout 가 같은 날짜 행의 경쟁사·광고 후보 항목을 지우지 않는지 (2026-12-01 화요일 견고화).
 *
 * [근거] trend_reports 는 KST 날짜당 1행이고 competitor-watch(2시간마다)·ad-candidate-scan 이
 * 그 행에 append 한다. trend-scout(화·금 06:00 KST)는 upsert 로 items 를 통째로 갈아 끼워
 * 01:07~05:07 KST 의 경쟁사 브리핑을 지우고 있었다 — 10/19~11/26 12회차 · 약 86건.
 * 11/27 행 실측: kind=competitor 항목이 22:07 UTC 부터만 남아 있었다.
 *
 * 순수 함수 + 핸들러를 스텁으로 **실제로 돌려** 저장되는 items 를 본다.
 */
'use strict';
const path = require('path');

let pass = 0, fail = 0;
function t(n, c, d) { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n); if (d !== undefined) console.log('     ', JSON.stringify(d).slice(0, 300)); } }

// ── 스텁 DB: trend_reports 만 상태를 가진다. 나머지 표는 빈 응답 ──
const db = { trend_reports: [] };
const writes = [];
function builder(table) {
  const st = { table, op: 'select', filters: [], payload: null, single: false };
  const b = {
    select() { return b; }, order() { return b; }, limit() { return b; }, gte() { return b; }, in() { return b; },
    eq(col, v) { st.filters.push([col, v]); return b; },
    maybeSingle() { st.single = true; return b; }, single() { st.single = true; return b; },
    insert(p) { st.op = 'insert'; st.payload = p; return b; },
    update(p) { st.op = 'update'; st.payload = p; return b; },
    upsert(p) { st.op = 'upsert'; st.payload = p; return b; },
    then(res, rej) { return Promise.resolve(run()).then(res, rej); },
  };
  function run() {
    if (table !== 'trend_reports') return { data: st.single ? null : [], error: null };
    const match = (r) => st.filters.every(([c, v]) => r[c] === v);
    if (st.op === 'select') {
      const rows = db.trend_reports.filter(match);
      return { data: st.single ? (rows[0] || null) : rows, error: null };
    }
    writes.push({ op: st.op, payload: st.payload });
    if (st.op === 'insert') { db.trend_reports.push(Object.assign({ id: 'new' + db.trend_reports.length }, st.payload)); }
    if (st.op === 'update') { db.trend_reports.filter(match).forEach((r) => Object.assign(r, st.payload)); }
    if (st.op === 'upsert') { // 종전 동작 재현용
      const i = db.trend_reports.findIndex((r) => r.report_date === st.payload.report_date);
      if (i >= 0) Object.assign(db.trend_reports[i], st.payload); else db.trend_reports.push(st.payload);
    }
    return { data: null, error: null };
  }
  return b;
}
const supaPath = require.resolve(path.join(__dirname, '..', 'api/_lib/supabase.js'));
require.cache[supaPath] = { id: supaPath, filename: supaPath, loaded: true, exports: {
  supabase: null, supabaseAdmin: { from: (tb) => builder(tb), rpc: async () => ({ data: null, error: null }) },
} };

process.env.CRON_SECRET = 'test-cron-secret';
process.env.ANTHROPIC_API_KEY = 'test-key-not-real';
delete process.env.ANTHROPIC_MODEL;

// ── 스텁 네트워크: RSS 4곳 + Anthropic ──
const RSS = '<rss><channel><item><title>Seoul Fashion Week new wave</title><link>https://ex.com/a</link></item>'
  + '<item><title>Art meets couture in Paris</title><link>https://ex.com/b</link></item></channel></rss>';
let claudeMode = 'ok';
global.fetch = async (url) => {
  const u = String(url);
  if (u.includes('api.anthropic.com')) {
    if (claudeMode === '404') {
      return { ok: false, status: 404, json: async () => ({ type: 'error', error: { type: 'not_found_error', message: 'model: claude-x' } }) };
    }
    const arr = [{ title: 'Seoul Fashion Week new wave', link: 'https://ex.com/a', source: 'Vogue', score: 9, angle: '각도', reason: '근거' }];
    return { ok: true, status: 200, json: async () => ({ content: [{ type: 'text', text: JSON.stringify(arr) }] }) };
  }
  if (u.includes('telegram')) return { ok: true, status: 200, json: async () => ({}), text: async () => '' };
  return { ok: true, status: 200, text: async () => RSS, json: async () => ({}) };
};

const scout = require(path.join(__dirname, '..', 'api/cron/trend-scout.js'));
const { mergeScoutItems, isScoutItem } = scout;

function mkRes() {
  const r = { code: 200, body: null, headers: {}, locals: {} };
  r.setHeader = (k, v) => { r.headers[k] = v; }; r.getHeader = (k) => r.headers[k];
  r.status = (c) => { r.code = c; return r; };
  r.json = (b) => { r.body = b; return r; };
  r.send = (b) => { r.body = b; return r; }; r.end = () => r;
  return r;
}
async function runScout() {
  const res = mkRes();
  await scout({ method: 'GET', url: '/api/cron/trend-scout', query: {}, headers: { authorization: 'Bearer test-cron-secret' } }, res);
  return res;
}
const kst = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);

(async () => {
  console.log('\n=== 순수 함수 경계값 ===');
  const comp = { kind: 'competitor', title: 'c1', link: 'https://instagram.com/p/1' };
  const ad = { kind: 'ad-candidate', title: 'a1' };
  const oldScout = { title: 'old', score: 7 };
  const trendKind = { kind: 'trend', title: 'tk', score: 6 };
  const neu = [{ title: 'new', score: 9 }];
  t('kind 없음 = 스카우트', isScoutItem(oldScout) === true);
  t("kind 'trend' = 스카우트 (daily-digest-email 분류와 같다)", isScoutItem(trendKind) === true);
  t('competitor·ad-candidate 는 남의 항목', !isScoutItem(comp) && !isScoutItem(ad));
  t('null·문자열 같은 쓰레기는 스카우트 취급(버린다)', isScoutItem(null) && isScoutItem('x'));
  const m = mergeScoutItems([comp, oldScout, ad, trendKind, null], neu);
  t('남의 항목 2개 보존 + 새 결과 1개', m.length === 3 && m[0] === comp && m[1] === ad && m[2].title === 'new', m);
  t('종전 스카우트 항목은 교체(재실행 중복 없음)', !m.some((x) => x && (x.title === 'old' || x.title === 'tk')));
  t('채점 0건이어도 남의 항목은 그대로 (11/10·11/17 처럼)', mergeScoutItems([comp, ad], []).length === 2);
  t('기존 items 가 null·비배열이어도 안 죽음', mergeScoutItems(null, neu).length === 1 && mergeScoutItems({}, neu).length === 1);
  t('scored 가 비배열이어도 안 죽음', mergeScoutItems([comp], null).length === 1);

  console.log('\n=== 핸들러 실제 실행: 같은 날짜 행이 이미 있을 때 ===');
  db.trend_reports = [{ id: 'r1', report_date: kst(), model: 'competitor-watch', items: [comp, ad] }];
  writes.length = 0;
  let res = await runScout();
  const row = db.trend_reports.find((r) => r.report_date === kst());
  t('200 응답', res.code === 200, res.body);
  t('upsert 를 쓰지 않는다', !writes.some((w) => w.op === 'upsert'), writes);
  t('update 로 저장', writes.some((w) => w.op === 'update'), writes);
  t('경쟁사·광고 후보 항목이 살아 있다', row.items.some((x) => x.kind === 'competitor') && row.items.some((x) => x.kind === 'ad-candidate'), row.items);
  t('스카우트 결과도 들어갔다', row.items.some((x) => !x.kind && x.score === 9), row.items);
  t('행 1개 유지(중복 행 없음)', db.trend_reports.filter((r) => r.report_date === kst()).length === 1);
  t('model 칸은 최초 작성자 그대로', row.model === 'competitor-watch');
  t('응답에 보존 개수', res.body && res.body.kept_others === 2, res.body);

  console.log('\n=== 같은 날 재실행 — 스카우트 항목이 두 벌로 쌓이지 않는다 ===');
  res = await runScout();
  const row2 = db.trend_reports.find((r) => r.report_date === kst());
  t('스카우트 항목 1벌', row2.items.filter((x) => !x.kind).length === 1, row2.items);
  t('남의 항목 2개 그대로', row2.items.filter((x) => x.kind).length === 2, row2.items);

  console.log('\n=== 행이 없을 때 — 종전처럼 insert ===');
  db.trend_reports = []; writes.length = 0;
  res = await runScout();
  t('insert 1회', writes.filter((w) => w.op === 'insert').length === 1, writes);
  t('model 칸 기록', db.trend_reports[0] && db.trend_reports[0].model === 'claude-sonnet-4-5', db.trend_reports);

  console.log('\n=== Claude 오류 본문이 사유에 남는다 (11/30 "Claude 404" 한 마디) ===');
  db.trend_reports = [{ id: 'r9', report_date: kst(), model: 'competitor-watch', items: [comp] }];
  claudeMode = '404';
  res = await runScout();
  t('500 + 사유에 not_found_error', res.code === 500 && /Claude 404 not_found_error/.test(String(res.body && res.body.detail)), res.body);
  t('실패해도 남의 항목은 안 건드림', db.trend_reports[0].items.length === 1 && db.trend_reports[0].items[0] === comp);
  t('사유에 키가 없다', !/test-key-not-real/.test(JSON.stringify(res.body)));

  console.log('\n결과: ' + pass + ' 통과 · ' + fail + ' 실패');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
