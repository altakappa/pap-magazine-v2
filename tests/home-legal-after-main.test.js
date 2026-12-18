/**
 * 첫 화면에서 약관·개인정보 글이 본문보다 뒤에 있다 (2026-12-18)
 *
 * 왜: 12/18 전체 점검에서, 첫 화면(/)을 글로만 읽으면 이용약관과 개인정보처리방침 약 1만 자가
 * 본문보다 먼저 나왔다. 사람 눈에는 숨겨진 겹침 화면이지만, 화면을 그리지 않는 로봇
 * (AI 답변 엔진의 실시간 읽기)은 약관부터 읽는다. /en, /ja 는 로봇용 화면이 따로 있고 / 만 없다.
 *
 * 이 테스트가 지키는 것
 *   1. 두 겹침 화면이 </main> 과 </footer> 뒤에 있다.
 *   2. 옮기면서 깨지지 않았다: 하나씩만 있고, 닫기 단추와 안내 칸이 그대로다.
 *   3. 같이 있던 가입 창과 검색 칸은 제자리(본문 앞)다. 이번에 옮긴 것은 약관 둘뿐이다.
 *   4. 겹침 화면이 자리와 무관하게 뜨는 꼴(position:fixed)이다. 이 전제가 깨지면 옮긴 것이 화면을 바꾼다.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const R = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
function t(n, c, d) { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n); if (d !== undefined) console.log('     ', typeof d === 'string' ? d : JSON.stringify(d)); } }

const html = R('frontend/index.html');
const css = R('frontend/pap-styles.css');
const js = R('frontend/pap-static.js');
const count = (s, k) => s.split(k).length - 1;
const at = (k) => html.indexOf(k);

console.log('\n[1] 자리');
t('약관 화면이 본문(</main>) 뒤에 있다', at('id="termsPage"') > at('</main>') && at('</main>') > 0, [at('id="termsPage"'), at('</main>')]);
t('개인정보 화면이 본문 뒤에 있다', at('id="privacyPage"') > at('</main>'));
t('둘 다 꼬리말(</footer>) 뒤, </body> 앞에 있다', at('id="termsPage"') > at('</footer>') && at('id="privacyPage"') < html.lastIndexOf('</body>'));
t('약관 제목 글이 본문 시작(<main)보다 뒤에 처음 나온다', at('<h2>이용약관</h2>') > at('<main'));
const beforeMain = html.slice(html.indexOf('<body'), at('<main')).replace(/<script[\s\S]*?<\/script>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
t('본문 앞에 남은 글이 짧다 (2,000자 미만. 전에는 약 1만 자)', beforeMain.length < 2000, beforeMain.length);
t('본문 앞에 약관·개인정보 본문이 없다', !/시행일|개인정보처리방침/.test(beforeMain));

console.log('\n[2] 깨지지 않았다');
t('약관 화면은 하나', count(html, 'id="termsPage"') === 1);
t('개인정보 화면은 하나', count(html, 'id="privacyPage"') === 1);
t('닫기 단추가 그대로다', count(html, "closePage('termsPage')") === 2 && count(html, "closePage('privacyPage')") === 2);
t('언어 안내 칸이 그대로다', count(html, 'id="termsLangNotice"') === 1 && count(html, 'id="privacyLangNotice"') === 1);
const blk = html.slice(html.indexOf('<!-- Terms of Service Overlay -->'), html.lastIndexOf('</body>'));
const terms = html.slice(html.indexOf('<!-- Terms of Service Overlay -->'), html.indexOf('<!-- Privacy Policy Overlay -->'));
t('약관 구역의 div 가 짝이 맞는다', (terms.match(/<div\b/g) || []).length === count(terms, '</div>'), [(terms.match(/<div\b/g) || []).length, count(terms, '</div>')]);
t('주석 순서: 약관 다음에 개인정보', html.indexOf('<!-- Terms of Service Overlay -->') < html.indexOf('<!-- Privacy Policy Overlay -->') && blk.length > 5000);

console.log('\n[3] 옮긴 것은 약관 둘뿐');
t('가입 창은 본문 앞 그대로', at('id="signupPopup"') > 0 && at('id="signupPopup"') < at('<main'));
t('검색 칸은 본문 앞 그대로', at('id="searchBar"') > 0 && at('id="searchBar"') < at('<main'));

console.log('\n[4] 자리와 무관하게 뜨는 꼴이라는 전제');
const rule = (css.match(/\.page-overlay\{[^}]*\}/) || [''])[0];
t('겹침 화면은 화면에 고정이다 (position:fixed, inset:0)', /position:fixed/.test(rule) && /inset:0/.test(rule), rule);
t('평소에는 숨겨져 있다 (visibility:hidden)', /visibility:hidden/.test(rule));
t('여는 함수는 부를 때 id 로 찾는다 (자리 순서에 기대지 않는다)', /function openPage\(id\)/.test(js) && /getElementById\(id\)/.test(js.slice(js.indexOf('function openPage(id)'), js.indexOf('function openPage(id)') + 900)));
t('npm test 에 등록', JSON.parse(R('package.json')).scripts.test.includes('node tests/home-legal-after-main.test.js'));

console.log(`\npassed: ${pass}   failed: ${fail}`);
process.exit(fail ? 1 : 0);
