/**
 * 인스타 상자는 전부 @pap_magazine 으로 (2026-12-14 도메니코 "전부 pap magazine 으로 유입되게 해주고 pap beauty 는 빼줘")
 * 기사·화보 하단 인스타 상자에서 카테고리별 니치 계정(@papbeauty_ 등) 버튼을 끈다. SSR·SPA 둘 다.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
function t(n, c) { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n); } }

const seo = fs.readFileSync(path.join(ROOT, 'api/_lib/seoRenderer.js'), 'utf8');
t('SSR: 니치 스위치가 꺼져 있다', /const FUNNEL_NICHE_ON = false;/.test(seo));
t('SSR: 하단 상자가 스위치를 거친다', /const nm = FUNNEL_NICHE_ON \? nicheMeta\(record\.category, lang\) : null;/.test(seo));
t('SSR: 니치가 없을 때 @pap_magazine 팔로우 버튼', /return `<p class="igf-copy">\$\{FT\.main\}<\/p>\s*<a class="igf-btn" href="\/api\/ig-out\?src=\$\{IG_SRC\}&to=profile&url=https%3A%2F%2Fwww\.instagram\.com%2Fpap_magazine%2F"/.test(seo));

const art = fs.readFileSync(path.join(ROOT, 'frontend/pap-content-article.js'), 'utf8');
const fnSrc = art.slice(art.indexOf('function _papNicheIg(cat){'), art.indexOf('function _renderArticleDetail('));
const ctx = {};
vm.runInNewContext(fnSrc + '\nthis.f=_papNicheIg;', ctx);
t('SPA: 뷰티 기사에도 니치 계정 없음', ctx.f('Beauty') === null);
t('SPA: 패션·셀럽·아트·컬처도 없음', ['Fashion', 'News', 'Celeb', 'Art', 'Culture'].every((c) => ctx.f(c) === null));
console.log(`\nig-funnel-main-only: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
