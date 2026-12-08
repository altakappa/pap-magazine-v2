/**
 * 주제 묶음 페이지 /topic/:slug (2026-12-08)
 *
 * 왜: 도메니코가 "AI용 페이지 대량생산"을 시켰고 그건 하지 않았다(얇은 페이지 찍어내기는 검색에서
 * 사이트 전체가 깎인다). 대신 이미 발행한 기사를 인물·브랜드·패션위크별로 모은 목록 페이지를 만들었다.
 *
 * 이 테스트가 지키는 것
 *   1. 허용 목록이 깨끗하다(겹침 없음). 자동으로 불어나지 않는다(상한).
 *   2. 페이지가 받은 값만 그린다. 5편 미만은 noindex. 긴 줄표, 인스타 직링크 없음.
 *   3. 새 주소 넷이 다른 redirect·rewrite 에 먹히지 않는다(12/08 /en/about 사고와 같은 검사).
 *   4. 기사 화면의 태그 칩이 묶음으로 이어진다. 표가 없으면 종전과 같다.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const R = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

let pass = 0, fail = 0;
function t(n, c, d) { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n); if (d) console.log('     ', d); } }

const hubs = require('../api/_lib/topicHubs.js');
const view = require('../api/_lib/topicHubPage.js');
const SITE = 'https://www.pap-magazine.com';

console.log('\n[1] 허용 목록');
const slugs = hubs.HUBS.map((h) => h.slug);
t('묶음 주소가 겹치지 않는다', new Set(slugs).size === slugs.length);
t('묶음 주소는 소문자·숫자·붙임표만', slugs.every((s) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(s)), slugs.filter((s) => !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(s)).join(','));
t('목록·사이트맵용 예약어(all)를 쓰는 묶음이 없다', !slugs.includes('all'));
const allVariants = [].concat.apply([], hubs.HUBS.map((h) => h.tags));
const dup = allVariants.filter((v, i) => allVariants.indexOf(v) !== i);
t('같은 태그가 두 묶음에 들어가지 않는다', dup.length === 0, dup.join(','));
t('태그 변형은 다듬은 꼴(소문자, 공백 한 칸)', allVariants.every((v) => v && v === hubs.normTag(v)), allVariants.filter((v) => v !== hubs.normTag(v)).join(','));
t('묶음마다 변형이 하나 이상, 이름 둘, 종류가 정해진 값', hubs.HUBS.every((h) => h.tags.length >= 1 && h.en && h.ko && hubs.TYPE_LABEL[h.type]));
t('VARIANT_MAP 이 목록과 같다', Object.keys(hubs.VARIANT_MAP).length === allVariants.length && allVariants.every((v) => slugs.includes(hubs.VARIANT_MAP[v])));
t('손으로 고른 크기다 (100개 이상 300개 이하. 넘기면 대량생산이 아닌지 먼저 따질 것)', hubs.HUBS.length >= 100 && hubs.HUBS.length <= 300, String(hubs.HUBS.length));
t('뜻이 흐린 꾸밈말 태그는 묶음이 아니다', ['fashion', 'culture', 'layering', 'memory', 'avant-garde', '2026', 'pap magazine', 'rei'].every((v) => !hubs.VARIANT_MAP[v]));
t('이름에 긴 줄표가 없다', hubs.HUBS.every((h) => !/[—–ㅡ]/.test(h.en + h.ko)));
t('5편 기준', hubs.MIN_ARTICLES === 5);
t('getHub 은 대소문자를 가리지 않고, 없는 것은 null', hubs.getHub('JENNIE') && hubs.getHub('jennie').slug === 'jennie' && hubs.getHub('nope') === null && hubs.getHub('') === null);

console.log('\n[2] 묶음 페이지 (실제로 그려 본다)');
const rows = [
  { slug: 'a-1', title: '제니 <b>"그래미"', title_en: 'Jennie at the Grammys', published_date: '2026-11-25', thumbnail_url: 'https://pap-korea-bucket.s3.ap-northeast-2.amazonaws.com/x.jpg', tags: ['Jennie', 'BLACKPINK', ' K-Pop '] },
  { slug: 'a-2', title: '둘째 기사', title_en: null, published_date: '2026-10-01', thumbnail_url: '', tags: ['jennie', 'blackpink', 'chanel'] }
];
for (let i = 3; i <= 20; i++) rows.push({ slug: 'a-' + i, title: '기사 ' + i, title_en: 'Article ' + i, published_date: (i % 2 ? '2025' : '2024') + '-05-' + String(i).padStart(2, '0'), thumbnail_url: '', tags: ['jennie', 'chanel'] });
rows.sort((a, b) => (a.published_date < b.published_date ? 1 : -1));
const stats = new Map(hubs.HUBS.map((h) => [h.slug, { n: 10, first: '2024-01-01', last: '2026-11-25' }]));
stats.set('jennie', { n: 85, first: '2024-04-02', last: '2026-11-25' });
stats.set('k-pop', { n: 3, first: '2026-01-01', last: '2026-02-01' });
const jennie = hubs.getHub('jennie');
const ko = view.renderHub({ hub: jennie, rows, stat: stats.get('jennie'), lang: 'ko', statsMap: stats });
const en = view.renderHub({ hub: jennie, rows, stat: stats.get('jennie'), lang: 'en', statsMap: stats });
t('한국어 제목과 편수', ko.includes('<title>제니 기사 85편 모음 | PAP Magazine</title>') && /<html lang="ko">/.test(ko));
t('영어 제목과 편수', en.includes('<title>Jennie: 85 articles | PAP Magazine</title>') && /<html lang="en">/.test(en));
t('canonical 이 자기 주소', ko.includes('<link rel="canonical" href="' + SITE + '/topic/jennie">') && en.includes('<link rel="canonical" href="' + SITE + '/en/topic/jennie">'));
const pair = (h) => h.includes('hreflang="ko" href="' + SITE + '/topic/jennie"') && h.includes('hreflang="en" href="' + SITE + '/en/topic/jennie"') && h.includes('hreflang="x-default" href="' + SITE + '/topic/jennie"');
t('hreflang 짝이 양쪽에 있다', pair(ko) && pair(en));
t('5편 이상이면 색인', ko.includes('<meta name="robots" content="index,follow">'));
t('첫 날짜와 마지막 날짜는 받은 값 그대로', ko.includes('첫 기사 2024.04.02') && ko.includes('최근 기사 2026.11.25') && en.includes('between April 2024 and November 2026'));
t('한국어판 링크는 /article, 영어판은 /en/article', ko.includes('href="/article/a-1"') && !ko.includes('href="/en/article/') && en.includes('href="/en/article/a-1"') && !/href="\/article\//.test(en));
t('받은 기사 20편이 모두 한 번씩 걸린다', rows.every((r) => ko.split('href="/article/' + r.slug + '"').length === 2));
t('영어 제목이 없으면 원제목을 쓴다(빈 제목 금지)', en.includes('둘째 기사'));
t('제목의 꺾쇠와 따옴표가 글자로 나온다', ko.includes('제니 &lt;b&gt;&quot;그래미&quot;') && !ko.includes('<b>"그래미"'));
t('전체보다 적게 보여 주면 그렇게 적는다', ko.includes('전체 85편 가운데 최신 20편') && en.includes('latest 20 of 85'));
t('안내 줄은 검색 설명줄로 뽑히지 않게 data-nosnippet', /<p class="note" data-nosnippet>/.test(ko) && /<p class="note" data-nosnippet>/.test(en));
t('앞 12편은 카드, 나머지 8편은 연도 제목 아래 글줄', (ko.match(/class="card"/g) || []).length === 12 && /<h2>2024<\/h2>\n<ul class="lines">/.test(ko) && (ko.match(/<li><a href="\/article\//g) || []).length === 8);
t('함께 나온 주제: 5편 이상인 묶음만 (샤넬, 블랙핑크는 있고 3편뿐인 K팝은 없다)', ko.includes('href="/topic/chanel"') && ko.includes('href="/topic/blackpink"') && !ko.includes('href="/topic/k-pop"') && en.includes('href="/en/topic/chanel"'));
t('자기 자신으로 가는 주제 칩은 없다', !/class="chips">[^]*href="\/topic\/jennie"/.test(ko));
const ld = JSON.parse((ko.match(/<script type="application\/ld\+json">\n([^]*?)\n<\/script>/) || [])[1] || '{}');
t('구조화 데이터: CollectionPage, 목록, 경로', ld['@type'] === 'CollectionPage' && ld.url === SITE + '/topic/jennie' && ld.mainEntity.numberOfItems === 85 && ld.mainEntity.itemListElement.length === 20 && ld.breadcrumb.itemListElement.length === 3);
t('구조화 데이터 안의 꺾쇠가 스크립트를 끊지 않는다', !/<script type="application\/ld\+json">[^]*?<b>/.test(ko.split('</script>')[0]));
t('긴 줄표가 없다', !/[—–ㅡ]/.test(ko) && !/[—–ㅡ]/.test(en));
t('인스타그램 직링크가 없다', !/instagram\.com/.test(ko + en));
t('영어판에 한글 안내 문구가 섞이지 않는다', !/모았습니다|주제별 모음|최근 기사/.test(en));
const thin = view.renderHub({ hub: jennie, rows: rows.slice(0, 3), stat: { n: 3, first: '2026-01-01', last: '2026-02-01' }, lang: 'ko', statsMap: stats });
t('5편 미만이면 noindex', thin.includes('<meta name="robots" content="noindex,follow">'));
const empty = view.renderHub({ hub: jennie, rows: [], stat: null, lang: 'en', statsMap: new Map() });
t('기사가 없어도 죽지 않고 noindex', empty.includes('noindex,follow') && empty.includes('No articles yet.'));

console.log('\n[3] 목록과 사이트맵');
const idxKo = view.renderIndex({ statsMap: stats, lang: 'ko' });
const idxEn = view.renderIndex({ statsMap: stats, lang: 'en' });
const liveN = hubs.HUBS.length - 1;   // K팝만 3편
t('목록 canonical 과 짝', idxKo.includes('<link rel="canonical" href="' + SITE + '/topics">') && idxEn.includes('<link rel="canonical" href="' + SITE + '/en/topics">') && idxKo.includes('hreflang="en" href="' + SITE + '/en/topics"'));
t('5편 이상인 묶음만 실린다', (idxKo.match(/href="\/topic\//g) || []).length === liveN && !idxKo.includes('href="/topic/k-pop"'), String((idxKo.match(/href="\/topic\//g) || []).length));
t('영어 목록은 영어 주소로', (idxEn.match(/href="\/en\/topic\//g) || []).length === liveN && !/href="\/topic\//.test(idxEn));
t('종류별 제목이 있다', ['인물·그룹', '브랜드', '디자이너', '패션위크·시즌·행사', '장소', '주제'].every((h) => idxKo.includes('<h2>' + h + '</h2>')));
t('목록에도 긴 줄표가 없다', !/[—–ㅡ]/.test(idxKo + idxEn));
const sm = view.renderSitemap(stats);
t('사이트맵: 목록 2 + 묶음마다 2', (sm.match(/<url>/g) || []).length === 2 + liveN * 2, String((sm.match(/<url>/g) || []).length));
t('사이트맵에 5편 미만 묶음이 없다 (noindex 페이지를 사이트맵에 싣지 않는다)', !sm.includes('/topic/k-pop<'));
t('사이트맵 lastmod 는 마지막 기사 날짜', sm.includes('<loc>' + SITE + '/topic/jennie</loc>\n    <lastmod>2026-11-25</lastmod>'));
t('빈 표면 빈 사이트맵 몸통', (view.renderSitemap(new Map()).match(/<loc>/g) || []).length === 2);
t('없는 주제 화면은 noindex', /noindex/.test(view.renderNotFound('ko')) && /noindex/.test(view.renderNotFound('en')));

console.log('\n[4] 주소 규칙 (다른 규칙이 가로채지 않는다)');
const vj = JSON.parse(R('vercel.json'));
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
const WANT = {
  '/topic/jennie': '/api/seo/topic/:slug',
  '/en/topic/jennie': '/api/seo/topic/:slug?lang=en',
  '/topics': '/api/seo/topic/all?view=index',
  '/en/topics': '/api/seo/topic/all?view=index&lang=en',
  '/sitemap-topics.xml': '/api/seo/topic/all?view=sitemap'
};
Object.keys(WANT).forEach((p) => {
  const rd = hits(vj.redirects, p);
  t(p + ' 을 가로채는 redirect 가 없다', rd.length === 0, JSON.stringify(rd.map((r) => r.source)));
  const rw = hits(vj.rewrites, p);
  t(p + ' 에 처음 닿는 rewrite 가 주제 묶음 함수다', rw.length >= 1 && rw[0].destination === WANT[p], JSON.stringify(rw.map((r) => r.source + ' => ' + r.destination)));
});
t('함수 파일이 그 자리에 있다', fs.existsSync(path.join(ROOT, 'api/seo/topic/[slug].js')));
t('끝에 / 가 붙거나 낱말만 친 주소는 목록으로 301', [['/topics/', '/topics'], ['/en/topics/', '/en/topics'], ['/topic', '/topics'], ['/en/topic', '/en/topics']].every(([p, d]) => (hits(vj.redirects, p)[0] || {}).destination === d));
const enSlug = vj.redirects.find((r) => /^\/en\/:slug\(/.test(r.source) && r.destination === '/en/editorial/:slug');
t('/en/:slug 규칙은 about 과 topics 만 비켜 간다', !!enSlug && enSlug.source === '/en/:slug((?!about/?$)(?!topics/?$)[^/]+)', enSlug && enSlug.source);
t('옛 영어 화보 주소는 그대로 화보로 간다 (/en/boys, /en/topics-of-summer, /en/topical, /en/about-last-night)',
  ['/en/boys', '/en/topics-of-summer', '/en/topical', '/en/about-last-night'].every((p) => (hits(vj.redirects, p)[0] || {}).destination === '/en/editorial/:slug'));
t('/en/about 은 여전히 가로채이지 않는다', hits(vj.redirects, '/en/about').length === 0);
t('한국어 화보 루트 주소는 그대로 (/boys 는 맨 끝 잡이로)', (hits(vj.rewrites, '/boys')[0] || {}).source === '/:slug([^./]+)');
t('매처 자체 점검: /brand/prada 는 브랜드 함수로', (hits(vj.rewrites, '/brand/prada')[0] || {}).destination === '/api/seo/brand/:id');

console.log('\n[5] 기사 화면의 태그 칩');
const { renderSeoHtml } = require('../api/_lib/seoRenderer.js');
const art = { id: '11111111-2222-4333-8444-555555555558', title: '제니 기사', title_en: 'Jennie story', slug: 'topic-test', status: 'published', published_date: '2026-10-06', content: '본문', content_en: 'Body', cover_image: 'x.jpg', tags: ['Jennie', ' K-Pop ', 'layering', 'Chanel<x>'] };
const links = { jennie: 'jennie', 'k-pop': 'k-pop', 'chanel<x>': 'bad slug"' };
const aKo = renderSeoHtml('article', art, { lang: 'ko', topicLinks: links });
const aEn = renderSeoHtml('article', art, { lang: 'en', topicLinks: links });
const aJa = renderSeoHtml('article', art, { lang: 'ja', topicLinks: links });
const aNo = renderSeoHtml('article', art, { lang: 'ko' });
const chips = (h) => (h.match(/<ul class="seo-tags">[^]*?<\/ul>/) || [''])[0];
t('허용 목록 태그는 묶음으로 이어진다 (대소문자·공백 무시)', chips(aKo).includes('<li><a href="/topic/jennie">#Jennie</a></li>') && /<a href="\/topic\/k-pop">#\s*K-Pop\s*<\/a>/.test(chips(aKo)), chips(aKo));
t('목록에 없는 태그는 글자 그대로', chips(aKo).includes('<li>#layering</li>'));
t('영어판과 다른 언어판은 영어 묶음으로', chips(aEn).includes('href="/en/topic/jennie"') && chips(aJa).includes('href="/en/topic/jennie"'));
t('이상한 값은 링크가 되지 않는다', !/bad slug/.test(chips(aKo)) && chips(aKo).includes('#Chanel&lt;x&gt;'));
t('표가 없으면 종전과 같다(링크 없음)', !/<a /.test(chips(aNo)) && chips(aNo).includes('<li>#Jennie</li>'));
const artH = R('api/seo/article/[slug].js');
t('기사 핸들러가 표를 넘긴다 (0.7초 넘게 기다리지 않는다)', /linkMap\(supabaseAdmin, 700\)/.test(artH) && /availableLangs, topicLinks \}/.test(artH));

console.log('\n[6] 표를 만드는 부품 (가짜 DB 로 실제로 돌린다)');
(async () => {
  let calls = 0;
  const fake = { rpc: async (fn, args) => { calls++; return { data: [{ slug: 'jennie', n: 85, first_date: '2024-04-02', last_date: '2026-11-25' }, { slug: 'k-pop', n: 3, first_date: '2026-01-01', last_date: '2026-02-01' }], error: null, _fn: fn, _args: args }; } };
  const m1 = await hubs.linkMap(fake, 500);
  const m2 = await hubs.linkMap(fake, 500);
  t('5편 이상인 묶음의 태그만 표에 든다', m1 && m1.jennie === 'jennie' && !m1['k-pop'] && !m1.kpop && !m1.chanel, JSON.stringify(m1));
  t('두 번째는 DB 를 다시 부르지 않는다 (6시간 보관)', calls === 1 && m2 && m2.jennie === 'jennie', String(calls));

  console.log('\n[7] 연결');
  const lib = R('api/_lib/topicHubs.js');
  const h = R('api/seo/topic/[slug].js');
  t('DB 함수 두 개만 부른다', /rpc\('topic_hub_stats'/.test(lib) && /rpc\('topic_hub_articles'/.test(h) && !/\.from\(/.test(h) && !/\.from\(/.test(lib));
  t('실패하면 캐시 없이 503', /no-store/.test(h) && /status\(503\)/.test(h));
  t('목록에 없는 주소는 404', /status\(404\)/.test(h));
  t('묶음 줄을 인스턴스에 보관한다', /ROWS_TTL_MS = 10 \* 60 \* 1000/.test(h) && /pending/.test(h));
  const mig = R('supabase_migrations/195_topic_hubs.sql');
  t('마이그레이션 파일이 저장소에 있고 권한을 회수한다', /create or replace function public\.topic_hub_stats/.test(mig) && /create or replace function public\.topic_hub_articles/.test(mig) && /revoke all on function public\.topic_hub_stats\(jsonb\) from public, anon, authenticated/.test(mig) && /to service_role/.test(mig));
  t('발행 글만 읽는다', (mig.match(/a\.status = 'published'/g) || []).length === 2);
  t('사이트맵 인덱스에 등록', R('api/sitemap-index.js').includes("row('/sitemap-topics.xml', artMod)"));
  t('robots.txt 에 사이트맵 줄', R('frontend/robots.txt').includes('Sitemap: https://www.pap-magazine.com/sitemap-topics.xml'));
  const smjs = R('api/sitemap.js');
  t('정적 사이트맵에 목록 두 주소', smjs.includes("path: '/topics'") && smjs.includes("path: '/en/topics'"));
  t('llms.txt 에 안내', R('frontend/llms.txt').includes('https://www.pap-magazine.com/en/topics'));
  t('npm test 에 등록', JSON.parse(R('package.json')).scripts.test.includes('node tests/topic-hubs.test.js'));

  console.log('\n[8] AI 로봇 방문 기록 (함수를 가짜 부품으로 실제로 돌린다)');
  {
    const Module = require('module');
    const stub = (rel, exports) => { const p = path.join(ROOT, 'api', '_lib', rel); require.cache[p] = new Module(p); require.cache[p].exports = exports; require.cache[p].loaded = true; };
    const logged = [];
    let rpcFail = false;
    stub('supabase.js', { supabaseAdmin: { rpc: async (fn) => (rpcFail ? { data: null, error: { message: 'down' } } : { data: fn === 'topic_hub_articles' ? rows : [], error: null }) } });
    stub('cors.js', { handleCors: () => false });
    stub('ssrUaLog.js', { logSsrUa: () => {} });
    stub('aiCrawlLog.js', { logAiCrawl: async (req) => { logged.push(req.url); } });
    const topicHandler = require('../api/seo/topic/[slug].js');
    const run = (url, query, method) => new Promise((resolve) => {
      const hd = {};
      const res = { setHeader: (k, v) => { hd[k] = v; }, status(c) { this.code = c; return this; }, send(b) { resolve({ code: this.code, hd, body: String(b) }); }, end() { resolve({ code: this.code, hd, body: '' }); } };
      topicHandler({ method: method || 'GET', url, headers: { 'user-agent': 'GPTBot/1.2' }, query }, res);
    });
    let r8 = await run('/topic/jennie', { slug: 'jennie' });
    t('묶음 페이지를 열면 한 번 적는다', r8.code === 200 && logged.length === 1 && logged[0] === '/topic/jennie', [r8.code, logged]);
    r8 = await run('/en/topics', { slug: 'all', view: 'index', lang: 'en' });
    t('목록 페이지도 적는다', r8.code === 200 && logged.length === 2 && logged[1] === '/en/topics', [r8.code, logged]);
    r8 = await run('/topic/no-such', { slug: 'no-such' });
    t('없는 주소(404)는 적지 않는다', r8.code === 404 && logged.length === 2);
    r8 = await run('/sitemap-topics.xml', { slug: 'all', view: 'sitemap' });
    t('사이트맵은 적지 않는다', r8.code === 200 && /<urlset/.test(r8.body) && logged.length === 2);
    r8 = await run('/topic/jennie', { slug: 'jennie' }, 'POST');
    t('GET 이 아닌 요청은 적지 않는다', r8.code === 405 && logged.length === 2);
    rpcFail = true;
    r8 = await run('/topic/prada', { slug: 'prada' });
    t('DB 가 실패하면 503 이고 적지 않는다', r8.code === 503 && r8.hd['Cache-Control'] === 'no-store' && logged.length === 2, [r8.code, logged.length]);
  }

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
