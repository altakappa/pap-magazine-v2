/**
 * 인스타 카드가 뜨는 기사에서는 하단 인스타 상자를 뺀다 (2026-12-14 도메니코 "얘는 빼도 되지 않아?")
 * 웹 전용 기사(인스타 원본 없음)에는 인스타 프로필 카드가 있다. 하단 '.ig-funnel' 상자는 같은 일을 해서 겹친다.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
function t(n, c) { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n); } }
const { renderSeoHtml } = require(path.join(ROOT, 'api/_lib/seoRenderer.js'));
const base = { id: '3a938724-7b7c-4e2e-8840-0c1b99469e12', title: '테스트', slug: 't', status: 'published', published_date: '2026-12-14', content: '<p>본문</p>', category: 'Beauty', thumbnail_url: 'https://igcazquhkwxtqsaqpznx.supabase.co/storage/v1/object/public/media/x.jpg' };
const webOnly = renderSeoHtml('article', { ...base, web_only: true }, { lang: 'ko' });
const fromIg = renderSeoHtml('article', { ...base, source_instagram_url: 'https://www.instagram.com/p/ABC123/' }, { lang: 'ko' });
const ed = renderSeoHtml('editorial', { ...base, title: '화보' }, { lang: 'ko' });
const funnels = (h) => (h.match(/<aside class="ig-funnel"/g) || []).length;
t('웹 전용 기사: 인스타 카드 자리가 있다', /data-pap-igcard data-src="ssr_igcard"/.test(webOnly));
t('웹 전용 기사: 하단 인스타 상자가 없다', funnels(webOnly) === 0);
t('인스타 원본 기사: 카드 없음', !/data-pap-igcard/.test(fromIg));
t('인스타 원본 기사: 하단 상자 그대로(원본 + 팔로우)', funnels(fromIg) === 2 && /Follow @pap_magazine|pap_magazine/.test(fromIg));
t('화보: 하단 상자 그대로', funnels(ed) >= 1);
const art = fs.readFileSync(path.join(ROOT, 'frontend/pap-content-article.js'), 'utf8');
t('SPA: #artIgFunnel 은 늘 숨김', /funnelEl\.style\.display='none';/.test(art) && !/funnelEl\.style\.display=\(a\.ig/.test(art));
t('캐시버스트 v>=57 (10개 HTML)', ['about', 'articles', 'business', 'community', 'contact', 'films', 'index', 'pullletter', 'submission', 'subscribe']
  .every((h) => (Number(((fs.readFileSync(path.join(ROOT, 'frontend', h + '.html'), 'utf8')).match(/pap-content-article\.js\?v=(\d+)/) || [])[1]) >= 57)));
console.log(`\nig-funnel-card-dedupe: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
