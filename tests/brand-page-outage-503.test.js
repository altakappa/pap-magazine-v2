/**
 * 브랜드 페이지: DB 장애를 404 로 말하지 않는다 (2026-12-20)
 *
 * [배경] 12/19 DB 가 멈춘 동안 /brand/koifootwear 등이 404 로 나가 서치콘솔 '찾을 수 없음(404)' 에 잡혔다.
 * 지금은 200. 기사·화보 페이지는 이미 503 으로 답한다(_lib/dbOutage.js). 브랜드만 빠져 있었다.
 * 검증: 실제 핸들러를 가짜 DB 로 돌린다.
 */
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..');
function stub(rel, exportsObj) {
  const p = require.resolve(path.join(ROOT, rel));
  require.cache[p] = { id: p, filename: p, loaded: true, exports: exportsObj };
}
let mode = 'outage';
const q = () => {
  const b = new Proxy({}, { get: (_, k) => {
    if (k === 'maybeSingle') return async () => mode === 'outage'
      ? { data: null, error: { message: 'upstream connect error', code: '' } }
      : mode === 'missing' ? { data: null, error: null }
      : { data: { brand_id: 'koifootwear', display_name: 'KOI', status: 'active' }, error: null };
    if (k === 'then') return (r) => r({ data: [], error: null });
    return () => b;
  } });
  return b;
};
stub('api/_lib/supabase.js', { supabase: null, supabaseAdmin: { from: () => q() } });
const handler = require(path.join(ROOT, 'api/seo/brand/[id].js'));
let pass = 0, fail = 0;
function t(n, c, d){ if(c){pass++;console.log('  ✓',n);} else {fail++;console.log('  ✗',n); if(d)console.log('     ',d);} }
function mkRes() { return { statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, status(c) { this.statusCode = c; return this; }, send(b) { this.body = b; return this; }, end() { return this; }, json(b) { this.body = b; return this; } }; }
(async () => {
  console.log('\n=== 브랜드 페이지 DB 장애 → 503 ===');
  const ow = console.warn, oe = console.error, ol = console.log; console.warn = () => {}; console.error = () => {}; console.log = () => {};
  let r = mkRes(); mode = 'outage';
  await handler({ method: 'GET', query: { id: 'koifootwear' }, headers: {}, url: '/brand/koifootwear' }, r);
  const outage = r;
  r = mkRes(); mode = 'missing';
  await handler({ method: 'GET', query: { id: 'nope-brand' }, headers: {}, url: '/brand/nope-brand' }, r);
  const missing = r;
  console.warn = ow; console.error = oe; console.log = ol;
  t('DB 장애 → 503 (404 아님)', outage.statusCode === 503, String(outage.statusCode));
  t('503 에 Retry-After 가 붙는다', !!outage.headers['retry-after']);
  t('503 은 캐시하지 않는다', outage.headers['cache-control'] === 'no-store', outage.headers['cache-control']);
  t('진짜 없는 브랜드는 그대로 404', missing.statusCode === 404, String(missing.statusCode));
  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail) process.exit(1);
})();
