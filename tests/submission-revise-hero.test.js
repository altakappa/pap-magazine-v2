/**
 * 제출본 수정 화면이 새 제출 화면처럼 보이지 않게 (2026-12-22)
 *
 * [배경] Yufan Feng('The carrier', 보완 요청 상태)이 "마이페이지에서 수정하기를 누르면 새 제출 페이지로 간다"고
 * 12/16·12/21 두 번 메일을 보냈다. 실제로는 ?revise= 화면이 열리고 내용도 채워지지만,
 * 맨 위 큰 제목이 그대로 "SUBMISSION", 설명이 "에디토리얼을 제출하세요" 라서 새 제출로 보였다.
 * 지키는 것: 수정 화면은 제목·설명 자리부터 '제출본 수정'이라고 말한다(안내 띠를 닫아도).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'frontend', 'submission.html'), 'utf8');
let pass = 0, fail = 0;
function t(n, c) { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n); } }

const fn = src.slice(src.indexOf('async function loadReviseSubmission('), src.indexOf("// renderLookThumbs and renderF need to be aware"));
t('불러오기 성공 시 큰 제목을 reviseHero 로 바꾼다', /_h1\.textContent = _t\('reviseHero'\)/.test(fn));
t('원래 설명(pageDesc)은 숨기고 수정 안내 줄을 넣는다', /p\[data-i18n="pageDesc"\]/.test(fn) && /_t\('reviseHeroSub', \{ title:/.test(fn));
t('안내 띠(banner) 유무와 상관없이 바꾼다 (띠 코드보다 앞)', fn.indexOf("_t('reviseHero')") > 0 && fn.indexOf("_t('reviseHero')") < fn.indexOf("var banner = document.getElementById('_reviseBanner');"));
for (const lang of ['ko', 'en', 'de', 'it', 'fr', 'es', 'ja', 'zh']) {
  const line = (src.match(new RegExp('\\n' + lang + ':\\{paidCompareYearly:[^\\n]*')) || [''])[0];
  t(lang + ' 문구가 있다 (제목 + 패션 필름 안내)', /reviseHero:'(?:[^'\\]|\\.)+',reviseHeroSub:'(?:[^'\\]|\\.)*\{title\}/.test(line));
}
console.log(`\npassed: ${pass}   failed: ${fail}`);
if (fail) process.exit(1);
console.log('✅ submission-revise-hero passed');
