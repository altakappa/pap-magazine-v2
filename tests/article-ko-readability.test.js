/**
 * 기사 본문 읽기 편하게 (2026-12-14 도메니코 "기사의 글자 간격을 보기 편하게 정렬해줘")
 * 한국어는 낱말 중간에서 줄을 바꾸지 않고(keep-all), 자간 0, 문단 사이 빈 줄 하나(1.9em). SSR·SPA 같음.
 * keep-all 은 띄어쓰기 없는 일본어·중국어에선 줄바꿈을 막으므로 한국어 화면(html[lang="ko"])에만 건다.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
function t(n, c) { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n); } }
for (const f of ['index.html', 'articles.html']) {
  const s = fs.readFileSync(path.join(ROOT, 'frontend', f), 'utf8');
  t(`SPA ${f}: 한국어만 keep-all·자간 0`, /html\[lang="ko"\] #artDetailDesc\{word-break:keep-all;overflow-wrap:break-word;letter-spacing:0 !important\}/.test(s));
  t(`SPA ${f}: 문단 사이 빈 줄 하나(1.9em)`, /#artDetailDesc p\{margin:0 0 1\.9em\}/.test(s));
  t(`SPA ${f}: keep-all 이 언어 조건 없이 걸리지 않는다`, !/(^|[^\]] )#artDetailDesc\{[^}]*keep-all/m.test(s));
}
const { renderSeoHtml } = require(path.join(ROOT, 'api/_lib/seoRenderer.js'));
const rec = { id: '3a938724-7b7c-4e2e-8840-0c1b99469e12', title: 't', slug: 't', status: 'published', published_date: '2026-12-14', content: '<p>가</p><p>나</p>' };
const ko = renderSeoHtml('article', rec, { lang: 'ko' });
t('SSR: 한국어 본문 keep-all', /html\[lang="ko"\] \.seo-kind-article \.seo-body,[^{]*\{word-break:keep-all;overflow-wrap:break-word;letter-spacing:0\}/.test(ko) && /<html lang="ko"/.test(ko));
t('SSR: 기사 문단 사이 빈 줄 하나(1.9em)', /\.seo-kind-article \.seo-body p\{margin:0 0 1\.9em\}/.test(ko));
const ja = renderSeoHtml('article', rec, { lang: 'ja' });
t('SSR: 일본어 페이지는 html lang="ja" (keep-all 미적용)', /<html lang="ja"/.test(ja));
console.log(`\narticle-ko-readability: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
