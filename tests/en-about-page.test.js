/**
 * 영어 소개 페이지 /en/about (2026-12-08)
 *
 * 왜: ChatGPT 가 "Korean fashion magazine" 추천 답을 쓸 때 경쟁 매체의 영어 소개 페이지를
 * 인용한다(halcyonmagazine.com/about 10회, fassionmag.com/About 9회, mutzine.me/about 5회).
 * PAP 는 /en 20회, /web-magazine 14회, /submissions 7회인데 /about 은 0회였다.
 * /about 은 서버가 한국어 본문을 주고, 영어는 맨 아래 한 문단뿐이다(JS 를 안 돌리는 봇 기준).
 * /en/about 은 /about 으로 301 이라 영어 소개 주소가 아예 없었다.
 *
 * 8/28 에 정해 둔 기준(frontend/about.html 주석): /about CTR 이 6% 아래면 언어판 착수.
 * 실측 2.0%(8/28~12/5, 클릭 118 / 노출 5,882).
 *
 * 이 테스트가 지키는 것: 주소가 살아 있고, 짝(hreflang)이 양쪽에 있고, 숫자가 한국어판과 같다.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const R = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

let pass = 0, fail = 0;
function t(n, c, d) { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n); if (d) console.log('     ', d); } }

const en = R('frontend/en-about.html');
const ko = R('frontend/about.html');
const vj = JSON.parse(R('vercel.json'));
const U = 'https://www.pap-magazine.com/en/about';

console.log('\n[1] 주소');
t('페이지가 있다', en.length > 8000);
t('/en/about 이 영어 페이지로 간다 (rewrite)',
  vj.rewrites.some((r) => r.source === '/en/about' && r.destination === '/en-about.html'));
t('/en/about 을 /about 으로 보내던 301 은 없다',
  !vj.redirects.some((r) => r.source === '/en/about'));
t('끝에 / 가 붙은 주소는 /en/about 으로 301',
  vj.redirects.some((r) => r.source === '/en/about/' && r.destination === '/en/about' && r.permanent === true));
t('.html 주소는 /en/about 으로 301',
  vj.redirects.some((r) => r.source === '/en-about.html' && r.destination === '/en/about' && r.statusCode === 301));
const iAbout = vj.rewrites.findIndex((r) => r.source === '/en/about');
const iCatch = vj.rewrites.findIndex((r) => r.source === '/:slug([^./]+)');
t('맨 끝 잡이 규칙보다 앞에 있다', iAbout >= 0 && iCatch > iAbout);
/* 2026-12-08 사고: 첫 배포에서 /en/about 이 화보 "About last night" 로 갔다.
   redirect 는 rewrite 보다 먼저 돌고, `/en/:slug → /en/editorial/:slug` 가 /en/about 을 먹었다
   (전에는 앞줄의 `/en/about → /about` 301 이 먼저 잡아서 안 보였다). 위 검사들은 "규칙이 있다"만 봤고
   "다른 규칙이 가로채지 않는다"는 안 봤다. 그래서 주소를 실제 규칙 전부에 대 본다. */
