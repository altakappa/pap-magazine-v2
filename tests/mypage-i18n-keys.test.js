/**
 * 마이페이지 다국어 키 누락 → 'undefined' 표시 (2026-11-30 회원 신고: 중국어 사용 스탠다드 회원,
 * 다운로드 칸에 "undefined"). 원인: it/fr/es/ja/zh/ru/de 사전에 16개 키가 없었고,
 * renderDownloads() 가 _t.downloadOpen 등을 폴백 없이 바로 찍었다.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'frontend/mypage.html'), 'utf8');
let pass = 0, fail = 0;
function t(n, c) { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n); } }

// 첫 번째 LANG 사전(ko~de 한 줄씩)을 그대로 읽어 비교
const start = html.indexOf('var LANG');
const lines = html.slice(start).split('\n');
const dict = {};
for (const line of lines.slice(1, 15)) {
  const m = line.match(/^\s*(ko|en|it|fr|es|ja|zh|ru|de):(\{.*\}),?\s*$/);
  if (m) dict[m[1]] = (0, eval)('(' + m[2] + ')');
}
t('9개 언어 사전을 모두 읽었다', Object.keys(dict).length === 9);
const enKeys = Object.keys(dict.en || {});
for (const l of Object.keys(dict)) {
  const miss = enKeys.filter((k) => !(k in dict[l]));
  t(l + ': 영어 사전의 키가 하나도 빠지지 않았다' + (miss.length ? ' (빠짐: ' + miss.join(',') + ')' : ''), miss.length === 0);
}
for (const l of Object.keys(dict)) {
  t(l + ': 다운로드 문구 3종이 비어 있지 않다', ['downloadsLocked', 'downloadsEmpty', 'downloadOpen'].every((k) => typeof dict[l][k] === 'string' && dict[l][k].trim()));
}
t('setLang: 키 단위 영어 폴백(Object.assign)', /_t = Object\.assign\(\{\}, LANG\.en, LANG\[l\] \|\| LANG\.en\);/.test(html));
t('첫 로드: 키 단위 영어 폴백(Object.assign)', /_t = Object\.assign\(\{\}, LANG\.en, LANG\[saved\] \|\| LANG\.en\);/.test(html));
t('옛 통째 폴백 줄이 남아 있지 않다', !/_t = LANG\[(l|saved)\] \|\| LANG\.en \|\| LANG\.ko;/.test(html));

console.log(`\nmypage-i18n-keys: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
