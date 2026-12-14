/**
 * 웹 전용 기사의 인스타 프로필 카드 (2026-12-14 도메니코 "카드만 만들어줘")
 *
 * 웹 전용 기사는 인스타에 원본 게시물이 없다. 그 자리에 인스타 임베드처럼 생긴 프로필 카드를
 * 그리고, 링크는 전부 프로필 첫 화면으로 보낸다. SSR·SPA 가 같은 /pap-ig-card.js 로 그린다.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
function t(n, c) { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n); } }

// ── 1. 카드 그리기 (브라우저 파일을 최소 가짜 DOM 으로 돌린다) ──
const cardSrc = fs.readFileSync(path.join(ROOT, 'frontend/pap-ig-card.js'), 'utf8');
const fakeDoc = {
  readyState: 'complete', documentElement: { getAttribute: () => 'ko' },
  head: { appendChild() {} }, getElementById: () => null,
  createElement: () => ({}), querySelectorAll: () => [], addEventListener() {},
};
const win = {};
vm.runInNewContext(cardSrc, { window: win, document: fakeDoc, localStorage: { getItem: () => null }, fetch: () => Promise.resolve(null), Intl, encodeURIComponent, String, Array, Promise });
const C = win.PapIgCard;
t('PapIgCard 가 생긴다', C && typeof C._html === 'function' && typeof C.mount === 'function');
const el = (lang, src) => ({ getAttribute: (k) => (k === 'data-lang' ? lang : k === 'data-src' ? src : null) });
const posts6 = Array.from({ length: 6 }, (_, i) => ({ img: 'https://igcazquhkwxtqsaqpznx.supabase.co/storage/v1/object/public/media/ig-articles/' + i + '/0.jpg' }));
const ko = C._html(el('ko', 'ssr_igcard'), { followers: 387765, posts: posts6 });
const hrefs = ko.match(/href="[^"]+"/g) || [];
t('링크가 여러 개 있다(아바타·이름·버튼·사진·더 보기)', hrefs.length >= 5);
t('모든 링크가 ig-out → 프로필', hrefs.every((h) => /\/api\/ig-out\?src=ssr_igcard&to=profile&url=https%3A%2F%2Fwww\.instagram\.com%2Fpap_magazine%2F"/.test(h)));
t('게시물(/p/, /reel/) 링크는 없다', !/instagram\.com%2F(p|reel)%2F/.test(ko));
t('한국어: 프로필 보기 · Instagram에서 더 보기', /프로필 보기/.test(ko) && /Instagram에서 더 보기/.test(ko));
t('한국어: 팔로워 숫자가 줄여서 나온다', /38\.8만 팔로워/.test(ko));
t('썸네일 6장, Vercel 이미지 최적화(w=320)', (ko.match(/<img src="\/_vercel\/image\?url=/g) || []).length === 6 && /&amp;w=320&amp;q=75/.test(ko));
const en = C._html(el('en', 'igcard'), { followers: 387765, posts: posts6.slice(0, 2) });
t('영어: 388K followers', /388K followers/.test(en));
t('사진이 3장 미만이면 격자를 그리지 않는다', !/pap-igcard-grid/.test(en));
t('SPA 라벨(igcard)', /src=igcard&to=profile/.test(en));
const none = C._html(el('it', 'igcard'), null);
t('데이터가 없어도 카드는 그려진다(숫자 줄 없음)', /pap_magazine/.test(none) && !/pap-igcard-fol/.test(none) && /Vedi profilo/.test(none));
t('9개 언어 사전', ['ko', 'en', 'it', 'fr', 'es', 'de', 'ja', 'zh', 'ru'].every((l) => C._T[l] && C._T[l].v && C._T[l].m && C._T[l].c && C._T[l].f));
t('모르는 언어는 영어로', /View profile/.test(C._html(el('xx', 'igcard'), null)));
t('글에 대시(—, –)가 없다', !/[—–]/.test(cardSrc));

// ── 2. 계측 라벨 ──
const igOut = fs.readFileSync(path.join(ROOT, 'api/ig-out.js'), 'utf8');
t('ig-out 허용 라벨에 igcard·ssr_igcard', /'igcard', 'ssr_igcard'/.test(igOut));

// ── 3. SSR: 인스타 원본이 없는 기사에만 ──
const seo = fs.readFileSync(path.join(ROOT, 'api/_lib/seoRenderer.js'), 'utf8');
t('SSR 자리: 기사 + 인스타 원본 없음 조건', /kind === 'article' && !\(record\.source_instagram_url && \/instagram\\\.com\/\.test\(String\(record\.source_instagram_url\)\)\) \? `\s*<div data-pap-igcard data-src="ssr_igcard"/.test(seo));
t('SSR 이 같은 파일을 부른다', /<script src="\/pap-ig-card\.js\?v=2" defer><\/script>/.test(seo));

// ── 4. SPA: 원본 없는 기사 분기 ──
const art = fs.readFileSync(path.join(ROOT, 'frontend/pap-content-article.js'), 'utf8');
t('SPA: 원본 없으면 카드 자리를 만든다', /igCta\.innerHTML='<div data-pap-igcard data-src="igcard"/.test(art) && /_papLoadIgCard\(igCta\)/.test(art));
t('SPA: 같은 파일을 한 번만 불러온다', /s\.id='papIgCardJs'; s\.src='\/pap-ig-card\.js\?v=2'/.test(art));
const htmls = ['about', 'articles', 'business', 'community', 'contact', 'films', 'index', 'pullletter', 'submission', 'subscribe'];
t('캐시버스트: pap-content-article.js v>=55 (10개 HTML)', htmls.every((h) => (Number(((fs.readFileSync(path.join(ROOT, 'frontend', h + '.html'), 'utf8')).match(/pap-content-article\.js\?v=(\d+)/) || [])[1]) >= 55)));

// ── 5. API: 가짜 supabase 로 실제 실행 ──
const supaPath = require.resolve(path.join(ROOT, 'api/_lib/supabase.js'));
const rows = {
  ig_account_snapshot: { data: { followers: 387765, media_count: 5744 } },
  articles: { data: [
    { thumbnail_url: 'https://evil.example.com/x.jpg' },
    ...posts6.map((p) => ({ thumbnail_url: p.img })),
    { thumbnail_url: posts6[0].img },
  ] },
};
const calls = [];
function q(table) {
  const b = {
    select() { return b; }, eq(...a) { calls.push([table, 'eq', ...a]); return b; }, not(...a) { calls.push([table, 'not', ...a]); return b; },
    order() { return b; }, limit() { return b; },
    maybeSingle() { return Promise.resolve(rows[table]); },
    then(r, j) { return Promise.resolve(rows[table]).then(r, j); },
  };
  return b;
}
require.cache[supaPath] = { id: supaPath, filename: supaPath, loaded: true, exports: { supabaseAdmin: { from: q } } };
const handler = require(path.join(ROOT, 'api/ig-card.js'));
const res = { h: {}, code: 0, body: null, setHeader(k, v) { this.h[k] = v; }, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
handler({ method: 'GET' }, res).then(() => {
  t('API 200 + 팔로워', res.code === 200 && res.body.followers === 387765 && res.body.handle === 'pap_magazine');
  t('API: 우리 저장소 사진만, 최대 6장', res.body.posts.length === 6 && res.body.posts.every((p) => p.img.startsWith('https://igcazquhkwxtqsaqpznx.supabase.co/')));
  t('API: 발행된·인스타 원본 있는 기사만', calls.some((c) => c[0] === 'articles' && c[1] === 'eq' && c[2] === 'status' && c[3] === 'published')
    && calls.some((c) => c[0] === 'articles' && c[1] === 'not' && c[2] === 'source_instagram_url'));
  t('API: 엣지 캐시', /s-maxage=1800/.test(res.h['Cache-Control'] || ''));
  const r2 = { ...res, h: {}, setHeader(k, v) { this.h[k] = v; }, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
  return handler({ method: 'POST' }, r2).then(() => t('API: GET 만', r2.code === 405));
}).then(() => {
  console.log(`\nig-profile-card: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}).catch((e) => { console.error(e); process.exit(1); });