function toRe(src) {
  let out = '', i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === ':') {
      let j = i + 1; while (j < src.length && /[A-Za-z0-9_]/.test(src[j])) j++;
      if (src[j] === '(') {
        let depth = 0, k = j;
        for (; k < src.length; k++) { if (src[k] === '(') depth++; else if (src[k] === ')') { depth--; if (depth === 0) break; } }
        out += '(' + src.slice(j + 1, k) + ')'; i = k + 1;
      } else if (src[j] === '*') { out = out.replace(/\/$/, ''); out += '(?:/(.*))?'; i = j + 1; }
      else { out += '([^/]+)'; i = j; }
    } else if (ch === '(') {
      let depth = 0, k = i;
      for (; k < src.length; k++) { if (src[k] === '(') depth++; else if (src[k] === ')') { depth--; if (depth === 0) break; } }
      out += src.slice(i, k + 1); i = k + 1;
    } else { out += /[.+^${}|\\]/.test(ch) ? '\\' + ch : ch; i++; }
  }
  return new RegExp('^' + out + '$');
}
const hits = (list, p) => list.filter((r) => !r.has && !r.missing).filter((r) => { try { return toRe(r.source).test(p); } catch (e) { return false; } });
const rdAbout = hits(vj.redirects, '/en/about');
t('어떤 redirect 도 /en/about 을 가로채지 않는다', rdAbout.length === 0, JSON.stringify(rdAbout.map((r) => r.source)));
const rwAbout = hits(vj.rewrites, '/en/about');
t('/en/about 에 처음 닿는 rewrite 가 영어 소개 페이지다', rwAbout.length >= 1 && rwAbout[0].destination === '/en-about.html', JSON.stringify(rwAbout.map((r) => r.source)));
const enSlug = vj.redirects.find((r) => /^\/en\/:slug\(/.test(r.source) && r.destination === '/en/editorial/:slug');
/* 2026-12-08 주제 묶음 목록(/en/topics)이 생겨 비켜 가는 주소가 둘이 됐다. 그 밖의 한 마디 주소는 전부 화보로 간다. */
t('/en/:slug 규칙이 about 과 topics 만 비켜 간다', !!enSlug && enSlug.source === '/en/:slug((?!about/?$)(?!topics/?$)[^/]+)', enSlug && enSlug.source);
t('옛 영어 화보 주소는 그대로 화보로 간다 (/en/about-last-night, /en/boys)',
  ['/en/about-last-night', '/en/boys', '/en/aboutness'].every((p) => (hits(vj.redirects, p)[0] || {}).destination === '/en/editorial/:slug'));
t('끝에 / 가 붙은 /en/about/ 은 화보가 아니라 /en/about 으로 간다', (hits(vj.redirects, '/en/about/')[0] || {}).destination === '/en/about');
t('매처 자체 점검: /en/contact 는 종전대로 /contact 계열로 간다', /contact/.test((hits(vj.redirects, '/en/contact')[0] || {}).destination || ''));
t('나머지 7개 언어는 종전대로 /about 으로 301',
  vj.redirects.some((r) => r.source === '/:lang(ja|fr|it|es|de|ru|zh)/about' && r.destination === '/about'));

console.log('\n[2] 머리말');
t('html lang 이 en', /<html lang="en">/.test(en));
t('canonical 이 자기 주소', en.includes('<link rel="canonical" href="' + U + '">'));
t('영어판 hreflang 짝 (ko, en, x-default)',
  en.includes('hreflang="ko" href="https://www.pap-magazine.com/about"')
  && en.includes('hreflang="en" href="' + U + '"')
  && en.includes('hreflang="x-default" href="https://www.pap-magazine.com/about"'));
t('한국어판에도 같은 짝이 있다 (한쪽만 걸면 구글이 짝을 못 짓는다)',
  ko.includes('hreflang="ko" href="https://www.pap-magazine.com/about"')
  && ko.includes('hreflang="en" href="' + U + '"')
  && ko.includes('hreflang="x-default" href="https://www.pap-magazine.com/about"'));
t('한국어판 canonical 은 그대로', ko.includes('<link rel="canonical" href="https://www.pap-magazine.com/about">'));
t('og:locale en_US, og:url 자기 주소', en.includes('og:locale" content="en_US"') && en.includes('og:url" content="' + U + '"'));
const title = (en.match(/<title>([^<]+)<\/title>/) || [])[1] || '';
const desc = (en.match(/<meta name="description" content="([^"]+)"/) || [])[1] || '';
t('제목 80자 이하', title.length > 20 && title.length <= 80, String(title.length));
t('설명줄이 있다', desc.length > 80 && desc.length <= 240, String(desc.length));
t('noindex 가 아니다', !/noindex/i.test(en));

console.log('\n[3] 구조화 데이터');
let graph = [];
try { graph = JSON.parse((en.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/) || [])[1])['@graph']; } catch (e) { graph = []; }
const byType = (ty) => graph.find((g) => g['@type'] === ty);
t('JSON-LD 가 읽힌다 (Organization, AboutPage, FAQPage)', !!byType('Organization') && !!byType('AboutPage') && !!byType('FAQPage'));
t('Organization @id 가 사이트 공통 값', (byType('Organization') || {})['@id'] === 'https://www.pap-magazine.com/#organization');
t('AboutPage 가 영어이고 자기 주소', (byType('AboutPage') || {}).inLanguage === 'en' && (byType('AboutPage') || {}).url === U);
const faqLd = ((byType('FAQPage') || {}).mainEntity || []);
const faqHtml = (en.match(/<summary>/g) || []).length;
t('FAQ 스키마 개수와 화면 개수가 같다', faqLd.length >= 5 && faqLd.length === faqHtml, faqLd.length + ' / ' + faqHtml);
t('FAQ 답에 태그가 섞이지 않았다', faqLd.every((q) => !/[<>]/.test(q.acceptedAnswer.text)));

