/**
 * 화보 매거진 가이드 /editorial-magazine 와 /ad-media 보강 (2026-12-08)
 *
 * 왜: AI 에게 "화보가 좋은 한국 패션 매거진"을 물으면 PAP 는 10번 중 1번 나오고 다른 매체는 56번 나온다.
 * PAP 의 본업인데 그 질문에 답하는 페이지가 없었다. /web-magazine 은 같은 방식으로 챗GPT 답에 9번 인용됐다.
 * 광고 매체 질문은 24번 중 5번. AI 가 /ad-media 를 "고르는 기준"으로만 인용하고 추천에서는 PAP 를 뺐다.
 *
 * 이 테스트가 지키는 것
 *   1. 주소가 살아 있고 다른 규칙에 먹히지 않는다.
 *   2. 초안인 동안은 검색에 안 잡힌다(noindex, 사이트맵·llms.txt 에 없음). 도메니코 확인 뒤 한꺼번에 바꾼다.
 *   3. 경쟁지를 공정하게 싣는다(순위가 아니라 분류, 연도·발행사 같은 확인 안 한 사실은 적지 않는다).
 *   4. PAP 에 대해 적은 숫자가 다른 페이지와 같다.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const R = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
function t(n, c, d) { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n); if (d !== undefined) console.log('     ', typeof d === 'string' ? d : JSON.stringify(d)); } }

const pg = R('frontend/editorial-magazine.html');
const vj = JSON.parse(R('vercel.json'));
const U = 'https://www.pap-magazine.com/editorial-magazine';
const visible = (h) => h.slice(h.indexOf('<body')).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' ');

console.log('\n[1] 주소');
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
t('어떤 redirect 도 /editorial-magazine 을 가로채지 않는다', hits(vj.redirects, '/editorial-magazine').length === 0, hits(vj.redirects, '/editorial-magazine').map((r) => r.source));
t('처음 닿는 rewrite 가 이 페이지다', (hits(vj.rewrites, '/editorial-magazine')[0] || {}).destination === '/editorial-magazine.html');
t('.html 주소는 301 로 모은다', vj.redirects.some((r) => r.source === '/editorial-magazine.html' && r.destination === '/editorial-magazine' && r.statusCode === 301));
t('화보 주소(/editorial/boys, /boys)는 종전대로', (hits(vj.rewrites, '/boys')[0] || {}).source === '/:slug([^./]+)' && (hits(vj.rewrites, '/editorial-magazine-x')[0] || {}).source === '/:slug([^./]+)');

console.log('\n[2] 머리말과 초안 상태');
t('canonical 이 자기 주소', pg.includes('<link rel="canonical" href="' + U + '">'));
const title = (pg.match(/<title>([^<]+)<\/title>/) || [])[1] || '';
const desc = (pg.match(/<meta name="description" content="([^"]+)"/) || [])[1] || '';
t('제목에 질문의 낱말이 있다', /화보가 좋은 한국 패션 매거진/.test(title) && title.length <= 70, String(title.length));
t('설명줄 80~160자', desc.length >= 80 && desc.length <= 160, String(desc.length));
const robots = (pg.match(/<meta name="robots" content="([^"]+)"/) || [])[1] || '';
const isDraft = /noindex/.test(robots);
const inSitemap = R('api/sitemap.js').includes("'/editorial-magazine'");
const inLlms = R('frontend/llms.txt').includes('/editorial-magazine');
t('초안과 공개가 한꺼번에 바뀐다 (noindex 면 사이트맵·llms.txt 에 없고, index 면 둘 다 있다)',
  (isDraft && !inSitemap && !inLlms) || (!isDraft && inSitemap && inLlms), { robots, inSitemap, inLlms });
t('html lang 이 ko', /<html lang="ko">/.test(pg));
const linked = R('frontend/web-magazine.html').includes('<a href="/editorial-magazine">');
t('공개 상태면 /web-magazine 에서 이어지고, 초안이면 링크가 없다', isDraft ? !linked : linked, { isDraft, linked });
t('2026-12-08 도메니코 확인 뒤 공개 상태다', !isDraft && /index,follow/.test(robots), robots);

console.log('\n[3] 내용');
const txt = visible(pg);
t('첫 문단이 질문에 바로 답한다 (매체 이름이 첫 문단에 있다)', /<p class="lede">[^<]*보그 코리아[^<]*W 코리아[^<]*PAP 매거진[^<]*<\/p>/.test(pg));
const PRINT = ['보그 코리아', 'W 코리아', '하퍼스 바자 코리아', '데이즈드 코리아', '엘르 코리아', '마리끌레르 코리아', '얼루어 코리아', 'GQ 코리아'];
t('종이 잡지 8곳을 표에 싣는다', PRINT.every((n) => pg.includes('<td><b>' + n + '</b></td>')), PRINT.filter((n) => !pg.includes('<td><b>' + n + '</b></td>')));
t('순위가 아니라 분류라고 적는다', /순위가 아니라 분류/.test(txt));
const tableRows = pg.match(/<tr><td><b>[^<]+<\/b><\/td><td>[^<]*<\/td><\/tr>/g) || [];
const rivalRows = tableRows.filter((r) => !/PAP 매거진/.test(r));
t('다른 매체 줄에는 연도나 숫자 주장을 적지 않는다 (확인 안 한 사실 금지)', rivalRows.length >= 10 && rivalRows.every((r) => !/\d{4}년|\d+만|\d+편|팔로워/.test(r)), rivalRows.filter((r) => /\d{4}년|\d+만|\d+편|팔로워/.test(r)));
t('다른 매체를 깎아내리는 말이 없다', !/못하|부족|떨어지|약하|뒤처/.test(rivalRows.join(' ')));
t('PAP 사실: 매월 20편 이상, 9개 언어, 2018년 1월 밀라노 창간', /매월 20편 이상/.test(txt) && /9개 언어/.test(txt) && /2018년 1월/.test(txt) && /밀라노/.test(txt));
t('투고 조건이 /submissions 와 같다 (룩 3개, 브랜드 3곳, 영업일 7일)', /룩 3개 이상/.test(txt) && /브랜드 3곳 이상/.test(txt) && /영업일 7일/.test(txt)
  && /3\+ looks/.test(R('frontend/submissions.html')) && /7 business days/.test(R('frontend/submissions.html')));
t('긴 줄표가 없다', !/[—–ㅡ]/.test(txt));
t('인스타그램 직링크가 없다', !/href="https?:\/\/(www\.)?instagram\.com/.test(pg));
const hrefs = (pg.slice(pg.indexOf('<body')).match(/href="(\/[^"#?]*)"/g) || []).map((h) => h.slice(6, -1));
const known = new Set(['/', '/archive', '/partners', '/about', '/submissions', '/korean-digital-magazines', '/web-magazine']);
t('안쪽 링크는 살아 있는 주소만', hrefs.length >= 6 && hrefs.every((h) => known.has(h)), hrefs.filter((h) => !known.has(h)));

console.log('\n[4] 구조화 데이터');
let graph = [];
try { graph = JSON.parse((pg.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/) || [])[1])['@graph']; } catch (e) { graph = []; }
const faq = graph.find((n) => n['@type'] === 'FAQPage');
const shown = (pg.match(/<summary>([^<]+)<\/summary>/g) || []).map((s) => s.replace(/<\/?summary>/g, ''));
t('Article, FAQPage, BreadcrumbList 가 있다', ['Article', 'FAQPage', 'BreadcrumbList', 'Organization'].every((k) => graph.some((n) => n['@type'] === k)));
t('FAQ 질문이 화면과 같다 (5개)', !!faq && faq.mainEntity.length === 5 && faq.mainEntity.every((q, i) => q.name === shown[i]), shown);
t('FAQ 답이 화면 글과 같다', !!faq && faq.mainEntity.every((q) => pg.includes('<div class="faq-a">' + q.acceptedAnswer.text + '</div>')));

console.log('\n[5] /ad-media 보강');
const ad = R('frontend/ad-media.html');
const adTxt = visible(ad);
t('광고를 받는 매거진을 유형별로 싣는다', /<h3>광고를 받는 국내 패션·뷰티 매거진<\/h3>/.test(ad) && ['보그 코리아', '엘르 코리아', 'W 코리아', '아이즈매거진', '패스트페이퍼', 'PAP 매거진'].every((n) => adTxt.includes(n)));
t('순위가 아니라 유형별 정리라고 적는다', /순위가 아니라 유형별 정리/.test(adTxt));
t('첫 FAQ 답에 매체 이름이 있고, 화면과 구조화 데이터가 같다', (ad.match(/보그 코리아, 엘르 코리아, W 코리아 같은 종이 잡지의 디지털판/g) || []).length === 2);
t('기존 기준·수치·체크리스트는 그대로', /2\. 팔로워 수 대신 봐야 할 지표 다섯 가지/.test(ad) && /686만/.test(adTxt) && /150만 원부터/.test(adTxt) && /5\. 집행 전 체크리스트/.test(ad));
let adOk = true; (ad.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g) || []).forEach((b) => { try { JSON.parse(b.replace(/^<script[^>]*>|<\/script>$/g, '')); } catch (e) { adOk = false; } });
t('/ad-media 구조화 데이터가 깨지지 않았다', adOk);
t('/ad-media 에 긴 줄표를 새로 넣지 않았다', !/[—–ㅡ]/.test(ad.slice(ad.indexOf('<h3>광고를 받는 국내'), ad.indexOf('<h2>2. 팔로워'))));

console.log('\n[6] 등록');
t('npm test 에 등록', JSON.parse(R('package.json')).scripts.test.includes('node tests/editorial-magazine-page.test.js'));

console.log(`\npassed: ${pass}   failed: ${fail}`);
process.exit(fail ? 1 : 0);
