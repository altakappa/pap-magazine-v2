/**
 * competitor-watch 가 계정 조회 실패를 '게시물 없음' 으로 적지 않는가 (2026-12-15 화요일 견고화)
 *
 * [근거] 메타 토큰이 12/10 06:16 ~ 12/14 03:20 UTC 죽어 있는 동안 competitor-watch 는
 * 7개 계정 조회가 전부 실패했는데도 ok=true · note '24시간 내 경쟁사 게시물 없음' 을 적었다
 * (12/07 주 '게시물 없음' 44회, 평소 주 0~14회). 같은 토큰의 sync-pepperit 은 시끄럽게 죽었다.
 *
 * 순수 함수 경계값 + 핸들러를 **진짜 cronGuard 째로** 스텁 위에서 돌려 cron_runs 기록을 본다.
 */
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..');

let pass = 0, fail = 0;
function t(n, c, d) { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n); if (d !== undefined) console.log('     ', JSON.stringify(d).slice(0, 400)); } }

const lib = require(path.join(ROOT, 'api/_lib/discoveryTally.js'));

(async () => {
  console.log('\n[1] discoveryTally 경계값');
  {
    const tl = lib.createTally();
    t('빈 집계: 전부실패 아님(0/0 은 실패가 아니다)', lib.allFailed(tl) === false);
    t('빈 집계: note 조각 없음', lib.tallyNote(tl) === '');
    const ok = await lib.discoverTracked(async () => ({ media: [] }), tl, 'a', 15);
    t('성공 → acc 반환', ok && Array.isArray(ok.media));
    t('성공만 있으면 note 조각 없음(종전 note 그대로)', lib.tallyNote(tl) === '');
    const bad = await lib.discoverTracked(async () => ({ username: 'b', error: 'Error validating access token: session invalidated' }), tl, 'b', 15);
    t('acc.error → null', bad === null);
    t('일부 실패(1/2)는 전부실패 아님', lib.allFailed(tl) === false);
    t('note 에 개수와 첫 사유', /계정조회 실패 1\/2 \[b: Error validating access token/.test(lib.tallyNote(tl)), lib.tallyNote(tl));
    const thrown = await lib.discoverTracked(async () => { throw new Error('IG_ACCESS_TOKEN/IG_USER_ID 환경변수 미설정'); }, tl, 'c', 15);
    t('예외도 던지지 않고 실패로 센다', thrown === null && tl.failed.length === 2);
    const empty = await lib.discoverTracked(async () => null, tl, 'd', 15);
    t('null 응답도 실패', empty === null && tl.failed[2].reason === '빈 응답');
  }
  {
    const tl = lib.createTally();
    for (const h of ['x', 'y']) await lib.discoverTracked(async () => ({ error: 'HTTP 400' }), tl, h, 15);
    t('전부 실패(2/2) → allFailed', lib.allFailed(tl) === true);
    const tl2 = lib.createTally();
    await lib.discoverTracked(async () => ({ error: 'e' }), tl2, 'only', 15);
    t('계정 1개·실패 1 → allFailed (경계 n=1)', lib.allFailed(tl2) === true);
  }
  {
    const tl = lib.createTally();
    await lib.discoverTracked(async () => ({ error: 'bad url ?access_token=EAAB1234567890abcdef&x=1' }), tl, 's', 15);
    t('사유 속 토큰은 가린다', !/EAAB1234567890/.test(lib.tallyNote(tl)) && /\[가림\]/.test(lib.tallyNote(tl)), lib.tallyNote(tl));
    const tl3 = lib.createTally();
    await lib.discoverTracked(async () => ({ error: 'z'.repeat(500) }), tl3, 'long', 15);
    t('긴 사유는 note 에서 80자로', lib.tallyNote(tl3).length < 130);
  }

  console.log('\n[2] 핸들러 실제 구동 (진짜 cronGuard + 스텁 DB/네트워크)');
  const cronRows = [];
  function builder(table) {
    const st = { op: 'select', payload: null, single: false };
    const b = {
      select() { return b; }, order() { return b; }, limit() { return b; }, gte() { return b; }, lte() { return b; },
      in() { return b; }, eq() { return b; }, is() { return b; }, not() { return b; }, lt() { return b; },
      maybeSingle() { st.single = true; return b; }, single() { st.single = true; return b; },
      insert(p) { st.op = 'insert'; st.payload = p; return b; },
      update(p) { st.op = 'update'; st.payload = p; return b; },
      upsert(p) { st.op = 'upsert'; st.payload = p; return b; },
      then(res, rej) { return Promise.resolve(run()).then(res, rej); },
    };
    function run() {
      if (table === 'cron_runs') {
        if (st.op === 'insert') { const row = Object.assign({ id: cronRows.length + 1 }, Array.isArray(st.payload) ? st.payload[0] : st.payload); cronRows.push(row); return { data: st.single ? row : [row], error: null }; }
        if (st.op === 'update') { if (cronRows.length) Object.assign(cronRows[cronRows.length - 1], st.payload); return { data: null, error: null }; }
      }
      return { data: st.single ? null : [], error: null };
    }
    return b;
  }
  function stub(rel, exportsObj) {
    const p = require.resolve(path.join(ROOT, rel));
    require.cache[p] = { id: p, filename: p, loaded: true, exports: exportsObj };
  }
  stub('api/_lib/supabase.js', { supabase: null, supabaseAdmin: { from: (tb) => builder(tb), rpc: async () => ({ data: null, error: null }) } });
  let discoverMode = 'dead';
  stub('api/_lib/igDiscovery.js', {
    discoverAccount: async (u) => discoverMode === 'dead'
      ? { username: u, error: 'Error validating access token: The session has been invalidated because the user changed their password' }
      : (discoverMode === 'half' && u.length % 2 ? { username: u, error: 'HTTP 500' } : { username: u, followers: 1000, media: [] }),
  });
  stub('api/_lib/competitorAdWatch.js', { runAdWatch: async () => ({ stored: 0, paid_seen: 0, pending: 0, sent: false, skipped: 'no_rows' }) });
  process.env.CRON_SECRET = 'test-cron-secret';
  process.env.ANTHROPIC_API_KEY = 'test-key-not-real';
  global.fetch = async () => ({ ok: true, status: 200, json: async () => ({}), text: async () => '' });

  const handler = require(path.join(ROOT, 'api/cron/competitor-watch.js'));
  function mkRes() {
    const r = { statusCode: 200, body: null, headers: {}, locals: {}, headersSent: false };
    r.setHeader = (k, v) => { r.headers[k] = v; }; r.getHeader = (k) => r.headers[k];
    r.status = (c) => { r.statusCode = c; return r; };
    r.json = (b) => { r.body = b; r.headersSent = true; return r; };
    r.end = () => r; r.send = (b) => { r.body = b; return r; };
    return r;
  }
  const req = () => ({ method: 'GET', headers: { authorization: 'Bearer test-cron-secret' }, query: {} });

  // (a) 토큰 사망 — 7/7 실패
  let res = mkRes();
  await handler(req(), res);
  let row = cronRows[cronRows.length - 1] || {};
  t('전부 실패 → HTTP 502 (더는 200 이 아니다)', res.statusCode === 502, { code: res.statusCode, body: res.body });
  t('cron_runs.ok=false 로 기록', row.ok === false, row);
  t("note 가 '게시물 없음' 을 말하지 않는다", !/게시물 없음/.test(String(row.note || '')), row.note);
  t('note 에 실패 7/7 과 메타 사유', /계정조회 전부 실패 7\/7/.test(String(row.note || '')) && /access token/.test(String(row.note || '')), row.note);
  t('error 칸에 본문 사유가 실린다(cronGuard 5xx 경로)', /access token/.test(String(row.error || '')), row.error);
  t('광고감시 조각은 그대로 남는다', /광고감시 저장 0 대기 0 \(no_rows\)/.test(String(row.note || '')), row.note);

  // (b) 정상 — 7/7 성공, 게시물 없음
  discoverMode = 'ok';
  res = mkRes();
  await handler(req(), res);
  row = cronRows[cronRows.length - 1] || {};
  t('전부 성공·게시물 없음 → 종전대로 200', res.statusCode === 200, res.statusCode);
  t('종전 note 글자 그대로(실패 조각 없음)', row.note === '24시간 내 경쟁사 게시물 없음 · 페퍼릿 수집 0건 · 광고감시 저장 0 대기 0 (no_rows)', row.note);
  t('ok=true', row.ok === true, row);

  // (c) 일부 실패 — 계속 돌고 note 에 개수만
  discoverMode = 'half';
  res = mkRes();
  await handler(req(), res);
  row = cronRows[cronRows.length - 1] || {};
  t('일부 실패 → 200 유지(본지 파이프 막지 않음)', res.statusCode === 200, res.statusCode);
  t('일부 실패 → note 에 n/7 과 사유', /계정조회 실패 \d\/7 \[[^:]+: HTTP 500\]/.test(String(row.note || '')), row.note);

  console.log('\n[3] 배선 정적 확인');
  const src = require('fs').readFileSync(path.join(ROOT, 'api/cron/competitor-watch.js'), 'utf8');
  t('acc.error 로 조용히 건너뛰는 자리가 남아 있지 않다', !/if \(acc\.error\) continue/.test(src));
  t("require 경로는 '../_lib/' (api/cron 하위)", /require\('\.\.\/_lib\/discoveryTally'\)/.test(src));

  console.log(`\n결과: ${pass} 통과 / ${fail} 실패`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