console.log('\n[4] 내용이 한국어판과 어긋나지 않는다');
const body = en.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<style[\s\S]*?<\/style>/g, '');
const mKo = ko.match(/누적 에디토리얼 ([\d,]+)편, 기사 ([\d,]+)편/) || [];
const vol = (ko.match(/현재 VOL (\d+)/) || [])[1];
t('한국어판에서 숫자를 읽었다', !!mKo[1] && !!mKo[2] && !!vol, JSON.stringify([mKo[1], mKo[2], vol]));
t('누적 에디토리얼·기사 수가 같다', body.includes(mKo[1] + ' editorials') && body.includes(mKo[2] + ' articles'));
t('현재 볼륨이 같다', body.includes('VOL ' + vol) && faqLd.some((q) => q.acceptedAnswer.text.includes('VOL ' + vol)));
t('창간·거점·발행사', /January 2018/.test(body) && /Milan/.test(body) && /Seoul/.test(body) && /ALTAKAPPA Co\., Ltd\./.test(body));
t('9개 언어를 다 적었다', ['Korean', 'English', 'Italian', 'French', 'Spanish', 'Japanese', 'German', 'Chinese', 'Russian'].every((l) => body.includes(l)));
t('구독 가격을 숫자로 적지 않는다 (가격이 바뀌면 낡는다)', !/€\s?\d/.test(en));
t('정정 안내 닻이 있다', /id="corrections"/.test(en));
t('한국어판으로 가는 링크', /href="\/about"/.test(body));

console.log('\n[5] 규칙');
t('인스타 직링크가 없다 (성장 헌법 3항)', !/href="https:\/\/www\.instagram\.com/.test(en));
t('긴 줄표가 없다', !/[—–ㅡ]/.test(body));
t('본문은 영어다 (한글은 한국어판 링크 글자뿐)', (body.match(/[가-힣]/g) || []).length <= 20, String((body.match(/[가-힣]/g) || []).length));

console.log('\n[6] 들어오는 길');
t('사이트맵에 있다', /path: '\/en\/about'/.test(R('api/sitemap.js')));
t('llms.txt 에 있다', R('frontend/llms.txt').includes(U));
t('영어 홈 바닥에서 간다', R('api/seo/locale-home.js').includes("cfg.htmlLang === 'en' ? '/en/about' : '/about'"));
t('영어 안내 페이지에서 간다', R('frontend/en-korean-digital-magazines.html').includes('href="/en/about"'));
t('npm test 에 등록', R('package.json').includes('node tests/en-about-page.test.js'));

console.log('\n결과: ' + pass + ' 통과 / ' + fail + ' 실패');
process.exit(fail ? 1 : 0);
