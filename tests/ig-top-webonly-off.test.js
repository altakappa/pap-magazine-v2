/**
 * 위쪽 '◎ PAP 인스타그램 팔로우' 줄은 웹 전용 기사에서만 뺀다
 * (2026-12-14 도메니코 "이것도 제거해줘" → 범위 "웹 전용 기사에서만 (추천)").
 * 30일 인스타 클릭의 대부분(ssr_top 2,863)이 이 줄에서 나오므로 원본 있는 기사·화보는 그대로 둔다.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
function t(n, c) { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n); } }
const { renderSeoHtml } = require(path.join(ROOT, 'api/_lib/seoRenderer.js'));
const rec = { id: '3a938724-7b7c-4e2e-8840-0c1b99469e12', title: 't', slug: 't', status: 'published', published_date: '2026-12-14', content: '<p>x</p>' };
const top = (h) => (h.match(/<a class="ig-top"/g) || []).length;
t('웹 전용 기사: 위 줄 없음', top(renderSeoHtml('article', { ...rec, web_only: true }, { lang: 'ko' })) === 0);
t('인스타 원본 기사: 위 줄 그대로', top(renderSeoHtml('article', { ...rec, source_instagram_url: 'https://www.instagram.com/p/ABC/' }, { lang: 'ko' })) === 1);
t('화보: 위 줄 그대로', top(renderSeoHtml('editorial', { ...rec }, { lang: 'ko' })) === 1);
const art = fs.readFileSync(path.join(ROOT, 'frontend/pap-content-article.js'), 'utf8');
t('SPA: 원본 없으면 위 줄을 비운다', /if \(_igTop && !_hasIgSrc\) \{ _igTop\.innerHTML = ''; \}/.test(art));
t('SPA: 원본 있으면 spa_top 그대로', /window\.papIgTopHtml\(a && a\.ig, \{ src: 'spa_top' \}\)/.test(art));
console.log(`\nig-top-webonly-off: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
