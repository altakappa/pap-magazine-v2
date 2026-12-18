/**
 * 기사 SSR mp4 영상 렌더 회귀 테스트 (2026-12-18)
 *
 * [배경] SPA 는 articles.videos(mp4)를 갤러리 위 플레이어로 그리지만 SSR 은
 * 빠져 있어, 링크로 직접 들어온 방문자에게 영상이 안 보였다.
 * 검증: renderSeoHtml 을 실제 실행해 산출 HTML 을 검사한다.
 */
'use strict';
const path = require('path');
const { renderSeoHtml } = require(path.join(__dirname, '..', 'api', '_lib', 'seoRenderer.js'));

let pass = 0, fail = 0;
function t(n, c, d){ if(c){pass++;console.log('  ✓',n);} else {fail++;console.log('  ✗',n); if(d)console.log('     ',d);} }

console.log('\n=== 기사 SSR mp4 영상 ===');
const OK = 'https://igcazquhkwxtqsaqpznx.supabase.co/storage/v1/object/public/media/press/2026-12-18/10/10-v1.mp4';
const base = { slug: 'mp4-test', title: '영상 테스트', title_en: 'Video Test', description: '본문', created_at: '2026-12-18',
  thumbnail_url: 'https://igcazquhkwxtqsaqpznx.supabase.co/storage/v1/object/public/media/press/2026-12-18/10/10-1.jpg' };

const a = renderSeoHtml('article', Object.assign({}, base, { videos: [OK] }), { lang: 'ko' });
t('우리 저장소 mp4 → <video> 렌더', a.includes('<video src="' + OK + '"'));
t('자동재생 조합(muted+playsinline)', /<video[^>]*autoplay muted loop playsinline controls preload="metadata"/.test(a));
t('영상이 갤러리/본문 뒤 같은 영역에 1회만', (a.match(/<video /g) || []).length === 1);

const b = renderSeoHtml('article', Object.assign({}, base, { videos: ['https://evil.example.com/x.mp4', 'javascript:alert(1)', OK + '"><script>'] }), { lang: 'ko' });
t('외부 주소·주입 문자열은 거부', !/<video /.test(b));

const c = renderSeoHtml('article', base, { lang: 'ko' });
t('videos 없으면 영상 섹션 없음', !/seo-mp4/.test(c));

const d = renderSeoHtml('article', Object.assign({}, base, { videos: [OK, OK, OK, OK, OK, OK] }), { lang: 'ko' });
t('최대 4개까지만', (d.match(/<video /g) || []).length === 4);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
