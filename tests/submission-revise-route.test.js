/**
 * 에디토리얼 폼 전용 링크가 갈림길(/submission)로 새지 않게 (2026-12-22)
 *
 * [사고] 11/11 에 /submission 을 '세 갈래 갈림길'로 바꾸고 에디토리얼 폼을 /submission/editorial 로 옮겼다.
 * 그런데 마이페이지 'Revise & resubmit' · 'Go and edit' 버튼은 /submission?revise=<id> 를 그대로 가리켰다.
 * Yufan Feng('The carrier', 보완 요청)이 12/16 · 12/21 · 12/23 세 번 "누르면 서브미션 첫 페이지로 간다"고 메일.
 * 12/22 첫 점검은 rewrite 를 흉내 내지 않은 채 submission.html 을 직접 열어 '정상'으로 잘못 판정했다.
 * 지키는 것:
 *   1. 사이트 어디에도 /submission?revise= · ?pullletter= · ?moodboard= 링크가 없다(전부 /submission/editorial)
 *   2. 옛 링크(메일·북마크)로 와도 갈림길이 폼으로 바로 넘긴다(쿼리·해시 유지)
 *   3. vercel.json: /submission → 갈림길, /submission/editorial → 폼 (이 전제가 바뀌면 이 테스트도 다시 볼 것)
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const FE = path.join(ROOT, 'frontend');
let pass = 0, fail = 0;
function t(n, c, d) { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n); if (d) console.log('     ', d); } }

const bad = [];
const RE = /\/submission\?(revise|pullletter|moodboard)=/;
for (const f of fs.readdirSync(FE)) {
  if (!/\.(html|js)$/.test(f)) continue;
  if (/^submission(-select)?\.html$/.test(f)) continue;   // 폼 자신·갈림길은 설명 주석에 옛 주소가 나온다
  const lines = fs.readFileSync(path.join(FE, f), 'utf8').split('\n');
  lines.forEach((l, i) => { if (RE.test(l) && !/^\s*(\/\/|\*|<!--)/.test(l)) bad.push(f + ':' + (i + 1)); });
}
t('프론트 어디에도 /submission?revise·pullletter·moodboard 링크가 없다', bad.length === 0, bad.join(', '));

const mp = fs.readFileSync(path.join(FE, 'mypage.html'), 'utf8');
t('마이페이지 수정 버튼 4곳 + 풀레터 1곳이 /submission/editorial 로 간다',
  (mp.match(/\/submission\/editorial\?revise=/g) || []).length === 4 && /\/submission\/editorial\?pullletter=/.test(mp));
const cv = fs.readFileSync(path.join(FE, 'community-v2.js'), 'utf8');
t('무드보드 → 서브미션도 /submission/editorial', /'\/submission\/editorial\?moodboard='/.test(cv));
t('community-v2.js 캐시버스트 올림(v7 이상)', /community-v2\.js\?v=([7-9]|\d{2,})"/.test(fs.readFileSync(path.join(FE, 'community.html'), 'utf8')));

const sel = fs.readFileSync(path.join(FE, 'submission-select.html'), 'utf8');
const head = sel.slice(0, sel.indexOf('</head>'));
t('갈림길: ?revise·pullletter·moodboard 면 /submission/editorial 로 바로 넘긴다(쿼리·해시 유지, head 안)',
  /q\.get\('revise'\)\|\|q\.get\('pullletter'\)\|\|q\.get\('moodboard'\)/.test(head) && /location\.replace\('\/submission\/editorial'\+location\.search\+location\.hash\)/.test(head));
// 실행해서 확인
{
  const m = head.match(/<script>\s*\/\*[\s\S]*?\*\/\s*(\(function\(\)\{[\s\S]*?\}\)\(\);)\s*<\/script>/);
  const run = (search) => { let to = null; const location = { search, hash: '#x', replace: (u) => { to = u; } };
    new Function('location', 'URLSearchParams', m[1])(location, URLSearchParams); return to; };
  t('실행: ?revise=abc → /submission/editorial?revise=abc#x', m && run('?revise=abc') === '/submission/editorial?revise=abc#x');
  t('실행: 쿼리 없으면 갈림길에 머문다', m && run('') === null && run('?utm_source=x') === null);
}

const vj = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
const rw = (src) => (vj.rewrites || []).find((r) => r.source === src);
t('전제: /submission → 갈림길, /submission/editorial → 폼', rw('/submission') && rw('/submission').destination === '/submission-select.html' && rw('/submission/editorial') && rw('/submission/editorial').destination === '/submission.html');

console.log(`\npassed: ${pass}   failed: ${fail}`);
if (fail) process.exit(1);
console.log('✅ submission-revise-route passed');
