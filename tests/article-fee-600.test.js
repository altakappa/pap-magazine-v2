/**
 * 아티클 기고 €600 회귀 테스트 (2026-12-23)
 *
 * 도메니코: "아티클 기고는 무조건 600유로의 비용을 받는걸로해줘. 유료서브미션과 마찬가지로
 * 600유로를 지불하고 내가 받아들이면 입금이되고 글이 게시되는 구조야. 그리고 글쓸때 'ㅡ' 이건 빼줘.
 * 브랜드 홍보도 상관없고 어떤글이든 상관없어 다만 웹사이트에만 올라가는 글이야.
 * 아티클 기고나 에디토리얼 제출시 텔레그램으로 알려줘. 아티클은 우리가 다루고 있는 언어라면 어떤 언어로든."
 * 선택: 결제는 에디토리얼과 같게 · 'ㅡ' 는 게시될 때 자동 제거 · 분량은 언어별 기본값.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const R = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const CODE = (f) => R(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
let pass = 0, fail = 0;
function t(n, c, d) { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n); if (d) console.log('     ', d); } }
const ALL9 = ['ko', 'en', 'de', 'it', 'fr', 'es', 'ja', 'zh', 'ru'];

console.log('\n=== 1. 언어·분량·금액 ===');
const A = require('../api/_lib/articleSubmission');
t('9개 언어를 받는다', ALL9.every((l) => A.normalizeBodyLang(l) === l) && A.normalizeBodyLang('pt') === null);
t('€600 = 60000 센트', A.ARTICLE_FEE_CENTS === 60000);
t('글자로 세는 언어: 한국어 1,600 · 일본어 2,000 · 중국어 1,400',
  A.CHAR_LANG_MIN.ko === 1600 && A.CHAR_LANG_MIN.ja === 2000 && A.CHAR_LANG_MIN.zh === 1400);
t('일본어 1,999자는 모자라고 2,000자는 된다', !A.measureBody('あ'.repeat(1999), 'ja').ok && A.measureBody('あ'.repeat(2000), 'ja').ok);
t('중국어는 글자, 단위 chars', A.measureBody('字'.repeat(1400), 'zh').ok && A.measureBody('字', 'zh').unit === 'chars');
t('독일어·러시아어는 800단어', !A.measureBody(Array(799).fill('Wort').join(' '), 'de').ok
  && A.measureBody(Array(800).fill('слово').join(' '), 'ru').ok && A.measureBody('a', 'ru').unit === 'words');
const O = require('../api/_lib/paypalOrders');
t('모든 아티클 결제 금액은 서버가 €600 로 정한다', O.resolveAmount({ fee_type: 'standard' }, 'article_fee').cents === 60000);

console.log('\n=== 2. 긴 줄표 자동 제거 (게시될 때) ===');
const sd = A.stripDashes;
t('ㅡ → 쉼표', sd('봄 컬렉션 ㅡ 그리고 여름') === '봄 컬렉션, 그리고 여름', sd('봄 컬렉션 ㅡ 그리고 여름'));
t('— → 쉼표', sd('The show — and the city') === 'The show, and the city', sd('The show — and the city'));
t('숫자 사이 – 는 하이픈', sd('2020–2024') === '2020-2024');
t('ㅡ ― – — 가 하나도 안 남는다', !/[ㅡ―–—]/.test(sd('a ㅡ b ― c – d — e\nㅡ 줄 머리\n줄 끝 —')));
t('보통 하이픈은 그대로', sd('co-founder') === 'co-founder');
const RV = CODE('api/article-submissions/[id]/review.js');
t('게시할 때 한국어·영어·원문 칸 모두에 적용', /A\.stripDashes\(koSrc\.title\)/.test(RV) && /A\.stripDashes\(koSrc\.subtitle\)/.test(RV)
  && /A\.stripDashes\(koSrc\.body\)/.test(RV) && /A\.stripDashes\(tr\.en\.title\)/.test(RV) && /A\.stripDashes\(tr\.en\.body\)/.test(RV)
  && /A\.stripDashes\(o\.title\)/.test(RV) && /A\.stripDashes\(o\.body\)/.test(RV));

console.log('\n=== 3. 결제 흐름 (에디토리얼과 같게) ===');
const IDX = CODE('api/article-submissions/index.js');
t('접수 = €600 결제 승인 대기', /fee_type: 'standard'/.test(IDX) && /payment_status: 'awaiting_authorization'/.test(IDX));
t('응답이 결제 승인을 요구한다', /needsAuthorization: true/.test(IDX));
const ORD = CODE('api/article-submissions/paypal-order.js');
t('주문: 수락 전 AUTHORIZE', /'AUTHORIZE'/.test(ORD));
const AUTH = CODE('api/article-submissions/paypal-authorize.js');
t('승인 확정 엔드포인트가 아티클 표를 쓴다', /from\('article_submissions'\)/.test(AUTH) && /authorizeOrder/.test(AUTH));
t('수락: 먼저 청구, 실패하면 게시 안 함', /settleSubmissionAuthorization\(supabaseAdmin, sub, 'approved'/.test(RV)
  && RV.indexOf("'approved', _tg") < RV.indexOf(".from('articles').insert(row)") && /capture_failed/.test(RV));
t('거절·보완: 묶인 돈을 푼다', /settleSubmissionAuthorization\(supabaseAdmin, sub, 'rejected'/.test(RV)
  && /settleSubmissionAuthorization\(supabaseAdmin, sub, 'revision'/.test(RV));
t('정산 함수가 아티클 표로 돌아간다', /table: 'article_submissions'/.test(RV));
const SET = CODE('api/_lib/settleAuthorization.js');
t('정산 함수가 표 이름을 받는다', /db\.from\(table\)/.test(SET) && !/db\.from\('submissions'\)/.test(SET));
const SW = CODE('api/cron/submission-authorization-sweep.js');
t('48시간 자동 풀림이 아티클도 훑는다 (새 크론 없음)', /\['submissions', 'article_submissions'\]/.test(SW) && /from\(row\._table\)/.test(SW));
const RS = CODE('api/article-submissions/[id]/resubmit.js');
t('보완 후 다시 내면 다시 묶는다', /payment_status: 'awaiting_authorization'/.test(RS) && /needsAuthorization/.test(RS) && /payment_status'/.test(R('api/article-submissions/[id]/resubmit.js')));

console.log('\n=== 4. 웹사이트 전용 ===');
t('기사는 web_only', /web_only: true/.test(RV));
const TP = CODE('api/cron/threads-post.js');
t('스레드 자동게시는 기고 글을 빼고 고른다', /\.is\('source_article_submission_id', null\)/.test(TP));

console.log('\n=== 5. 텔레그램 ===');
/* 2026-12-30 도메니코 "600유로가 묶이지 않으면 나한테 넘기지 말아줘": 접수 때는 알리지 않고, 돈이 묶인 뒤에 알린다. */
t('아티클 접수 때는 알리지 않는다 (아직 €600 이 안 묶임)', !/아티클 기고 접수 \(€600/.test(IDX));
const SUBX = CODE('api/submissions/index.js');
t('모든 에디토리얼 접수 알림 (await)', /await sendTextToTelegramSafe\('🖼️ 에디토리얼 접수'/.test(SUBX));
t('€600 이 묶이면 알린다 (운영자가 받는 첫 알림)', /📝 새 아티클 기고 · €/.test(R('api/article-submissions/paypal-authorize.js')) && /묶임\(청구 전\)/.test(R('api/article-submissions/paypal-authorize.js')));

console.log('\n=== 6. 화면 ===');
const F = R('frontend/submission-article.html');
t('폼: 9개 언어 선택지', ALL9.every((l) => F.indexOf('name="bodyLang" value="' + l + '"') !== -1));
t('폼: 저장 뒤 PayPal 묶기', /mode: 'authorize'/.test(F) && /\/api\/article-submissions\/paypal-authorize/.test(F) && /holdArticleFee\(subId\)/.test(F));
t('폼: 결제 모듈을 싣는다', /pap-submission-fee\.js/.test(F) && /pap-api\.js/.test(F));
t('폼: 홍보성 자진신고·€790 이 없다', !/name="promo"/.test(F) && !/790/.test(F));
const keys = ['glFreeTitle', 'glPaidBody', 'glRuleNote', 'glReq1', 'okPayLaterTitle', 'okPayLaterBody', 'okPayCta', 'promoDesc'];
function dictLine(src, l) { return (src.match(new RegExp('^' + l + ':\\{.*$', 'm')) || [''])[0]; }
function val(line, k) { const m = line.match(new RegExp('[{,]' + k + ":'((?:[^'\\\\]|\\\\.)*)'")); return m ? m[1] : null; }
t('폼: 새 문구 9개 언어', ALL9.every((l) => keys.every((k) => val(dictLine(F, l), k))));
t('폼: 새 문구에 긴 줄표가 없다', ALL9.every((l) => keys.every((k) => !/[ㅡ―–—]/.test(val(dictLine(F, l), k) || ''))));
t('폼: 9개 언어 문구에 600 이 적혀 있다', ALL9.every((l) => /600/.test(val(dictLine(F, l), 'glFreeTitle') || '')));
const ST = R('frontend/submission-article-status.html');
t('현황: 묶기 버튼 (authorize)', /needsAuthorization\(s\)/.test(ST) && /data-mode="authorize"/.test(ST) && /authorize: '\/api\/article-submissions\/paypal-authorize'/.test(ST));
t('현황: feeHeld 9개 언어', ALL9.every((l) => val(dictLine(ST, l), 'feeHeld')));
t('현황: 결제 문구에 790 이 없다', ALL9.every((l) => !/790/.test((val(dictLine(ST, l), 'payBtn') || '') + (val(dictLine(ST, l), 'payNote') || ''))));
const SEL = R('frontend/submission-select.html');
t('선택 화면: €600 · 9개 언어 · 3일', ALL9.every((l) => /600/.test(val(dictLine(SEL, l), 'f2') || '') && /9/.test(val(dictLine(SEL, l), 'g2') || '') && /^3\D/.test(val(dictLine(SEL, l), 'r2') || '')));
const ADM = R('frontend/pap-admin.js');
t('관리자: €600 묶임 전에는 수락 버튼이 막힌다', /_artIsStandard/.test(ADM) && /수락 → €600 청구 → 웹사이트 게시/.test(ADM));

console.log('\n=== 7. 어떤 언어든 수락하면 게시 (2026-12-23 "2번 고쳐줘") ===');
(async () => {
  const TRL = require('../api/_lib/articleSubmissionTranslate');
  const p = TRL.buildPrompt({ title: 'T', subtitle: '', body: 'B' }, 'ja', 'ko');
  t('번역 지시: 줄임·요약 금지, 문단 유지, 긴 줄표 금지', /Do not shorten/.test(p) && /Keep every paragraph/.test(p) && /Never use long dashes/.test(p));
  t('응답 칸 나누기', JSON.stringify(TRL.parseReply('<<<TITLE>>>\nA\n<<<SUBTITLE>>>\n\n<<<BODY>>>\nB\n\nC\n<<<END>>>')) === JSON.stringify({ title: 'A', subtitle: '', body: 'B\n\nC' }));
  t('모양이 틀린 응답은 버린다', TRL.parseReply('Here is the translation: ...') === null);
  t('지나치게 짧은 번역은 버린다', !TRL.plausibleLength('가'.repeat(2000), 'short') && TRL.plausibleLength('가'.repeat(2000), 'a'.repeat(900)));
  const calls = [];
  const fake = async (prompt) => {
    const to = /into (\w+)/.exec(prompt)[1]; calls.push(to);
    return { text: '<<<TITLE>>>\n' + to + ' title\n<<<SUBTITLE>>>\n\n<<<BODY>>>\n' + to + ' ' + 'x'.repeat(1500) + '\n<<<END>>>', stopReason: 'end_turn' };
  };
  const body = 'あ'.repeat(2000);
  const r1 = await TRL.translateForPublish({ title: '題', body, body_lang: 'ja' }, { callClaude: fake });
  t('일본어 원문 → 한국어·영어 둘 다 번역, 원문은 따로', calls.sort().join(',') === 'English,Korean' && r1.ko.title === 'Korean title' && r1.en.title === 'English title' && r1.original.lang === 'ja' && r1.original.body === body);
  calls.length = 0;
  const r2 = await TRL.translateForPublish({ title: '제목', body: '가'.repeat(1600), body_lang: 'ko' }, { callClaude: fake });
  t('한국어 원문 → 영어만 번역', calls.join(',') === 'English' && r2.ko.title === '제목' && r2.original === null);
  calls.length = 0;
  const r3 = await TRL.translateForPublish({ title: 'Title', body: 'word '.repeat(800), body_lang: 'en' }, { callClaude: fake });
  t('영어 원문 → 한국어만 번역', calls.join(',') === 'Korean' && r3.en.title === 'Title');
  let threw = false;
  try { await TRL.translateForPublish({ title: 'T', body, body_lang: 'zh' }, { callClaude: async () => ({ text: '<<<TITLE>>>\nx', stopReason: 'max_tokens' }) }); } catch (_) { threw = true; }
  t('잘린 번역이면 실패로 본다', threw);
  t('수락: 번역 → 청구 순서, 번역 실패면 502 (청구 없음)', RV.indexOf('translateForPublish(sub)') !== -1 && RV.indexOf('translateForPublish(sub)') < RV.indexOf("'approved', _tg") && /translation_failed/.test(RV));
  t('원문 언어 칸에 기고자 원문', /from\('seo_translations'\)\.upsert/.test(RV) && /lang: o\.lang/.test(RV));
  const VJ = JSON.parse(R('vercel.json'));
  // 키에 [id] 를 쓰면 글롭이 문자 클래스로 읽혀 빌드가 깨진다(telegram-editorial-dispatch 테스트). * 로 쓴다.
  const _rk = 'api/article-submissions/*/review.js';
  t('수락 함수 시간 300초 (번역 1~2분)', VJ.functions[_rk] && VJ.functions[_rk].maxDuration === 300);
  t('관리자: 수락 버튼이 진행 중 표시', /번역·청구·게시 중/.test(R('frontend/pap-admin.js')));

  console.log('\n=== 8. 아티클 심사 3일 (2026-12-23 "3일로 변경하자그럼") ===');
  const PA = require('../api/_lib/paypalAuthorizations');
  t('아티클 자동 풀림 70시간 (PayPal 보장 72시간보다 먼저)', PA.ARTICLE_REVIEW_SLA_HOURS === 70 && PA.ARTICLE_REVIEW_SLA_HOURS < 72);
  t('에디토리얼은 그대로 48시간', PA.REVIEW_SLA_HOURS === 48);
  const base = '2026-12-01T00:00:00.000Z';
  t('마감 계산: 아티클 70h · 기본 48h', PA.slaDeadlineFrom(base, 70) === '2026-12-03T22:00:00.000Z' && PA.slaDeadlineFrom(base) === '2026-12-03T00:00:00.000Z');
  t('72시간 이상은 받지 않는다 (기본으로 돌아감)', PA.slaDeadlineFrom(base, 80) === PA.slaDeadlineFrom(base));
  t('자동 풀림 크론이 표마다 다른 마감을 쓴다', /row\._table === 'article_submissions' \? ARTICLE_REVIEW_SLA_HOURS : REVIEW_SLA_HOURS/.test(SW));
  t('아티클 결제 승인 알림이 3일 마감을 쓴다', /slaDeadlineFrom\(nowIso, ARTICLE_REVIEW_SLA_HOURS\)/.test(R('api/article-submissions/paypal-authorize.js')));
  t('청구 실패면 묶음을 풀고 다시 묶을 수 있게 되돌린다', /payment_status: 'awaiting_authorization', paypal_authorization_id: null/.test(RV));
  t('폼 9개 언어에 48시간·7영업일이 남지 않았다', ALL9.every((l) => !/48|7 ?(business|영업|Werktag|giorni lav|jours ouvr|días háb|営業|工作日|рабоч)/.test(dictLine(F, l))));
  process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://x'; process.env.SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || 'x'; process.env.SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY || 'x';
  const { templates } = require('../api/_lib/email');
  t('접수 메일 9개 언어: €600·3일, 790·소셜 없음', ALL9.every((l) => { const h = templates.articleSubmissionReceived({ name: 'K' }, { title: 'T' }, l).html.replace(/<[^>]+>/g, ' ');
    return /600/.test(h) && /3/.test(h) && !/790/.test(h) && !/7 ?(business|영업|Werktag|giorni lav|jours ouvr|dias hab|días háb|営業|工作日|рабоч)/i.test(h); }));
  t('수락 메일: 게시됐으면 "청구됐고 지금 게시됨"', ALL9.every((l) => /600/.test(templates.articleSubmissionApproved({ name: 'K' }, { title: 'T', live: true }, l).html)));
  t('수락 메일에 소셜 채널 게시 약속이 없다', ALL9.every((l) => !/Threads · X/.test(templates.articleSubmissionApproved({ name: 'K' }, { title: 'T' }, l).html)));

  console.log('\npassed: ' + pass + '   failed: ' + fail);
  if (fail) { console.log('❌ article-fee-600 FAILED'); process.exit(1); }
  console.log('✅ article-fee-600 passed');
})().catch((e) => { console.log('❌ article-fee-600 FAILED (예외)', e && e.message); process.exit(1); });

