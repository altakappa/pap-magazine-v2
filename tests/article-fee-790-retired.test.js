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

/* 공개 안내 페이지 /submissions (도메니코 "응 그냥 애초에 아티클 제출비가 600유로인거야") */
const sub = R('frontend/submissions.html');
t('/submissions 가 아티클을 무료라고 말하지 않는다', !/free to submit and free to publish/i.test(sub) && !sub.includes('홍보성 글만 €790') && !/You are never asked to pay up front/.test(sub));
t('/submissions 가 아티클 €600 과 묶기·청구·풀림을 말한다', /flat <strong>€600<\/strong> publication fee/.test(sub) && /only <strong>held<\/strong>, not charged/.test(sub) && sub.includes('게재료는 모두 €600입니다'));
{
  const ld = JSON.parse(sub.match(/<script type="application\/ld\+json">(.*?)<\/script>/s)[1]);
  const faq = ld['@graph'].find((x) => x['@type'] === 'FAQPage').mainEntity;
  const art = faq.filter((q) => /article|guest post/i.test(q.name)).map((q) => q.acceptedAnswer.text).join(' ');
  t('검색엔진용 FAQ 도 아티클 €600 이다 (€790·무료 없음)', /€600/.test(art) && !/790/.test(art) && !/free to publish/i.test(art));
  /* 화보(에디토리얼) 값은 그대로다: 요청은 아티클 이야기였다 */
  t('화보 서브미션 €380·€790 안내는 건드리지 않았다', /€380/.test(sub) && /branded content \(€790\)/.test(sub));
}
for (const lang of ['en', 'de', 'es', 'fr', 'it', 'ja', 'ru', 'zh']) {
  const d = JSON.parse(R('frontend/i18n/ui/submissions.' + lang + '.json'));
  const k = Object.keys(d).find((x) => x.includes('게재료는 모두 €600입니다'));
  t('번역 사전 ' + lang + ': 새 한국어 문단이 열쇠로 있고 본문과 글자가 같다', !!k && sub.includes(k) && /600/.test(d[k]) && !/790/.test(d[k]) && !Object.keys(d).some((x) => x.includes('홍보성 글만')));
}

const pkg = R('package.json');
t('npm test 에 이 테스트가 묶여 있다', pkg.includes('node tests/article-fee-790-retired.test.js'));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
