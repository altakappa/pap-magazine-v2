/**
 * 댓글 칸 계측 (2026-12-08)
 *
 * 왜: 11/15 에 댓글을 로그인 없이 쓰게 열었는데 기사 조회 133,760번에 댓글 14개였다.
 * "칸까지 내려온 사람이 몇 명인가"를 재는 장치가 없어서 원인을 가를 수 없었다.
 * 이제 칸이 1초 넘게 보인 횟수(engage_view)와 칸을 누른 횟수(engage_focus)를 센다.
 *
 * 이 테스트가 지키는 것
 *   1. 서버가 두 걸음을 받고, 모르는 걸음과 봇은 받지 않는다.
 *   2. 횟수만 보낸다(글 내용, 닉네임은 보내지 않는다). 글 하나에 한 번. 운영진은 뺀다.
 *   3. 스쳐 지나간 것, 뒤에 깔린 탭은 "봤다"로 세지 않는다.
 *   4. 재는 일이 댓글 칸을 망가뜨리지 않는다(전부 조용히 실패).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const Module = require('module');
const ROOT = path.resolve(__dirname, '..');
const R = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
function stub(rel, exports) {
  const p = path.join(ROOT, 'api', '_lib', rel);
  require.cache[p] = new Module(p); require.cache[p].exports = exports; require.cache[p].loaded = true;
}
let pass = 0, fail = 0;
function t(n, c, d) { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n); if (d !== undefined) console.log('     ', typeof d === 'string' ? d : JSON.stringify(d)); } }

(async () => {
  console.log('\n[1] 서버 (/api/funnel/step 을 가짜 DB 로 실제로 돌린다)');
  const inserted = [];
  stub('supabase.js', { supabaseAdmin: { from: (tbl) => ({ insert: async (row) => { inserted.push({ tbl, row }); return { error: null }; } }) } });
  stub('cors.js', { handleCors: () => false });
  stub('rateLimit.js', { rateLimit: () => false, RATE_LIMITS: { api: {} } });
  stub('auth.js', { verifyToken: () => null });
  const handler = require('../api/funnel/step.js');
  const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
  const call = (body, ua) => new Promise((resolve) => {
    const res = { status(c) { this.code = c; return this; }, json(b) { resolve({ code: this.code, body: b }); }, end() { resolve({ code: this.code }); }, setHeader() {} };
    handler({ method: 'POST', headers: { 'user-agent': ua === undefined ? UA : ua }, body }, res);
  });
  let r = await call({ step: 'engage_view', source: 'internal', path: '/article/x?k=article' });
  t('engage_view 를 받는다', r.code === 204 && inserted.length === 1 && inserted[0].tbl === 'funnel_events' && inserted[0].row.step === 'engage_view', [r, inserted]);
  t('종류가 path 끝에 남는다', inserted[0].row.path === '/article/x?k=article' && inserted[0].row.source === 'internal');
  r = await call({ step: 'engage_focus', source: 'internal', path: '/editorial/y?k=editorial' });
  t('engage_focus 를 받는다', r.code === 204 && inserted.length === 2 && inserted[1].row.step === 'engage_focus');
  r = await call({ step: 'engage_anything', source: 'internal', path: '/x' });
  t('모르는 걸음은 400, 기록 없음', r.code === 400 && inserted.length === 2, r);
  r = await call({ step: 'engage_view', source: 'internal', path: '/x' }, 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)');
  t('봇은 세지 않는다', r.code === 204 && inserted.length === 2, r);
  r = await call({ step: 'engage_view', source: 'internal', path: '/x' }, '');
  t('이름 없는 요청도 세지 않는다', r.code === 204 && inserted.length === 2);
  const stepSrc = R('api/funnel/step.js');
  const steps = (stepSrc.match(/const STEPS = new Set\(\[[^\]]*\]\)/) || [''])[0];
  t('기존 걸음은 그대로', ['subscribe_view', 'gallery_lock_view', 'locked_popup_view', 'locked_popup_cta', 'cite_copy', 'copy_with_source', 'kr_pay_interest'].every((s) => steps.includes("'" + s + "'")));
  t('결제 걸음은 여전히 없다', !/checkout|payment|paid/.test(steps));

  console.log('\n[2] 화면 부품 (가짜 브라우저에서 실제로 돌린다)');
  const src = R('frontend/pap-engage.js');
  function world(over) {
    const sent = [];
    const timers = [];
    const w = {
      location: { pathname: '/article/jennie-test' },
      document: { visibilityState: 'visible' },
      fetch: (url, opt) => { sent.push({ url, opt }); return Promise.resolve({ ok: true }); },
      setTimeout: (fn, ms) => { const id = timers.length + 1; timers.push({ id, fn, ms, live: true }); return id; },
      clearTimeout: (id) => { const x = timers.find((y) => y.id === id); if (x) x.live = false; },
      IntersectionObserver: function (cb, opt) { w._io = this; this.cb = cb; this.opt = opt; this.observed = []; this.off = false; this.observe = (el) => this.observed.push(el); this.disconnect = () => { this.off = true; }; }
    };
    Object.assign(w, over || {});
    w.window = w;
    vm.runInNewContext(src, w);
    const fire = () => timers.filter((x) => x.live).forEach((x) => { x.live = false; x.fn(); });
    return { w, sent, timers, fire, track: w.PapEngage._track };
  }
  const ID = '11111111-2222-4333-8444-555555555559';

  let W = world();
  t('부품이 밖에서 부를 수 있게 나와 있다', W.track && typeof W.track.countStep === 'function' && typeof W.track.watchSeen === 'function');
  t('기존 부품은 그대로', typeof W.w.PapEngage.mount === 'function' && typeof W.w.PapEngage.mountRating === 'function' && !!W.w.PapEngage.T.ko);
  t('1초 기준', W.track.SEEN_MS === 1000);
  const ok1 = W.track.countStep('engage_view', 'article', ID);
  const body1 = JSON.parse(W.sent[0].opt.body);
  t('한 번 보낸다', ok1 === true && W.sent.length === 1 && W.sent[0].url === '/api/funnel/step' && W.sent[0].opt.method === 'POST');
  t('보내는 것은 걸음, 출처, 주소 셋뿐 (글 내용·닉네임 없음)', Object.keys(body1).sort().join(',') === 'path,source,step', Object.keys(body1));
  t('주소 끝에 글 종류', body1.step === 'engage_view' && body1.source === 'internal' && body1.path === '/article/jennie-test?k=article', body1);
  t('같은 글에서 두 번째는 보내지 않는다 (SPA 가 다시 그려도)', W.track.countStep('engage_view', 'article', ID) === false && W.sent.length === 1);
  t('다른 걸음은 따로 한 번', W.track.countStep('engage_focus', 'article', ID) === true && W.sent.length === 2 && JSON.parse(W.sent[1].opt.body).step === 'engage_focus');
  t('다른 글은 다시 센다', W.track.countStep('engage_view', 'article', '22222222-2222-4333-8444-555555555559') === true && W.sent.length === 3);

  W = world({ _papIsPrivileged: () => true });
  t('운영진은 세지 않는다', W.track.countStep('engage_view', 'article', ID) === false && W.sent.length === 0);
  W = world({ fetch: () => { throw new Error('network down'); } });
  let threw = false; try { W.track.countStep('engage_view', 'article', ID); } catch (e) { threw = true; }
  t('전송이 터져도 화면으로 오류가 올라오지 않는다', threw === false);
  W = world({ location: { pathname: '/' + 'a'.repeat(400) } });
  W.track.countStep('engage_view', 'film', ID);
  t('긴 주소는 잘라서 200자 안에', JSON.parse(W.sent[0].opt.body).path.length <= 200 && /\?k=film$/.test(JSON.parse(W.sent[0].opt.body).path));

  console.log('\n[3] "봤다"의 기준');
  const el = { tag: 'textarea' };
  const E = (on, ratio) => [{ isIntersecting: on, intersectionRatio: ratio }];
  W = world(); let seen = 0;
  const io = W.track.watchSeen(el, () => { seen++; });
  t('글쓰기 칸을 지켜본다', !!io && W.w._io.observed[0] === el && W.w._io.opt.threshold.indexOf(0.5) >= 0);
  W.w._io.cb(E(true, 0.3));
  t('절반도 안 보이면 세지 않는다', W.timers.filter((x) => x.live).length === 0 && seen === 0);
  W.w._io.cb(E(true, 0.8));
  t('절반 넘게 보이면 1초를 잰다 (아직 안 셈)', W.timers.filter((x) => x.live).length === 1 && W.timers[W.timers.length - 1].ms === 1000 && seen === 0);
  W.w._io.cb(E(false, 0));
  t('1초 전에 지나가면 취소', W.timers.filter((x) => x.live).length === 0 && seen === 0);
  W.w._io.cb(E(true, 1)); W.fire();
  t('1초 넘게 보이면 한 번 센다', seen === 1 && W.w._io.off === true);
  W.w._io.cb(E(true, 1)); W.fire();
  t('그 뒤로는 다시 세지 않는다', seen === 1);

  W = world(); seen = 0; W.track.watchSeen(el, () => { seen++; });
  W.w.document.visibilityState = 'hidden'; W.w._io.cb(E(true, 1)); W.fire();
  t('뒤에 깔린 탭은 본 것이 아니다', seen === 0);
  W.w.document.visibilityState = 'visible'; W.w._io.cb(E(false, 0)); W.w._io.cb(E(true, 1)); W.fire();
  t('다시 앞으로 와서 보면 센다', seen === 1);

  W = world({ IntersectionObserver: undefined }); seen = 0;
  t('지켜보는 기능이 없는 브라우저에서는 세지 않고 조용히 넘어간다', W.track.watchSeen(el, () => { seen++; }) === null && seen === 0);
  W = world();
  t('칸이 없으면 아무 일도 없다', W.track.watchSeen(null, () => {}) === null);

  console.log('\n[4] 연결');
  t('댓글 칸을 그릴 때 지켜보기를 건다', /watchSeen\(bodyEl, function \(\) \{ countStep\('engage_view', kind, id\); \}\)/.test(src));
  t('글쓰기 칸과 브랜드 칸을 누르면 센다', /bodyEl\.addEventListener\('focus', onFocus\)/.test(src) && /brandEl\.addEventListener\('focus', onFocus\)/.test(src) && /countStep\('engage_focus', kind, id\)/.test(src));
  t('댓글 등록 요청은 건드리지 않았다', /fetch\('\/api\/content\/comments', \{\s*method: 'POST'/.test(src));
  const bumped = ['frontend/index.html', 'frontend/articles.html', 'frontend/films.html', 'api/_lib/seoRenderer.js'].map((f) => { const m = R(f).match(/pap-engage\.js\?v=(\d+)/); return m ? Number(m[1]) : 0; });
  t('캐시버스트: 4곳 전부 pap-engage.js?v=13 이상', bumped.every((v) => v >= 13), bumped);
  t('npm test 에 등록', JSON.parse(R('package.json')).scripts.test.includes('node tests/engage-view-count.test.js'));

  console.log(`\npassed: ${pass}   failed: ${fail}`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('  ✗ 실행 오류', (e && e.stack) || e); process.exit(1); });
