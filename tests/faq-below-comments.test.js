/**
 * 자주 묻는 질문은 댓글 아래 (2026-12-14 도메니코 "이것도 댓글창 밑으로 빼줘")
 * SSR(seoRenderer)과 SPA(index.html·articles.html 기사 오버레이) 둘 다 같은 순서.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
function t(n, c) { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n); } }
const { renderSeoHtml } = require(path.join(ROOT, 'api/_lib/seoRenderer.js'));
const rec = { id: '3a938724-7b7c-4e2e-8840-0c1b99469e12', title: 't', slug: 't', status: 'published', published_date: '2026-12-14', content: '<p>x</p>', faq: [{ q: '질문?', a: '답.' }] };
for (const [label, r] of [['웹 전용', { ...rec, web_only: true }], ['인스타 원본', { ...rec, source_instagram_url: 'https://www.instagram.com/p/ABC/' }]]) {
  const h = renderSeoHtml('article', r, { lang: 'ko' });
  const eng = h.indexOf('id="papEngageMount"'), faq = h.indexOf('<section class="seo-faq"');
  t(`SSR ${label}: 댓글 블록 다음에 FAQ`, eng > 0 && faq > eng);
  const after = h.indexOf('data-pap-igcard') > 0 ? h.indexOf('data-pap-igcard') : h.indexOf('<aside class="ig-funnel"');
  t(`SSR ${label}: FAQ 다음에 인스타 자리`, after > faq);
}
for (const f of ['index.html', 'articles.html']) {
  const s = fs.readFileSync(path.join(ROOT, 'frontend', f), 'utf8');
  const eng = s.indexOf('<div class="pap-engage" id="papEngageMount"></div>');
  const faq = s.indexOf('<div id="artFaq"');
  const cta = s.indexOf('<div id="artIgPostCta"');
  t(`SPA ${f}: 댓글 → FAQ → 인스타 자리`, eng > 0 && faq > eng && cta > faq);
}
console.log(`\nfaq-below-comments: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
