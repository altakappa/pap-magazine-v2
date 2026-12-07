/**
 * 인용 도구 (2026-12-08)
 *
 * 도메니코: "누군가에게 외부 언급을 요청하는 것보다 누군가가 직접 우리를 언급하게끔 유인하는 장치".
 * 실측(Ahrefs, 최근 석 달 새 참조 도메인): PAP 를 스스로 언급하는 곳은 팬 위키(fandom), 위키백과 거울
 * 사이트(wikiwand, explained.today), 해외 매체(kompas, tirto, msn, yam), 커뮤니티(pantip, ameblo, note)다.
 * 전부 기사를 출처로 붙이는 사람들인데, 읽는 사람 쪽에는 출처를 적기 쉽게 해 주는 장치가 없었다.
 * 크리에이터 쪽(배지 /badge.svg, 승인 메일 링크 킷)은 8/27 에 이미 있다. 그건 다시 만들지 않는다.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const R = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

let pass = 0, fail = 0;
function t(n, c, d) { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n); if (d) console.log('     ', d); } }

const cite = require('../frontend/pap-cite.js');
const src = R('frontend/pap-cite.js');

console.log('\n[1] 인용문 만들기');
const U = 'https://www.pap-magazine.com/article/lisa-louis-vuitton-paris-fashion-week-finale';
const a = cite.build({ title: '  리사, 루이 비통 쇼 | 파리\n마지막 날 ', url: U + '?utm_source=x#top', date: '2026-10-06T00:00:00.000Z', lang: 'ko', kind: 'article' }, '2026-12-08');
t('한 줄 출처: 제목, 매체, 날짜, 주소', a.plain === '"리사, 루이 비통 쇼 | 파리 마지막 날". PAP Magazine. 2026-10-06. ' + U, a.plain);
t('주소에서 꼬리표와 # 를 뗀다', !/utm_|#/.test(a.plain + a.wiki + a.html));
t('위키백과용: cite web 모양', a.wiki.startsWith('{{cite web |url=' + U + ' |title=') && a.wiki.endsWith(' |language=ko}}'), a.wiki);
t('위키백과용: 제목의 | 는 {{!}} 로 (틀이 깨지지 않게)', a.wiki.includes('|title=리사, 루이 비통 쇼 {{!}} 파리 마지막 날 |website=PAP Magazine'));
t('위키백과용: 발행일과 확인일', a.wiki.includes('|date=2026-10-06 |access-date=2026-12-08'));
t('HTML 링크', a.html === '<a href="' + U + '">리사, 루이 비통 쇼 | 파리 마지막 날 | PAP Magazine</a>', a.html);
t('기사에는 배지가 없다', a.badge === undefined);
const e = cite.build({ title: 'About <last> "night"', url: 'https://www.pap-magazine.com/en/editorial/about-last-night', date: '', lang: 'en', kind: 'editorial' }, '2026-12-08');
t('화보에는 배지 코드가 있고 승인 메일 링크 킷과 같은 모양', e.badge === '<a href="https://www.pap-magazine.com/en/editorial/about-last-night"><img src="https://www.pap-magazine.com/badge.svg" alt="Featured in PAP Magazine" width="240" height="64"></a>', e.badge);
t('링크 킷의 배지 코드와 어긋나지 않는다', R('api/_lib/email.js').includes('/badge.svg" alt="Featured in PAP Magazine" width="240" height="64"'));
t('HTML 에 들어가는 제목은 이스케이프', e.html.includes('About &lt;last&gt; &quot;night&quot; | PAP Magazine') && !/<last>/.test(e.html));
t('날짜가 없으면 날짜 칸을 비우지 않고 뺀다', !/\|date=/.test(e.wiki) && e.plain === '"About <last> "night"". PAP Magazine. https://www.pap-magazine.com/en/editorial/about-last-night');
t('모르는 언어는 en 으로', cite.build({ title: 'x', url: U, lang: 'xx' }, '').wiki.endsWith('|language=en}}'));

console.log('\n[2] 길게 복사하면 출처 한 줄');
t('80자 미만은 건드리지 않는다', cite.tail('가'.repeat(79), 'ko', U) === '' && cite.tail('  짧은   이름  ', 'ko', U) === '');
t('80자 이상이면 붙는다 (한국어)', cite.tail('가'.repeat(80), 'ko', U) === '\n\n출처: PAP Magazine, ' + U);
t('영어 페이지는 Source', cite.tail('a'.repeat(120), 'en', U + '?x=1') === '\n\nSource: PAP Magazine, ' + U);
t('공백만 길면 안 붙는다', cite.tail(' '.repeat(300) + 'abc', 'ko', U) === '');
t('주소가 없으면 안 붙는다', cite.tail('가'.repeat(200), 'ko', '') === '');
t('입력칸, 댓글, 인용 상자 안, 관리자는 제외', /closest\('#papCiteMount, input, textarea, \[contenteditable="true"\], \.pap-engage'\)/.test(src) && /_papIsPrivileged\(\)\) return/.test(src));
t('본문 영역 안에서만', /closest\('main\.seo-content'\)/.test(src));

console.log('\n[3] 9개 언어');
const LANGS = ['ko', 'en', 'ja', 'zh', 'de', 'fr', 'it', 'es', 'ru'];
const KEYS = ['title', 'hint', 'plain', 'wiki', 'html', 'badge', 'copy', 'copied', 'src'];
t('9개 언어가 다 있다', LANGS.every((l) => cite.T[l]));
t('언어마다 글자 9개가 다 있다', LANGS.every((l) => KEYS.every((k) => typeof cite.T[l][k] === 'string' && cite.T[l][k].length > 0)));
t('한국어가 아닌 언어에 한글이 섞이지 않았다', LANGS.filter((l) => l !== 'ko').every((l) => !/[가-힣]/.test(KEYS.map((k) => cite.T[l][k]).join(''))));
t('화면 글자에 긴 줄표가 없다', LANGS.every((l) => !/[—–ㅡ]/.test(KEYS.map((k) => cite.T[l][k]).join(''))));

console.log('\n[4] 페이지에 붙었나 (실제로 그려 본다)');
const { renderSeoHtml } = require('../api/_lib/seoRenderer.js');
const art = { id: '11111111-2222-4333-8444-555555555555', title: '리사 "파리" <쇼>', title_en: 'Lisa in Paris', slug: 'cite-test', status: 'published', published_date: '2026-10-06', content: '본문', content_en: 'Body', cover_image: 'x.jpg' };
const ko = renderSeoHtml('article', art, { lang: 'ko' });
const en = renderSeoHtml('article', art, { lang: 'en' });
const mKo = (ko.match(/<div id="papCiteMount"[^>]*>/) || [''])[0];
const mEn = (en.match(/<div id="papCiteMount"[^>]*>/) || [''])[0];
t('기사에 자리와 스크립트가 있다', !!mKo && ko.includes('<script src="/pap-cite.js?v=1" defer></script>'));
t('자리에 종류, 언어, 날짜가 실린다', /data-kind="article"/.test(mKo) && /data-lang="ko"/.test(mKo) && /data-date="2026-10-06"/.test(mKo), mKo);
t('주소는 그 언어판의 대표 주소', /data-url="https:\/\/www\.pap-magazine\.com\/article\/cite-test"/.test(mKo) && /data-url="https:\/\/www\.pap-magazine\.com\/en\/article\/cite-test"/.test(mEn), mKo + ' / ' + mEn);
t('제목은 그 언어 제목이고 속성이 깨지지 않는다', /data-title="리사 &quot;파리&quot; &lt;쇼&gt;"/.test(mKo) && /data-title="Lisa in Paris"/.test(mEn), mKo);
t('검색 설명줄로 뽑히지 않게 data-nosnippet, 서버 HTML 에는 안내 문구 없음', /data-nosnippet/.test(mKo) && !ko.includes('이 글 인용하기') && !en.includes('Cite this page'));
const ed = renderSeoHtml('editorial', { id: '11111111-2222-4333-8444-555555555556', title: 'BOYS', slug: 'boys', status: 'published', published_date: '2026-08-01', description: '설명', cover_image: 'x.jpg' }, { lang: 'ko' });
t('화보에도 붙는다', /<div id="papCiteMount"[^>]*data-kind="editorial"/.test(ed) && ed.includes('/pap-cite.js?v=1'));
const film = renderSeoHtml('film', { id: '11111111-2222-4333-8444-555555555557', title: 'F', slug: 'f', status: 'published', published_date: '2026-08-01', description: '설명', cover_image: 'x.jpg' }, { lang: 'ko' });
t('필름에는 붙지 않는다', !film.includes('papCiteMount') && !film.includes('pap-cite.js'));
t('FAQ 뒤, 참여 블록 앞', ko.indexOf('papCiteMount') > 0 && (ko.indexOf('papEngageMount') < 0 || ko.indexOf('papCiteMount') < ko.indexOf('id="papEngageMount"')));

console.log('\n[5] 세는 곳');
const step = R('api/funnel/step.js');
const steps = (step.match(/const STEPS = new Set\(\[[^\]]*\]\)/) || [''])[0];
t('cite_copy, copy_with_source 가 화이트리스트에 있다', /'cite_copy'/.test(steps) && /'copy_with_source'/.test(steps));
t('결제 단계는 여전히 없다', !/checkout|payment_/.test(steps));
t('스크립트가 보내는 이름과 같다', /count\('cite_copy'\)/.test(src) && /count\('copy_with_source'\)/.test(src) && /'\/api\/funnel\/step'/.test(src));
t('주소에 추적 꼬리표를 붙이지 않는다', !/utm_source=|[?&]src=/.test(src.replace(/\/\*[\s\S]*?\*\//g, '')));
t('계측 실패가 화면을 막지 않는다', /catch\(function \(\) \{\}\)/.test(src));

console.log('\n[6] 규칙');
t('인스타 직링크 없음', !/instagram\.com/.test(src));
t('npm test 에 등록', R('package.json').includes('node tests/cite-tool.test.js'));

console.log('\n결과: ' + pass + ' 통과 / ' + fail + ' 실패');
process.exit(fail ? 1 : 0);
