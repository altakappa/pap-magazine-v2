/**
 * 웹 전용 기사(articles.web_only) — 홈에서는 빼고, 목록·상세에서는 보인다 (2026-12-13)
 * ═══════════════════════════════════════════════════════════════════
 * 도메니코: "웹사이트 전용 기사들은 홈화면에는 띄우지 말고 아티클 페이지에서만 볼 수 있게."
 * 인스타그램에 올리지 않는 웹 전용 셀럽 기사를 많이 발행할 예정.
 *
 * 지키는 것
 *  1) 홈 빠른 경로(최신 12편)는 서버에서 web_only 를 뺀다(?exclude_web_only=1, 홈에서만).
 *  2) 홈 캐러셀의 두 경로(첫 배치·이어붙이기)가 webOnly 카드를 건너뛴다.
 *  3) 목록 API 기본 호출(아티클 페이지)은 web_only 로 거르지 않는다.
 *  4) 마이그레이션 198 이 적용되기 전에 배포돼도 /api/articles 가 500 이 되지 않는다
 *     (42703 이면 web_only 없이 다시 읽는다). → 가짜 supabase 로 실제 핸들러를 돌려 확인.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const Module = require('module');
const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
function t(n, ok, x) { if (ok) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x ? '  → ' + String(x).slice(0, 300) : '')); } }

const SYNC = fs.readFileSync(path.join(ROOT, 'frontend/pap-content-api-sync.js'), 'utf8');
const ADMIN_JS = fs.readFileSync(path.join(ROOT, 'frontend/pap-admin.js'), 'utf8');
const ADMIN_HTML = fs.readFileSync(path.join(ROOT, 'frontend/admin.html'), 'utf8');
const MIG = path.join(ROOT, 'supabase_migrations/198_articles_web_only.sql');

/* ── 1) 마이그레이션 ─────────────────────────────────────────── */
t('마이그레이션 198 이 있고, 덧붙이기만 한다(기본 false)',
  fs.existsSync(MIG) && /ADD COLUMN IF NOT EXISTS web_only boolean NOT NULL DEFAULT false/.test(fs.readFileSync(MIG, 'utf8')));

/* ── 2) 프론트 ──────────────────────────────────────────────── */
t('어댑터가 web_only 를 webOnly 로 옮긴다', /webOnly: a\.web_only === true,/.test(SYNC));
t('홈 빠른 경로만 exclude_web_only=1 을 붙인다',
  /var _woQ = _isHomePath\(\) \? '&exclude_web_only=1' : '';/.test(SYNC) &&
  /'\/articles\?status=published&limit=12&page=1' \+ _woQ/.test(SYNC));
