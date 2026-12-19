/**
 * 테스트 실행 중 크론 실패 알림이 진짜로 나가지 않는가 (2026-12-19)
 *
 * [배경] 배포 관문(scripts/vercel-build.js)이 운영 환경변수를 둔 채 npm test 를 돌린다.
 * tests/competitor-discovery-tally.test.js 가 실패 경로를 시험할 때 cronGuard 가
 * 텔레그램(테스트라 건너뜀) → 이메일로 폴백해 배포마다 "[PAP 크론 실패] competitor-watch"
 * 메일이 도메니코에게 갔다 (12/18 04:06·10:44, 12/19 13:33 UTC, 소요 1~2ms).
 * 검증: 실제 withCronGuard 로 실패하는 핸들러를 돌리고, 이메일·텔레그램 발송 함수가 불리지 않는지 본다.
 */
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
function t(n, c, d){ if(c){pass++;console.log('  ✓',n);} else {fail++;console.log('  ✗',n); if(d)console.log('     ',d);} }
function stub(rel, exportsObj) {
  const p = require.resolve(path.join(ROOT, rel));
  require.cache[p] = { id: p, filename: p, loaded: true, exports: exportsObj };
}
(async () => {
  console.log('\n=== 테스트 중 크론 실패 알림 차단 ===');
  const builder = () => {
    const b = new Proxy({}, { get: (_, k) => (k === 'then' ? (r) => r({ data: [], error: null }) : (k === 'single' || k === 'maybeSingle') ? async () => ({ data: null, error: null }) : () => b) });
    return b;
  };
  stub('api/_lib/supabase.js', { supabase: null, supabaseAdmin: { from: () => builder(), rpc: async () => ({ data: null, error: null }) } });
  let emails = 0, tgCalls = 0;
  stub('api/_lib/email.js', { sendEmail: async () => { emails++; return { ok: true }; } });
  const realFetch = global.fetch;
  global.fetch = async (u) => { if (/telegram/.test(String(u))) tgCalls++; return { ok: true, status: 200, json: async () => ({ ok: true }), text: async () => '' }; };
  const { withCronGuard } = require(path.join(ROOT, 'api/_lib/cronGuard.js'));
  const h = withCronGuard('test-fake-cron', async (req, res) => res.status(502).json({ error: 'discovery failed', detail: 'Error validating access token' }));
  const res = { statusCode: 200, headers: {}, locals: {}, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; }, setHeader() {}, end() {}, send(b) { this.body = b; return this; } };
  const origErr = console.error, origWarn = console.warn; console.error = () => {}; console.warn = () => {};
  try { await h({ headers: {}, query: {}, method: 'GET', url: '/api/cron/test-fake-cron' }, res); } catch (e) { /* 핸들러 오류도 알림 경로를 탄다 */ }
  await new Promise((r) => setTimeout(r, 50));
  console.error = origErr; console.warn = origWarn; global.fetch = realFetch;
  t('실패 응답(502)은 그대로 나간다', res.statusCode === 502, String(res.statusCode));
  t('테스트 중에는 실패 알림 이메일을 보내지 않는다', emails === 0, 'emails=' + emails);
  t('테스트 중에는 텔레그램도 부르지 않는다', tgCalls === 0, 'tg=' + tgCalls);
  const src = require('fs').readFileSync(path.join(ROOT, 'api/_lib/cronGuard.js'), 'utf8');
  t('텔레그램이 테스트라 건너뛰면 이메일로 폴백하지 않는 줄이 있다', /async function _sendAlert[\s\S]{0,2000}tg\.skipped === 'test_run'\) return;/.test(src));
  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail) process.exit(1);
})();
