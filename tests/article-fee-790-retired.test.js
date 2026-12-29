'use strict';
/**
 * 아티클 기고에는 홍보성 €790 판정이 없다 (2026-12-29 도메니코 "우리 비용을 전부 유료 600유로로 바꿨어").
 *
 * 12/23 부터 아티클 기고는 전부 €600 고정이다. 그런데 관리자 심사 화면의 예전 접수분에는
 * "홍보성 €790 으로 + 안내 메일" 버튼이 남아 있었고, 서버도 그 판정을 받아 €790 안내 메일을 보냈다.
 * 상담봇은 아티클이 "무료" 라고 답하고 있었다.
 *
 * Run with `node tests/article-fee-790-retired.test.js` (wired into `npm test`).
 */
const fs = require('fs');
const path = require('path');
const R = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let pass = 0, fail = 0;
function t(n, ok, x) { if (ok) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x ? '  — ' + x : '')); } }

console.log('\n=== 아티클 기고: 홍보성 €790 판정 없음 ===');
const admin = R('frontend/pap-admin.js');
t('심사 화면에 "홍보성 €790 으로" 버튼이 없다', !admin.includes('홍보성 €790 으로 + 안내 메일') && !/data-artfee="branded"/.test(admin));
t('심사 화면이 €790 안내 메일을 보낸다고 말하지 않는다', !admin.includes('€790 안내 메일을 보냅니다') && !admin.includes('€790 안내 메일이 나가고'));
t('화면에서 branded 판정을 보내지 않는다', /if \(feeType === 'branded'\) \{ alert\(/.test(admin));

const review = R('api/article-submissions/[id]/review.js');
const gate = review.indexOf("code: 'branded_fee_retired'");
const mail = review.indexOf("feeCents: BRANDED_FEE_CENTS");
t('서버가 branded 판정을 받지 않는다 (410)', gate > -1 && /if \(feeType === 'branded'\) \{\s*return res\.status\(410\)/.test(review));
t('거절이 안내 메일 코드보다 먼저다', gate > -1 && mail > -1 && gate < mail);
t('€600 고정은 그대로다', /ARTICLE_FEE_CENTS/.test(review));

const { FACTS } = require('../api/_lib/assistantKnowledge');
const art = (FACTS && FACTS.article) || {};
t('상담봇: 아티클은 €600 이라고 답한다', /€600/.test(String(art.fee)) && !/무료로 제출/.test(String(art.fee)));
t('상담봇: 아티클에 €790 을 말하지 않는다', !/790/.test(String(art.fee) + String(art.promo)));
t('상담봇: 묶었다가 수락 때 청구, 거절이면 풀림', /묶/.test(String(art.promo)) && /수락/.test(String(art.promo)) && /풀린다/.test(String(art.promo)));

const html = R('frontend/admin.html');
t('관리자 스크립트 캐시버스트를 올렸다', /pap-admin\.js\?v=(18[6-9]|19\d|[2-9]\d\d)/.test(html));

const pkg = R('package.json');
t('npm test 에 이 테스트가 묶여 있다', pkg.includes('node tests/article-fee-790-retired.test.js'));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
