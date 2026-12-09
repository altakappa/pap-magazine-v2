/**
 * "PAP 매거진은 어떻게 읽나요?" 가 세 길 모두에서 답해지는가 (2026-12-09 도메니코)
 *   ① 검색엔진·AI 검색: 소개 페이지 FAQ 스키마(ko·en) + llms.txt
 *   ② 사이트 화면: 소개 페이지 FAQ 9개 언어
 *   ③ 사이트 AI 상담사: 사실 카드
 * 문구 규칙: PAP = Per l'Arte Postmoderna, 한국에서는 발음하기 쉽게 '팝'. POP·팝 음악 언급 금지, 대시 금지.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const R = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
function t(n, c, d) { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n, d || ''); } }
const LANGS = ['ko', 'en', 'it', 'fr', 'es', 'ja', 'zh', 'ru', 'de'];
const ACR = "Per l'Arte Postmoderna";
const clean = (s) => !/[—–]|--/.test(s) && !/\bpop\b|POP|팝 음악/i.test(s);

/* ② 화면 FAQ */
const w = {};
new Function('window', R('frontend/pap-faq-i18n.js').split('\n(function(){')[0])(w);
for (const l of LANGS) {
  const items = (w.PAP_FAQ[l] || {}).items || [];
  const it = items.find((x) => x.a.indexOf(ACR) !== -1);
  t(l + ': 읽는 법 문답이 있다', !!it);
  /* ko 는 한글 이름 그대로. 다른 언어판은 화면 자동번역기가 한글 조각을 건드리므로(ui-i18n-coverage) 로마자 Pap 으로 */
  /* ko 는 '팝'(한국인이 발음하기 쉽게). 다른 언어판은 이탈리아어 발음만 (도메니코 12/09), 한글·한국식 설명 없음 */
  t(l + (l === 'ko' ? ': 한글 이름 팝매거진' : ': 이탈리아어 발음만, 한국식 설명 없음'), it && (l === 'ko'
    ? /팝매거진/.test(it.a)
    : !/[가-힣]/.test(it.q + it.a) && /pap|パプ|пап/i.test(it.a) && !/Kore|Corea|Corée|韓国|韩国|Коре/.test(it.a)), it && it.a);
  t(l + ': POP·대시 없음', it && clean(it.q + it.a), it && it.a);
}
const ko = w.PAP_FAQ.ko.items.map((x) => x.q);
t('ko: "팝매거진은 무엇인가요?" 바로 다음', ko.indexOf('PAP 매거진은 어떻게 읽나요?') === ko.indexOf('팝매거진은 무엇인가요?') + 1);
t('ko: 도메니코 문장 그대로', w.PAP_FAQ.ko.items.some((x) => /그래서 한국에서는 한국인이 발음하기 쉽게 '팝'으로 부릅니다\.$/.test(x.a)));
t('ko: 이탈리아어 발음 파프', w.PAP_FAQ.ko.items.some((x) => /'파프'에 가깝습니다/.test(x.a)));

/* ① 스키마 ko */
const ab = R('frontend/about.html');
const mk = ab.match(/<script type="application\/ld\+json">(\{"@context": "https:\/\/schema\.org", "@type": "FAQPage"[\s\S]*?)<\/script>/);
let qs = [];
try { qs = JSON.parse(mk[1]).mainEntity; } catch (e) { qs = []; }
const qk = qs.find((q) => q.name === 'PAP 매거진은 어떻게 읽나요?');
t('about.html FAQ 스키마에 있다', !!qk);
t('스키마 답 = 화면 답 (ko)', qk && w.PAP_FAQ.ko.items.some((x) => x.a === qk.acceptedAnswer.text));
t('스키마 답에 태그 없음', qk && !/[<>]/.test(qk.acceptedAnswer.text));
t('캐시버스트 v=11 이상', Number((ab.match(/pap-faq-i18n\.js\?v=(\d+)/) || [])[1]) >= 11);

/* ① 스키마 en + 화면 */
const en = R('frontend/en-about.html');
let g = [];
try { g = JSON.parse((en.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/) || [])[1])['@graph']; } catch (e) { g = []; }
const fe = ((g.find((n) => n['@type'] === 'FAQPage') || {}).mainEntity || []).find((q) => q.name === 'How do you pronounce PAP Magazine?');
t('en-about 스키마에 있다 (이탈리아어 발음)', !!fe && fe.acceptedAnswer.text.indexOf(ACR) !== -1 && /Italian way/.test(fe.acceptedAnswer.text) && !/Korea/.test(fe.acceptedAnswer.text));
t('en-about 화면 답 = 스키마 답', !!fe && en.indexOf(fe.acceptedAnswer.text.replace(/&/g, '&amp;')) !== -1);
t('en-about 화면에도 있다', /<summary>How do you pronounce PAP Magazine\?<\/summary>/.test(en));

/* ① llms.txt */
const ll = R('frontend/llms.txt');
t('llms.txt 에 있다 (ko + en, en 은 이탈리아어 발음)', /PAP 매거진은 어떻게 읽나요\?/.test(ll) && ll.indexOf(ACR) !== -1 && /pronounced the Italian way/.test(ll) && !/In Korean it is read/.test(ll));

/* ④ 바깥 AI(ChatGPT·Claude 등)가 읽는 곳 — 2026-12-09 "AI 프로그램에서 물어봐도 같은 대답" */
t('llms.txt 맨 위 요약에 이름 뜻·이탈리아어 발음·한국어 팝', /^> Name: PAP stands for the Italian \*Per l'Arte Postmoderna\*.*pronounced the Italian way, "pap"\. 한국어로는 '팝매거진'이라고 읽습니다/m.test(ll));
t('모든 SSR 페이지 조직 스키마 별칭에 풀네임', /alternateName: \[[^\]]*"Per l'Arte Postmoderna"\]/.test(R('api/_lib/seoRenderer.js')));
for (const f of ['index.html', 'about.html', 'en-about.html']) {
  t(f + ' 조직 스키마 별칭에 풀네임', /"alternateName": \[[^\]]*"PAP MAGAZINE"[^\]]*"Per l'Arte Postmoderna"\]/.test(R('frontend/' + f)));
}

/* ③ 상담사 */
const K = require(path.join(ROOT, 'api/_lib/assistantKnowledge.js'));
const sheet = K.factSheet(K.FACTS);
t('상담사 사실 카드에 뜻', sheet.indexOf(ACR) !== -1 && /포스트모던 아트를 위하여/.test(sheet));
t('상담사 사실 카드에 읽는 법', /'팝매거진'이라고 읽는다/.test(sheet) && /발음하기 쉽게 '팝'/.test(sheet));
t('상담사: 다른 언어로 물으면 이탈리아어 발음만', /한국어가 아닌 언어로 물으면/.test(sheet) && /이탈리아어 발음/.test(K.FACTS.about.pronounceOther || ''));
t('상담사 문장도 POP·대시 없음', clean(K.FACTS.about.name + K.FACTS.about.pronounce + (K.FACTS.about.pronounceOther || '')));

console.log(`\npap-pronunciation-faq: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
