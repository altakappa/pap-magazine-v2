/**
 * 따라잡기 창 (2026-12-14 도메니코 "25개 밖으로 밀려난 게시물도 올려줘야해")
 *
 * 메타 토큰이 4일 죽은 동안 40개 넘게 올라갔다. 평소 경로는 최근 25개만 봐서 26번째부터 영영
 * 빠진다. ops_alert_state 의 ig_recent_catchup(_계정) 에 until 이 미래인 행이 있으면 최근
 * sinceDays 일치를 전부 본다. until 이 지나면 평소(25개)로 저절로 돌아간다. 삭제 불필요.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'api/cron/sync-instagram.js'), 'utf8');
let pass = 0, fail = 0;
function t(n, c) { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n); } }

t('계정별 키를 쓴다', /account \? \('ig_recent_catchup_' \+ account\) : 'ig_recent_catchup'/.test(src));
t('until 이 미래일 때만 켠다', /cp\.until && Date\.parse\(cp\.until\) > Date\.now\(\)/.test(src));
t('기간은 1~14일로 묶는다', /Math\.max\(1, Math\.min\(14, Number\(cp\.sinceDays\) \|\| 5\)\)/.test(src));
t('개수는 25~200으로 묶는다', /Math\.max\(25, Math\.min\(200, Number\(cp\.maxCount\) \|\| 150\)\)/.test(src));
t('백필 경로에서는 따라잡기를 보지 않는다', /let catchup = null;\s*if \(!backfillDays\)\{/.test(src));
t('따라잡기면 listMediaPaged(sinceDays) 를 쓴다', /: catchup\s*\? await listMediaPaged\(\{ sinceDays: catchup\.sinceDays, maxCount: catchup\.maxCount/.test(src));
t('평소엔 그대로 최근 25개', /: await listRecentMedia\(\{ limit: 25, \.\.\.\(cred \|\| \{\}\) \}\);/.test(src));
t('조회 실패해도 평소 경로로 (try/catch)', /\} catch \(_\) \{ catchup = null; \}/.test(src));
t('회차 노트에 따라잡기 창이 찍힌다', /따라잡기 창\(최근 /.test(src));
t('따라잡기 판단이 media 조회보다 먼저', src.indexOf("'ig_recent_catchup'") < src.indexOf('await listRecentMedia({ limit: 25'));
console.log(`\nig-recent-catchup: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
