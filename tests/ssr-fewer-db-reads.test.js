/**
 * B 2단계: 페이지 하나가 DB 를 덜 읽는가 (2026-12-21)
 *  - 기사: 평범한 슬러그는 custom_url·slug 를 한 번에 묻는다(종전 2번 → 1번). 우선순위(custom_url 먼저)는 그대로.
 *  - 화보: '최신 10편' id 를 60초 메모리에 둔다(페이지마다 같은 질문).
 * 검증: 실제 핸들러·함수를 가짜 DB 로 돌려 질문 수와 결과를 센다.
 */
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
function t(n, c, d){ if(c){pass++;console.log('  ✓',n);} else {fail++;console.log('  ✗',n); if(d)console.log('     ',d);} }
(async () => {
  console.log('\n=== 페이지당 DB 읽기 줄이기 ===');
  // 1) latestFreeIds 메모
  const acc = require(path.join(ROOT, 'api/_lib/editorialAccess.js'));
  let q = 0, fail1 = false;
  const db = { from: () => { q++; const b = { select: () => b, eq: () => b, order: () => b, limit: async () => fail1 ? { data: null, error: { message: 'x' } } : { data: [{ id: 'a' }, { id: 'b' }], error: null } }; return b; } };
  acc.latestFreeIds._reset && acc.latestFreeIds._reset();
  const s1 = await acc.latestFreeIds(db); const s2 = await acc.latestFreeIds(db);
  t('최신 10편 id: 두 번 물어도 DB 는 1번', q === 1 && s1.has('a') && s2.has('b'), 'q=' + q);
  s1.add('zzz'); const s3 = await acc.latestFreeIds(db);
  t('돌려준 집합을 고쳐도 저장본은 안 바뀐다', !s3.has('zzz'));
  acc.latestFreeIds._reset(); fail1 = true; q = 0;
  const e1 = await acc.latestFreeIds(db); fail1 = false; const e2 = await acc.latestFreeIds(db);
  t('실패한 결과는 저장하지 않는다(다음에 다시 묻는다)', e1.size === 0 && e2.size === 2 && q === 2, 'q=' + q);

  // 2) 기사 빠른 길: 질문 1번으로 찾고, custom_url 이 slug 보다 먼저
  const calls = [];
  const rows = [
    { id: '1', slug: 'hello-world', custom_url: null, title: 'A', status: 'published', published_date: '2026-12-01' },
    { id: '2', slug: 'other', custom_url: 'hello-world', title: 'B', status: 'published', published_date: '2026-12-02' },
  ];
  function builder(table) {
    const st = { table, filters: [], or: null, single: false };
    const b = new Proxy({}, { get: (_, k) => {
      if (k === 'then') return (res) => { calls.push(st); let d = [];
        if (table === 'articles' && st.or) d = rows.filter((r) => st.or.includes('custom_url.eq.' + r.custom_url) || st.or.includes('slug.eq.' + r.slug));
        res({ data: st.single ? (d[0] || null) : d, error: null }); };
      if (k === 'or') return (v) => { st.or = v; return b; };
      if (k === 'eq') return (c, v) => { st.filters.push(c + '=' + v); return b; };
      if (k === 'maybeSingle' || k === 'single') return () => { st.single = true; return b; };
      return () => b;
    } });
    return b;
  }
  const sb = { from: (tb) => builder(tb), rpc: async () => ({ data: [], error: null }) };
  const p = require.resolve(path.join(ROOT, 'api/_lib/supabase.js'));
  require.cache[p] = { id: p, filename: p, loaded: true, exports: { supabase: sb, supabaseAdmin: sb } };
  const handler = require(path.join(ROOT, 'api/seo/article/[slug].js'));
  const res = { statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k] = v; }, getHeader() {}, status(c) { this.statusCode = c; return this; }, send(b) { this.body = String(b || ''); return this; }, end() { return this; }, json() { return this; }, redirect(c, u) { this.statusCode = typeof c === 'number' ? c : 302; this.loc = typeof c === 'number' ? u : c; return this; } };
  const ol = console.log, ow = console.warn, oe = console.error; console.log = () => {}; console.warn = () => {}; console.error = () => {};
  try { await handler({ method: 'GET', query: { slug: 'hello-world' }, headers: {}, url: '/article/hello-world' }, res); } finally { console.log = ol; console.warn = ow; console.error = oe; }
  const lookups = calls.filter((c) => c.table === 'articles' && (c.or || c.filters.some((f) => /^(custom_url|slug)=/.test(f))) && !c.filters.some((f) => /^id=/.test(f)));
  t('평범한 슬러그: 기사 찾기 질문은 1번', lookups.length === 1 && /custom_url\.eq\.hello-world,slug\.eq\.hello-world/.test(lookups[0].or || ''), JSON.stringify(lookups.map((c) => c.or || c.filters)));
  const loc = String(res.headers.Location || res.headers.location || res.loc || '');
  t('custom_url 일치가 slug 일치보다 먼저(종전 순서 그대로: B 기사로 감)', (res.statusCode === 301 && /other/.test(loc)) || (res.statusCode === 200 && /B/.test(res.body)), res.statusCode + ' ' + loc);
  const src = require('fs').readFileSync(path.join(ROOT, 'api/seo/article/[slug].js'), 'utf8');
  t('쉼표·괄호 슬러그는 빠른 길을 타지 않는다(정규식 가드)', /\/\^\[A-Za-z0-9\._~-\]\+\$\/\.test\(slug\)/.test(src));
  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail) process.exit(1);
})();
