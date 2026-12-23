/**
 * 서브미션 인스타그램 칸은 "@아이디" 만 (2026-12-23)
 * 도메니코: "www.instagram.com/balenciaga 이런식으로 절대 못쓰게해줘. @balenciaga 무조건 이렇게 써야해"
 * 지키는 것:
 *   1. 규칙(api/_lib/igHandleFormat): 주소는 거절, 아이디 문법 아니면 거절, '@' 없는 아이디는 '@아이디' 로 맞춤
 *   2. 대상 칸: 룩·팀·모델·에이전시·스튜디오 인스타
 *   3. 서버: POST(index.js)·PUT(재제출, [id].js) 둘 다 400 INSTAGRAM_HANDLE_FORMAT, 통과하면 '@' 로 맞춰 저장
 *   4. 제출 화면: 칸을 벗어날 때 표시·'@' 붙이기, 제출 직전 막기, 9개 언어 안내
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const R = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
function t(n, c, d) { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n); if (d) console.log('     ', d); } }

const F = require('../api/_lib/igHandleFormat');
console.log('\n=== 1. 규칙 ===');
const cases = [
  ['@balenciaga', true, '@balenciaga'], ['balenciaga', true, '@balenciaga'], ['  @Maison.Margiela_ ', true, '@Maison.Margiela_'], ['', true, ''],
  ['www.instagram.com/balenciaga', false, 'url'], ['https://www.instagram.com/balenciaga/', false, 'url'], ['instagram.com/balenciaga', false, 'url'],
  ['http://instagr.am/balenciaga', false, 'url'], ['@balenciaga/', false, 'url'],
  ['@bal enciaga', false, 'invalid'], ['@', false, 'invalid'], ['@발렌시아가', false, 'invalid'], ['@' + 'a'.repeat(31), false, 'invalid'],
];
cases.forEach(([v, ok, exp]) => {
  const r = F.check(v);
  t(JSON.stringify(v) + ' → ' + (ok ? exp : '거절(' + exp + ')'), ok ? (r.ok && r.value === exp) : (!r.ok && r.reason === exp), JSON.stringify(r));
});

console.log('\n=== 2. 대상 칸 ===');
const data = {
  instagram: 'studio_x',
  looks: [{ n: 1, items: [{ type: 'Dress', brand: 'Balenciaga', instagram: 'www.instagram.com/balenciaga' }, { type: 'Bag', brand: 'Loewe', instagram: 'loewe' }] }],
  team: [{ role: 'Photographer', name: 'A B', instagram: 'https://instagram.com/ab/' }, { role: 'Stylist', name: 'C D', instagram: '', website: 'https://cd.com' }],
  models: [{ name: 'E F', instagram: '@ef', agency: 'G', agencyInstagram: 'instagram.com/g_models' }],
};
const bad = F.violations(data);
t('주소 3개(룩·팀·에이전시)를 찾는다, 웹사이트 칸은 건드리지 않는다', bad.length === 3 && bad.every((b) => b.reason === 'url'), JSON.stringify(bad));
t('거절 응답 코드·예시 문구', F.rejection(bad).code === 'INSTAGRAM_HANDLE_FORMAT' && /@balenciaga/.test(F.rejection(bad).message));
const ok = { instagram: 'studio_x', looks: [{ n: 1, items: [{ brand: 'Loewe', instagram: 'loewe' }] }], team: [{ role: 'P', name: 'A', instagram: 'ab' }], models: [{ name: 'E', instagram: '@ef', agencyInstagram: 'gm' }] };
t('통과한 값은 @ 로 맞춘다', F.violations(ok).length === 0 && F.canonicalize(ok) && ok.looks[0].items[0].instagram === '@loewe' && ok.team[0].instagram === '@ab' && ok.models[0].agencyInstagram === '@gm' && ok.instagram === '@studio_x' && ok.models[0].instagram === '@ef');

console.log('\n=== 3. 서버 ===');
for (const f of ['api/submissions/index.js', 'api/submissions/[id].js']) {
  const s = R(f);
  // index.js 는 400 을 _reject400 헬퍼로만 낸다(submission-translate-guard 테스트 규칙)
  t(f + ': 영어 검사 다음에 형식 검사 → 400, 통과하면 canonicalize',
    /require\('\.\.\/_lib\/igHandleFormat'\)/.test(s) && /englishOnly\.rejection\(_nonLatin\)\);\s*\}\s*\/\/ 2026-12-23[^\n]*\n\s*const _igBad = igFormat\.violations\(data\);\s*if \(_igBad\.length\) \{[\s\S]{0,260}(return res\.status\(400\)\.json\(igFormat\.rejection\(_igBad\)\)|return _reject400\(res, user, _igRej\.code, _igRej\.message, \{ violations: _igBad \}\));\s*\}\s*igFormat\.canonicalize\(data\);/.test(s));
}
t('제출 화면: 서버 400 INSTAGRAM_HANDLE_FORMAT 을 언어별 안내로', /if\(code==='INSTAGRAM_HANDLE_FORMAT'\)\{[\s\S]{0,250}return _papIgMsg\(\)/.test(R('frontend/submission.html')));

console.log('\n=== 4. 제출 화면 ===');
const h = R('frontend/submission.html');
t('칸 목록: 스튜디오·팀(인스타 종류)·모델·에이전시·룩·공동작업자', /getElementById\('studioInsta'\)/.test(h) && /sel\.value==='instagram'/.test(h) && /if\(ins\[1\]\) out\.push\(ins\[1\]\); if\(ins\[3\]\) out\.push\(ins\[3\]\);/.test(h) && /#lookList \.look-item/.test(h) && /#collabList \.collab-input/.test(h));
t('칸을 벗어날 때: 주소면 빨간 표시, 아이디만이면 @ 붙임', /addEventListener\('focusout'/.test(h) && /t\.value='@'\+v/.test(h));
t('제출 직전 막기 (submitForm 안, 이미지 검사 전)', /var _igBad=_papIgFormatAudit\(\);\s*if\(_igBad\.length\)\{[\s\S]{0,300}return;\s*\}\s*\/\/ Count total images/.test(h));
const toast = h.slice(h.indexOf('function _papIgMsg'), h.indexOf("document.addEventListener('focusout'"));
t('안내 9개 언어, 예시 @balenciaga', ['ko', 'en', 'zh', 'ja', 'it', 'fr', 'es', 'ru', 'de'].every((l) => new RegExp('\\b' + l + ":'[^']*@balenciaga").test(toast)));
// 화면 쪽 판정을 실제로 돌려 본다
const fnSrc = h.slice(h.indexOf('function _papIgIsUrl'), h.indexOf('function _papIgInputs'));
const ctx = {}; new Function('ctx', fnSrc + '; ctx.bad=_papIgBad;')(ctx);
t('화면 판정 = 서버 판정', cases.every(([v, okc]) => ctx.bad(v) === !okc), cases.filter(([v, okc]) => ctx.bad(v) !== !okc).map((c) => c[0]).join(', '));

// ── 게재 후 크레딧 수정 화면 (2026-12-23 "이것도 맞춰줘") ──
{
  const ce = require('../api/_lib/creditEdit');
  const b1 = ce.sanitizeBrands([{ name: 'balenciaga', instagram: 'www.instagram.com/balenciaga' }]);
  t('크레딧 수정: 브랜드 인스타 주소는 거절', b1.rows === null && b1.code === 'INSTAGRAM_HANDLE_FORMAT', JSON.stringify(b1));
  const c1 = ce.sanitizeCredits([{ name: 'Kim', roles: ['Photographer'], instagram: 'https://instagram.com/kim' }]);
  t('크레딧 수정: 팀 인스타 주소는 거절', c1.rows === null && c1.code === 'INSTAGRAM_HANDLE_FORMAT', JSON.stringify(c1));
  const b2 = ce.sanitizeBrands([{ name: 'Balenciaga', instagram: 'balenciaga' }]);
  t('크레딧 수정: @ 없는 아이디는 @ 를 붙여 받는다', b2.rows && b2.rows[0].instagram === '@balenciaga');
  const c2 = ce.sanitizeCredits([{ name: 'Kim', roles: ['Photographer'], instagram: '' }]);
  t('크레딧 수정: 빈 칸은 그대로 받는다', c2.rows && c2.rows[0].instagram === '');
  const API = fs.readFileSync(path.join(__dirname, '..', 'api/editorials/[id]/credits.js'), 'utf8');
  t('크레딧 수정 API 가 코드를 돌려준다', /code: c\.code \|\| null/.test(API) && /code: b\.code \|\| null/.test(API));
  const MP = fs.readFileSync(path.join(__dirname, '..', 'frontend/mypage.html'), 'utf8');
  t('크레딧 수정 화면도 저장 전에 막는다', /인스타그램은 @아이디 형식으로만/.test(MP) && /_igRows\[g\]\.instagram = '@' \+ _bare/.test(MP));
}

console.log(`\npassed: ${pass}   failed: ${fail}`);
if (fail) process.exit(1);
console.log('✅ ig-handle-format passed');
