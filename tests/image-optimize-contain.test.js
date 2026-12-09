/**
 * Supabase 변환 URL 은 resize=contain 이어야 한다 (2026-12-09 도메니코 "커버이미지가 오류같아").
 * 기본값 cover 에 너비만 주면 높이가 원본 그대로 남아 가운데 띠만 잘려 나온다
 * (Narcise: 원본 3533×5299 → width=1600 결과 1600×5299). contain 은 1600×2400.
 * 서브미션 승인이 cover_image 를 getOptimizedHero 로 만들기 때문에 여기서 막는다.
 */
'use strict';
const path = require('path');
const { getOptimizedUrl, getOptimizedHero, getOptimizedThumbnail, optimizeGallery } = require(path.join(__dirname, '..', 'api/_lib/imageOptimize.js'));
let pass = 0, fail = 0;
function t(n, c, d) { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n, d || ''); } }
const U = 'https://x.supabase.co/storage/v1/object/public/submissions/u/a.jpg';
const hero = getOptimizedHero(U);
t('커버(1600) 는 resize=contain', /\/render\/image\/public\/submissions\/u\/a\.jpg\?width=1600&quality=85&format=webp&resize=contain$/.test(hero), hero);
t('썸네일(600) 도 resize=contain', /width=600.*&resize=contain$/.test(getOptimizedThumbnail(U)));
t('갤러리 세 크기 모두 contain', optimizeGallery([U]).every((g) => [g.large, g.medium, g.thumbnail].every((u) => /&resize=contain$/.test(u))));
t('Supabase 주소가 아니면 그대로', getOptimizedUrl('https://cdn.example/a.jpg', {}) === 'https://cdn.example/a.jpg');
t('resize 가 두 번 붙지 않는다', (hero.match(/resize=/g) || []).length === 1);
console.log(`\nimage-optimize-contain: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
