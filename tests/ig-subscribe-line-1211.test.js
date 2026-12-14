/**
 * 인스타 캡션 구독 안내 문구 (2026-12-11 도메니코)
 * "**Subscribe to the PAP platform to enjoy affordable access to a range of premium services,
 *  including tearsheet downloads, IG collaborator tag*, and more."
 * 새로 만드는 캡션(서버·어드민) + 이미 저장된 캡션을 텔레그램으로 보낼 때 모두 새 문구.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const R = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
function t(n, c, d) { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n, d || ''); } }
/* 2026-12-14: 문구가 한 번 더 바뀌었다(modify credit 추가). 12-11 문구는 이제 옛 문구로 취급. */
const NEW = '**Subscribe to the PAP platform to enjoy affordable access to a range of premium services, including tearsheet downloads, modify credit, IG collaborator tag*, and more.';
const OLD1211 = '**Subscribe to the PAP platform to enjoy affordable access to a range of premium services, including tearsheet downloads, IG collaborator tag*, and more.';
const OLD = 'Subscribe to the PAP platform to enjoy affordable access to a range of premium services, including tearsheet downloads, collaborator selection, and more.';
const ig = require(path.join(ROOT, 'api/_lib/igCaption.js'));

t('12-11 문구도 옛 문구 목록에 있다', ig.LEGACY_SUBSCRIBE_LINES.indexOf(OLD1211) !== -1);
t('12-11 문구는 어드민에서 새로 만들지 않는다', R('frontend/pap-admin.js').indexOf("lines.push('" + OLD1211 + "')") === -1);
{ const st2 = "'X' — PAP\n\nFashion by @a\n\n" + OLD1211 + "\n\n#패션화보"; const fx2 = ig.refreshSubscribeLine(st2);
  t('저장된 캡션의 12-11 줄 → 새 줄', fx2.indexOf(NEW) !== -1 && fx2.indexOf(OLD1211) === -1, fx2);
  t('12-11 줄 교체 뒤 다시 돌려도 그대로', ig.refreshSubscribeLine(fx2) === fx2); }
t('서버 문구 = 도메니코 원문 (** 와 tag* 포함)', ig.SUBSCRIBE_LINE === NEW);
t('어드민 미러도 같은 문구', R('frontend/pap-admin.js').indexOf("lines.push('" + NEW + "')") !== -1);
t('옛 문구는 어디서도 새로 만들지 않는다', R('frontend/pap-admin.js').indexOf("lines.push('" + OLD + "')") === -1);
const stored = "'X' — PAP\n\nFashion by @a\n\n" + OLD + "\n\n#패션화보";
const fixed = ig.refreshSubscribeLine(stored);
t('저장된 캡션의 옛 줄 → 새 줄', fixed.indexOf(NEW) !== -1 && fixed.indexOf(OLD) === -1, fixed);
t('다른 줄은 그대로', fixed.replace(NEW, OLD) === stored);
t('새 문구 캡션은 두 번 바꿔도 그대로', ig.refreshSubscribeLine(fixed) === fixed);
t('텔레그램 전송이 보낼 때 바꾼다', /require\('\.\/igCaption'\)\.refreshSubscribeLine\(ed\.instagram_caption\)/.test(R('api/_lib/telegram.js')));
t('크레딧 동기화가 ** 붙은 구독 줄을 크레딧으로 보지 않는다', /\^\\\*\*\(starring\|/.test(R('api/_lib/captionCreditSync.js')));
console.log(`\nig-subscribe-line-1211: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