t('첫 배치(candidates)가 webOnly 를 건너뛴다',
  /var candidates = apiArticles\.filter\(function\(a\)\{\s*if\(!a\) return false;\s*if\(a\.webOnly\) return false;/.test(SYNC));
t('이어붙이기(_homeCarouselMore)가 webOnly 를 건너뛴다',
  /if\(!a \|\| a\.webOnly\) continue;/.test(SYNC));
t('아티클 목록 렌더(pap-content-article.js)는 webOnly 로 거르지 않는다',
  !/webOnly/.test(fs.readFileSync(path.join(ROOT, 'frontend/pap-content-article.js'), 'utf8')));
t('관리자 폼에 웹 전용 체크박스가 있다', /id="newnewsWebOnly"/.test(ADMIN_HTML));
t('관리자 저장이 web_only 를 보낸다', /payload\.web_only = !!woEl\.checked;/.test(ADMIN_JS));
t('관리자 편집이 web_only 를 복원한다', /woEl\.checked = a\.web_only === true;/.test(ADMIN_JS));

/* ── 3) 도우미 실제 실행 ────────────────────────────────────── */
const W = require(path.join(ROOT, 'api/_lib/webOnly.js'));
t('stripWebOnly 는 web_only 만 뺀다', W.stripWebOnly('id,title,web_only,slug') === 'id,title,slug');
t('42703 + web_only 메시지 = 열 없음', W.isMissingWebOnly({ code: '42703', message: 'column articles.web_only does not exist' }));
t('다른 오류는 열 없음이 아니다', !W.isMissingWebOnly({ code: '42703', message: 'column articles.foo does not exist' }));
t('normalizeWebOnly', W.normalizeWebOnly(true) === true && W.normalizeWebOnly('1') === true &&
  W.normalizeWebOnly(false) === false && W.normalizeWebOnly(undefined) === undefined);

/* ── 4) 실제 핸들러를 가짜 supabase 로 돌린다 ──────────────────── */
function makeFakeSupabase(columnExists) {
  const log = [];
  function builder() {
    const st = { select: null, eqs: [] };
    const b = {
      select(c) { st.select = c; return b; },
      eq(k, v) { st.eqs.push([k, v]); return b; },
      or() { return b; }, order() { return b; }, range() { return b; }, gt() { return b; },
      then(res, rej) {
        log.push(st);
        const usesCol = /web_only/.test(st.select || '') || st.eqs.some((e) => e[0] === 'web_only');
        const out = (!columnExists && usesCol)
          ? { data: null, error: { code: '42703', message: 'column articles.web_only does not exist' }, count: null }
          : { data: [{ id: 'a1', title: 'x' }], error: null, count: 1 };
        return Promise.resolve(out).then(res, rej);
      },
    };
    return b;
  }
  return { log, client: { from() { return builder(); } } };
}
function stub(rel, exportsObj) {
  const p = require.resolve(path.join(ROOT, rel));
  require.cache[p] = { id: p, filename: p, loaded: true, exports: exportsObj };
}
function loadHandler(fake) {
  const target = require.resolve(path.join(ROOT, 'api/articles/index.js'));
  delete require.cache[target];
  stub('api/_lib/supabase.js', { supabaseAdmin: fake.client });
  stub('api/_lib/cors.js', { handleCors: () => false });
  stub('api/_lib/rateLimit.js', { rateLimit: () => false, RATE_LIMITS: { api: {} } });
  stub('api/_lib/auth.js', { requireAdmin: async () => ({ id: 'u' }) });
  stub('api/_lib/audit.js', { recordContentChange: async () => {}, attachAuthorship: async () => {} });
  return require(target);
}
function fakeRes() {
  const r = { code: 0, body: null, headers: {} };
  r.setHeader = (k, v) => { r.headers[k] = v; };
  r.status = (c) => { r.code = c; return r; };
  r.json = (b) => { r.body = b; return r; };
  return r;
}

(async () => {
  const origErr = console.error; console.error = () => {};
  try {
    // 4-a) 열이 있을 때: 홈 경로는 web_only=false 로 거른다
    let fake = makeFakeSupabase(true);
    let h = loadHandler(fake);
    let res = fakeRes();
    await h({ method: 'GET', headers: {}, query: { status: 'published', limit: '12', page: '1', exclude_web_only: '1' } }, res);
    t('홈 경로: 200 + web_only=false 필터', res.code === 200 && fake.log[0].eqs.some((e) => e[0] === 'web_only' && e[1] === false), JSON.stringify(fake.log));

    // 4-b) 아티클 페이지(기본 호출): 거르지 않는다, web_only 는 응답에 실린다
    fake = makeFakeSupabase(true); h = loadHandler(fake); res = fakeRes();
    await h({ method: 'GET', headers: {}, query: { status: 'published', page: '1' } }, res);
    t('목록 경로: 거르지 않고 web_only 열을 싣는다',
      res.code === 200 && !fake.log[0].eqs.some((e) => e[0] === 'web_only') && /web_only/.test(fake.log[0].select));

    // 4-c) 마이그레이션 전 배포: 500 이 아니라 web_only 없이 다시 읽어 200
    fake = makeFakeSupabase(false); h = loadHandler(fake); res = fakeRes();
    await h({ method: 'GET', headers: {}, query: { status: 'published', limit: '12', page: '1', exclude_web_only: '1' } }, res);
    t('열 없음: 폴백해서 200 (두 번째 쿼리에는 web_only 가 없다)',
      res.code === 200 && fake.log.length === 2 && !/web_only/.test(fake.log[1].select) &&
      !fake.log[1].eqs.some((e) => e[0] === 'web_only'), JSON.stringify({ code: res.code, log: fake.log }));
  } catch (e) {
    t('핸들러 실행 중 예외 없음', false, e && e.stack);
  } finally {
    console.error = origErr;
  }
  console.log(`\nweb-only-articles: ${pass} passed, ${fail} failed`);
  if (fail) process.exit(1);
})();
