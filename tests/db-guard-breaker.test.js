/**
 * 페이지용 DB 안전장치(시간 제한 + 회로 차단기) 회귀 테스트 (2026-12-21)
 *
 * [배경] 12/19 긁어가기 로봇이 페이지를 평소 20배로 열자 DB 요청이 쌓여 DB 가 4시간 30분 굳었다.
 * dbGuard 는 페이지용 DB 요청이 연달아 실패하면 잠깐 DB 로 보내지 않고 바로 503 으로 답한다.
 * 검증: 실제 createGuardedFetch 를 가짜 시계·가짜 fetch 로 돌리고, 실제 기사 페이지 핸들러까지 503 이 나오는지 본다.
 */
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..');
const { createGuardedFetch, createBreaker, isBadStatus } = require(path.join(ROOT, 'api/_lib/dbGuard.js'));
let pass = 0, fail = 0;
function t(n, c, d){ if(c){pass++;console.log('  ✓',n);} else {fail++;console.log('  ✗',n); if(d)console.log('     ',d);} }

(async () => {
  console.log('\n=== 페이지용 DB 안전장치 ===');
  const ow = console.warn; console.warn = () => {};
  let clock = 1000;
  let calls = 0, mode = 'down';
  const baseFetch = async () => {
    calls++;
    if (mode === 'down') return new Response('<!DOCTYPE html><title>522</title>', { status: 522 });
    if (mode === 'neterr') throw new TypeError('fetch failed');
    return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const f = createGuardedFetch({ baseFetch, now: () => clock, failThreshold: 5, windowMs: 20000, openMs: 30000, timeoutMs: 8000 });

  // 1) 실패 5번이면 차단
  for (let i = 0; i < 5; i++) { await f('https://x/rest/v1/articles'); clock += 100; }
  t('522 다섯 번 → 회로 차단', f.breaker.state() === 'open', f.breaker.state());
  const before = calls;
  const r = await f('https://x/rest/v1/articles');
  t('차단 중엔 DB 로 보내지 않는다', calls === before, 'calls ' + before + '→' + calls);
  t('차단 중엔 바로 503 을 돌려준다', r.status === 503 && /CIRCUIT_OPEN/.test(await r.text()));

  // 2) 30초 뒤 시험 1건 → 실패하면 다시 차단
  clock += 30001;
  await f('https://x/rest/v1/articles');
  t('30초 뒤 시험 요청 1건만 보낸다', calls === before + 1, String(calls - before));
  t('시험이 실패하면 다시 차단', f.breaker.state() === 'open');

  // 3) 다음 시험이 성공하면 다시 연다
  clock += 30001; mode = 'up';
  const ok = await f('https://x/rest/v1/articles');
  t('시험 성공 → 다시 연다', ok.status === 200 && f.breaker.state() === 'closed', f.breaker.state());

  // 4) 네트워크 오류도 실패로 센다, 4xx 는 세지 않는다
  mode = 'neterr';
  for (let i = 0; i < 4; i++) { try { await f('https://x'); } catch (_) {} clock += 100; }
  t('네트워크 오류 4번 → 아직 열림(기준 5)', f.breaker.state() === 'closed');
  t('404·401 은 DB 탓이 아니다', !isBadStatus(404) && !isBadStatus(401) && isBadStatus(522) && isBadStatus(503) && isBadStatus(408));

  // 5) 20초 넘게 흩어진 실패는 쌓이지 않는다
  const b = createBreaker({ now: () => clock, failThreshold: 5, windowMs: 20000, openMs: 30000 });
  for (let i = 0; i < 6; i++) { b.failure(); clock += 5000; }
  t('20초 창 밖 실패는 버린다(5초 간격 6번 → 창 안 최대 4번 → 차단 안 함)', b.state() === 'closed', b.state());
  const b2 = createBreaker({ now: () => clock, failThreshold: 5, windowMs: 20000, openMs: 30000 });
  for (let i = 0; i < 6; i++) { b2.failure(); clock += 21000; }
  t('21초 간격 실패 6번 → 차단 안 함', b2.state() === 'closed', b2.state());

  // 6) 시간 제한: 응답이 오래 걸리면 끊는다
  const slow = createGuardedFetch({ timeoutMs: 50, baseFetch: (u, init) => new Promise((res, rej) => {
    const tm = setTimeout(() => res(new Response('[]', { status: 200 })), 2000);
    init.signal.addEventListener('abort', () => { clearTimeout(tm); rej(init.signal.reason || new Error('aborted')); });
  }) });
  const t0 = Date.now(); let aborted = false;
  try { await slow('https://x'); } catch (_) { aborted = true; }
  t('8초(시험은 0.05초) 넘으면 끊는다', aborted && Date.now() - t0 < 1500, (Date.now() - t0) + 'ms');

  // 6-1) 끝에서 끝까지: 진짜 supabase-js + 진짜 기사 페이지 핸들러. DB 가 522 를 내면 페이지는 503 장애 화면.
  {
    const { createClient } = require('@supabase/supabase-js');
    let n = 0;
    const gf = createGuardedFetch({ failThreshold: 2, baseFetch: async () => { n++; return new Response('<!DOCTYPE html><title>522</title>', { status: 522 }); } });
    const ssr = createClient('https://example.supabase.co', 'test-key', { global: { fetch: gf }, auth: { persistSession: false, autoRefreshToken: false } });
    const p = require.resolve(path.join(ROOT, 'api/_lib/supabase.js'));
    require.cache[p] = { id: p, filename: p, loaded: true, exports: { supabase: ssr, supabaseAdmin: ssr, supabaseSsr: ssr } };
    const handler = require(path.join(ROOT, 'api/seo/article/[slug].js'));
    const mk = () => ({ statusCode: 200, headers: {}, setHeader(k, v) { this.headers[String(k).toLowerCase()] = v; }, getHeader(k) { return this.headers[String(k).toLowerCase()]; }, status(c) { this.statusCode = c; return this; }, send(b) { this.body = b; return this; }, end() { return this; }, json(b) { this.body = b; return this; }, redirect() { return this; } });
    const ol = console.log, oe = console.error; console.log = () => {}; console.error = () => {};
    const codes = [];
    try {
      for (let i = 0; i < 4; i++) { const res = mk(); await handler({ method: 'GET', query: { slug: 'a-' + i }, headers: {}, url: '/article/a-' + i }, res); codes.push(res.statusCode); }
    } finally { console.log = ol; console.error = oe; }
    t('DB 522 → 기사 페이지는 503 (404·200 아님)', codes.every((c) => c === 503), JSON.stringify(codes));
    t('페이지 2개에서 차단기가 걸리고, 3·4번째 페이지는 DB 에 가지 않는다', n === 2 && gf.breaker.state() === 'open', 'n=' + n + ' ' + gf.breaker.state());
  }

  // 7) 연결: supabase.js 가 supabaseSsr 를 만들고, 기사·화보·브랜드 페이지가 그것을 쓴다
  const fs = require('fs');
  const sb = fs.readFileSync(path.join(ROOT, 'api/_lib/supabase.js'), 'utf8');
  t('supabaseSsr 에 guarded fetch 가 붙어 있다', /supabaseSsr = createClient\([\s\S]{0,200}createGuardedFetch\(\)/.test(sb));
  for (const rel of ['api/seo/article/[slug].js', 'api/seo/editorial/[slug].js', 'api/seo/brand/[id].js']) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    t(rel + ' 는 supabaseSsr 로 읽는다', /_sb\.supabaseSsr \|\| _sb\.supabaseAdmin/.test(src));
  }
  console.warn = ow;
  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail) process.exit(1);
})();
