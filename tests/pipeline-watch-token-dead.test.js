/**
 * 감시견이 감시 대상과 같이 죽지 않는다 (2026-12-14 도메니코 "api 연결이 끊긴게 있지 않아? 메타였나?")
 *
 * 사건: 12/10 15:16 KST 메타 토큰 무효화(code 190). pipeline-watch 첫 줄 listRecentMedia 가 예외를
 * 던져 크론 전체가 죽었다 → 토큰 사망 알림(checkIgToken)과 연속 실패 알림(checkFailingCrons)이
 * 4일 동안 한 번도 돌지 않았다. 이제 IG 목록 실패는 잡아서 IG 진단만 건너뛴다.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'api/cron/pipeline-watch.js'), 'utf8');
let pass = 0, fail = 0;
function t(n, c) { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n); } }
const handler = src.slice(src.indexOf("module.exports = withCronGuard('pipeline-watch'"), src.indexOf('const DEPLOY_ALERT_KEY'));

t('IG 목록 조회가 try 안에 있다', /try \{\s*media = await listRecentMedia\(\{ limit: 25 \}\);\s*\} catch \(e\) \{\s*igListError =/.test(handler));
t('맨 앞에 맨몸 listRecentMedia 가 없다', !/\n  const media = await listRecentMedia/.test(handler));
t('실패하면 IG 진단을 건너뛴 결과(skipped)', /igListError\s*\? \{ healthy: true, skipped: true, igListError/.test(handler));
t('건너뛴 회차엔 미수집·정상화 알림을 보내지 않는다', /if \(d\.skipped\) \{[\s\S]*?\} else if \(!d\.healthy\)/.test(handler));
const iList = handler.indexOf('listRecentMedia');
const iTok = handler.indexOf('await checkIgToken(');
const iFail = handler.indexOf('await checkFailingCrons(');
t('토큰 검사는 여전히 핸들러 안에서 돈다', iTok > iList);
t('연속 실패 검사도 돈다', iFail > iList);
t('토큰 사망 알림 문구가 살아 있다', /⛔ 인스타그램 토큰이 죽었습니다/.test(src));
console.log(`\npipeline-watch-token-dead: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
