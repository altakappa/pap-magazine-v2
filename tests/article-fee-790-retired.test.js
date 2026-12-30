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
t('관리자 스크립트 캐시버스트를 올렸다', /pap-admin\.js\?v=(18[7-9]|19\d|[2-9]\d\d)/.test(html));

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

/* 2026-12-30 도메니코 "아티클 서브미션시 600유로가 묶이지 않으면 나한테 넘기지 말아줘" */
{
  const idx = R('api/article-submissions/index.js');
  t('접수 때는 운영자에게 텔레그램을 보내지 않는다 (아직 €600 이 안 묶임)', !idx.includes('아티클 기고 접수 (€600 결제 승인 대기)') && !/sendTextToTelegramSafe\('📝/.test(idx));
  t('저장 실패 경보는 그대로 간다', idx.includes('🚨 아티클 기고 저장 실패'));
  const auth = R('api/article-submissions/paypal-authorize.js');
  const upd = auth.indexOf("payment_status: 'authorized'"); const tg = auth.indexOf('📝 새 아티클 기고');
  t('돈이 묶인 뒤에 알린다 (묶임 알림이 첫 알림)', upd > -1 && tg > upd && /묶임\(청구 전\)/.test(auth));
  t('심사 목록은 결제 승인 전 접수를 숨긴다', /function _artNotHeld\(sub\)/.test(admin) && /articleSubs\.filter\(function \(s\) \{ return !_artNotHeld\(s\); \}\)/.test(admin)
    && admin.includes("=== 'awaiting_authorization'") && admin.includes('결제 승인 전이라 숨긴 접수'));
  /* 숨김 판정을 실제로 돌려 본다 */
  const src = admin.slice(admin.indexOf('function _artNotHeld(sub)'), admin.indexOf('}', admin.indexOf("=== -1;", admin.indexOf('function _artNotHeld(sub)'))) + 1);
  const std = admin.match(/function _artIsStandard\(sub\) \{[^\n]*\}/)[0];
  const notHeld = new Function(std + '\n' + src + '\nreturn _artNotHeld;')();
  t('€600 접수 · 승인 전 · 심사 대기 → 숨김', notHeld({ fee_type: 'standard', payment_status: 'awaiting_authorization', status: 'pending' }) === true);
  t('€600 접수 · 묶임 → 보임', notHeld({ fee_type: 'standard', payment_status: 'authorized', status: 'pending' }) === false);
  t('끝난 건(거절)은 기록이라 보임', notHeld({ fee_type: 'standard', payment_status: 'awaiting_authorization', status: 'rejected' }) === false);
  t('예전 무료 접수분은 보임', notHeld({ fee_type: 'free', payment_status: 'none', status: 'pending' }) === false);
}

const pkg = R('package.json');
t('npm test 에 이 테스트가 묶여 있다', pkg.includes('node tests/article-fee-790-retired.test.js'));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
