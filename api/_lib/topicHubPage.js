/**
 * PAP Magazine. 주제 묶음 페이지를 그리는 순수 함수들 (2026-12-08)
 *
 * DB 를 건드리지 않는다. 받은 줄을 HTML 과 XML 로 바꾸기만 한다. 그래서 테스트가 직접 그려 본다.
 * 화면 글자는 전부 여기 있다. 제목, 날짜, 편수는 받은 값 그대로 쓴다(지어내지 않는다).
 * 서버 HTML 의 안내 문구가 검색 설명줄로 뽑힌 전례(8/22)가 있어 안내 줄에는 data-nosnippet 을 단다.
 */
'use strict';

const { HUBS, VARIANT_MAP, TYPE_LABEL, TYPE_ORDER, MIN_ARTICLES, normTag } = require('./topicHubs');

const SITE = 'https://www.pap-magazine.com';
const IMG_OPT_HOSTS = ['pap-korea-bucket.s3.ap-northeast-2.amazonaws.com', 'igcazquhkwxtqsaqpznx.supabase.co'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const CARD_COUNT = 12;

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function xmlEsc(s) { return esc(s).replace(/'/g, '&apos;'); }
function ymd(d) { const m = String(d || '').match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[0] : ''; }
function dots(d) { const v = ymd(d); return v ? v.replace(/-/g, '.') : ''; }
function monthYear(d) { const v = ymd(d); return v ? MONTHS[Number(v.slice(5, 7)) - 1] + ' ' + v.slice(0, 4) : ''; }
function ldJson(o) { return JSON.stringify(o).replace(/</g, '\\u003c'); }
function hubPath(slug, lang) { return (lang === 'en' ? '/en/topic/' : '/topic/') + slug; }
function indexPath(lang) { return lang === 'en' ? '/en/topics' : '/topics'; }
function articlePath(slug, lang) { return (lang === 'en' ? '/en/article/' : '/article/') + encodeURIComponent(slug); }
function titleOf(r, lang) { return (lang === 'en' && r.title_en) ? r.title_en : (r.title || r.title_en || ''); }

function thumb(url, alt) {
  if (!url) return '<span class="ph"></span>';
  let srcset = '';
  try {
    if (IMG_OPT_HOSTS.indexOf(new URL(url).hostname) !== -1) {
      srcset = ' srcset="' + esc([320, 640].map((w) =>
        '/_vercel/image?url=' + encodeURIComponent(url) + '&w=' + w + '&q=75 ' + w + 'w').join(', ')) +
        '" sizes="(max-width:700px) 45vw, 240px"';
    }
  } catch (_) { /* 원본 그대로 */ }
  return '<span class="ph"><img src="' + esc(url) + '"' + srcset + ' alt="' + esc(alt) +
    '" loading="lazy" decoding="async" width="240" height="300"></span>';
}

const CSS = `
  *{box-sizing:border-box;margin:0;padding:0}
  body{font-family:'Montserrat',-apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo',sans-serif;background:#000;color:#fff;line-height:1.7;-webkit-font-smoothing:antialiased}
  a{color:inherit}
  .wrap{max-width:1100px;margin:0 auto;padding:74px 22px 100px}
  .crumb{font-size:12px;letter-spacing:.06em;color:rgba(255,255,255,.45);margin-bottom:30px}
  .crumb a{color:rgba(255,255,255,.6);text-decoration:none}.crumb a:hover{color:#fff}
  h1{font-size:40px;font-weight:800;letter-spacing:.01em;line-height:1.15;margin-bottom:10px}
  h1 small{display:block;font-size:14px;font-weight:500;color:rgba(255,255,255,.5);letter-spacing:.06em;margin-top:8px}
  .lede{font-size:15px;color:rgba(255,255,255,.75);max-width:680px;margin:14px 0 6px}
  .facts{font-size:13px;color:rgba(255,255,255,.55);letter-spacing:.02em}
  .note{font-size:12px;color:rgba(255,255,255,.4);margin-top:10px;max-width:680px}
  .lang{font-size:12px;margin-top:14px}.lang a{color:rgba(255,255,255,.7)}
  h2{font-size:13px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:rgba(255,255,255,.55);margin:44px 0 14px;padding-top:18px;border-top:1px solid rgba(255,255,255,.1)}
  .chips{display:flex;flex-wrap:wrap;gap:8px;list-style:none}
  .chips a{display:inline-block;padding:5px 12px;border:1px solid rgba(255,255,255,.22);font-size:12.5px;text-decoration:none;color:rgba(255,255,255,.85)}
  .chips a:hover{border-color:#fff;color:#fff}
  .chips a span{color:rgba(255,255,255,.4);margin-left:6px;font-size:11px}
  .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:18px}
  .card{text-decoration:none;display:flex;flex-direction:column;gap:9px}
  .card .ph{display:block;aspect-ratio:4/5;background:#141414;overflow:hidden;border:1px solid rgba(255,255,255,.06)}
  .card .ph img{width:100%;height:100%;object-fit:cover;display:block}
  .card .tt{font-size:13.5px;font-weight:600;line-height:1.45;color:rgba(255,255,255,.92)}
  .card time,.lines time{font-size:11px;color:rgba(255,255,255,.38);white-space:nowrap}
  .lines{list-style:none}
  .lines li{display:flex;justify-content:space-between;gap:16px;padding:9px 0;border-bottom:1px solid rgba(255,255,255,.07)}
  .lines a{text-decoration:none;font-size:14px;color:rgba(255,255,255,.88)}.lines a:hover{color:#fff;text-decoration:underline}
  footer{margin-top:74px;padding-top:22px;border-top:1px solid rgba(255,255,255,.1);font-size:12px;color:rgba(255,255,255,.4)}
  footer a{color:rgba(255,255,255,.6);text-decoration:none;margin-right:14px}footer a:hover{color:#fff}
  @media(max-width:640px){h1{font-size:30px}.wrap{padding:56px 16px 80px}.grid{grid-template-columns:repeat(2,1fr);gap:12px}.lines li{flex-direction:column;gap:2px}}
`;

function page({ lang, title, desc, canonical, alternates, robots, ogImage, schema, body }) {
  const alts = (alternates || []).map(([code, href]) =>
    '<link rel="alternate" hreflang="' + code + '" href="' + esc(href) + '">').join('\n');
  return `<!DOCTYPE html>
<html lang="${lang === 'en' ? 'en' : 'ko'}">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta name="robots" content="${robots}">
<link rel="canonical" href="${esc(canonical)}">
${alts}
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(canonical)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="PAP Magazine">
<meta property="og:locale" content="${lang === 'en' ? 'en_US' : 'ko_KR'}">
${ogImage ? '<meta property="og:image" content="' + esc(ogImage) + '">' : ''}
<meta name="twitter:card" content="${ogImage ? 'summary_large_image' : 'summary'}">
${schema ? '<script type="application/ld+json">\n' + ldJson(schema) + '\n</script>' : ''}
<style>${CSS}</style>
</head>
<body>
<div class="wrap">
${body}
  <footer>
    <a href="${lang === 'en' ? '/en' : '/'}">Home</a><a href="${indexPath(lang)}">${lang === 'en' ? 'Topics' : '주제별 모음'}</a><a href="/magazine">Magazine</a><a href="${lang === 'en' ? '/en/about' : '/about'}">About</a>
  </footer>
</div>
</body>
</html>`;
}

/* 함께 나온 주제: 받은 기사들의 태그를 허용 목록에 대 보고, 기사 수가 많은 순으로 12개. */
function relatedHubs(hub, rows, statsMap) {
  const count = new Map();
  (rows || []).forEach((r) => {
    const seen = new Set();
    (Array.isArray(r.tags) ? r.tags : []).forEach((t) => {
      const s = VARIANT_MAP[normTag(t)];
      if (!s || s === hub.slug || seen.has(s)) return;
      seen.add(s);
      count.set(s, (count.get(s) || 0) + 1);
    });
  });
  return Array.from(count.entries())
    .filter(([s, c]) => c >= 2 && statsMap && statsMap.get(s) && statsMap.get(s).n >= MIN_ARTICLES)
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .slice(0, 12)
    .map(([s, c]) => ({ hub: HUBS.find((h) => h.slug === s), together: c }));
}

function renderHub({ hub, rows, stat, lang, statsMap }) {
  const L = lang === 'en' ? 'en' : 'ko';
  const list = (rows || []).filter((r) => r && r.slug);
  const n = Math.max((stat && stat.n) || 0, list.length);
  const first = ymd((stat && stat.first) || (list.length ? list[list.length - 1].published_date : ''));
  const last = ymd((stat && stat.last) || (list.length ? list[0].published_date : ''));
  const name = L === 'en' ? hub.en : hub.ko;
  const other = L === 'en' ? '' : (hub.en !== hub.ko ? hub.en : '');
  const canonical = SITE + hubPath(hub.slug, L);
  const indexable = n >= MIN_ARTICLES;

  const title = L === 'en'
    ? name + ': ' + n + ' articles | PAP Magazine'
    : name + ' 기사 ' + n + '편 모음 | PAP Magazine';
  const desc = L === 'en'
    ? 'Every PAP Magazine article tagged ' + name + ', newest first. ' + n + ' articles' +
      (first && last ? ' published between ' + monthYear(first) + ' and ' + monthYear(last) : '') + '.'
    : 'PAP 매거진이 발행한 ' + name + ' 관련 기사 ' + n + '편을 최신순으로 모았습니다.' +
      (first && last ? ' 첫 기사 ' + dots(first) + ', 최근 기사 ' + dots(last) + '.' : '');

  const cards = list.slice(0, CARD_COUNT).map((r) => {
    const t = titleOf(r, L);
    return '<a class="card" href="' + esc(articlePath(r.slug, L)) + '">' + thumb(r.thumbnail_url, t) +
      '<span class="tt">' + esc(t) + '</span>' +
      (ymd(r.published_date) ? '<time datetime="' + ymd(r.published_date) + '">' + dots(r.published_date) + '</time>' : '') + '</a>';
  }).join('\n');

  const rest = list.slice(CARD_COUNT);
  const years = [];
  rest.forEach((r) => {
    const y = ymd(r.published_date).slice(0, 4) || (L === 'en' ? 'Undated' : '날짜 없음');
    let g = years.find((x) => x.y === y);
    if (!g) years.push((g = { y, items: [] }));
    g.items.push(r);
  });
  const lines = years.map((g) =>
    '<h2>' + esc(g.y) + '</h2>\n<ul class="lines">\n' + g.items.map((r) =>
      '<li><a href="' + esc(articlePath(r.slug, L)) + '">' + esc(titleOf(r, L)) + '</a>' +
      (ymd(r.published_date) ? '<time datetime="' + ymd(r.published_date) + '">' + dots(r.published_date) + '</time>' : '') + '</li>'
    ).join('\n') + '\n</ul>').join('\n');

  const rel = relatedHubs(hub, list, statsMap);
  const relHtml = rel.length
    ? '<h2>' + (L === 'en' ? 'Often covered together' : '함께 나온 주제') + '</h2>\n<ul class="chips">' +
      rel.map((x) => '<li><a href="' + hubPath(x.hub.slug, L) + '">' + esc(L === 'en' ? x.hub.en : x.hub.ko) +
        '<span>' + x.together + '</span></a></li>').join('') + '</ul>'
    : '';

  const typeLabel = TYPE_LABEL[hub.type][L];
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: L === 'en' ? name + ' on PAP Magazine' : name + ' 기사 모음',
    url: canonical,
    inLanguage: L,
    about: { '@type': hub.type === 'designer' ? 'Person' : (hub.type === 'brand' ? 'Brand' : 'Thing'), name: hub.en, alternateName: hub.ko !== hub.en ? hub.ko : undefined },
    isPartOf: { '@type': 'WebSite', name: 'PAP Magazine', url: SITE },
    breadcrumb: {
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: SITE + (L === 'en' ? '/en' : '') },
        { '@type': 'ListItem', position: 2, name: L === 'en' ? 'Topics' : '주제별 모음', item: SITE + indexPath(L) },
        { '@type': 'ListItem', position: 3, name, item: canonical }
      ]
    },
    mainEntity: {
      '@type': 'ItemList', numberOfItems: n,
      itemListElement: list.slice(0, 100).map((r, i) => ({
        '@type': 'ListItem', position: i + 1, name: titleOf(r, L), url: SITE + articlePath(r.slug, L)
      }))
    }
  };

  const facts = L === 'en'
    ? n + ' articles' + (first ? ' · first ' + dots(first) : '') + (last ? ' · latest ' + dots(last) : '')
    : '기사 ' + n + '편' + (first ? ' · 첫 기사 ' + dots(first) : '') + (last ? ' · 최근 기사 ' + dots(last) : '');
  const lede = L === 'en'
    ? 'Every PAP Magazine article tagged ' + esc(name) + ', newest first.'
    : 'PAP 매거진이 발행한 ' + esc(name) + ' 관련 기사를 최신순으로 모았습니다.';
  const note = (L === 'en'
    ? 'This list is built automatically from article tags and grows as new articles are published.'
    : '이 목록은 기사에 달린 태그를 기준으로 자동으로 모입니다. 새 기사가 나오면 함께 늘어납니다.') +
    (n > list.length ? (L === 'en' ? ' Showing the latest ' + list.length + ' of ' + n + '.' : ' 전체 ' + n + '편 가운데 최신 ' + list.length + '편을 보여 줍니다.') : '');

  const body = `  <div class="crumb"><a href="${L === 'en' ? '/en' : '/'}">PAP MAGAZINE</a> &nbsp;/&nbsp; <a href="${indexPath(L)}">${L === 'en' ? 'Topics' : '주제별 모음'}</a> &nbsp;/&nbsp; ${esc(typeLabel)}</div>
  <h1>${esc(name)}${other ? '<small>' + esc(other) + '</small>' : ''}</h1>
  <p class="lede">${lede}</p>
  <p class="facts">${esc(facts)}</p>
  <p class="note" data-nosnippet>${esc(note)}</p>
  <p class="lang" data-nosnippet><a href="${hubPath(hub.slug, L === 'en' ? 'ko' : 'en')}" hreflang="${L === 'en' ? 'ko' : 'en'}">${L === 'en' ? '한국어로 보기' : 'Read in English'}</a></p>
  ${list.length ? '<h2>' + (L === 'en' ? 'Latest' : '최근 기사') + '</h2>\n<div class="grid">\n' + cards + '\n</div>' : '<p class="lede">' + (L === 'en' ? 'No articles yet.' : '아직 기사가 없습니다.') + '</p>'}
  ${lines}
  ${relHtml}`;

  return page({
    lang: L, title, desc, canonical,
    alternates: [['ko', SITE + hubPath(hub.slug, 'ko')], ['en', SITE + hubPath(hub.slug, 'en')], ['x-default', SITE + hubPath(hub.slug, 'ko')]],
    robots: indexable ? 'index,follow' : 'noindex,follow',
    ogImage: (list[0] && list[0].thumbnail_url) || '',
    schema, body
  });
}

function liveHubs(statsMap) {
  return HUBS
    .map((h) => ({ hub: h, stat: statsMap && statsMap.get(h.slug) }))
    .filter((x) => x.stat && x.stat.n >= MIN_ARTICLES);
}

function renderIndex({ statsMap, lang }) {
  const L = lang === 'en' ? 'en' : 'ko';
  const live = liveHubs(statsMap);
  const canonical = SITE + indexPath(L);
  const title = L === 'en' ? 'Topics: people, brands and fashion weeks | PAP Magazine' : '주제별 기사 모음 | PAP Magazine';
  const desc = L === 'en'
    ? 'PAP Magazine articles grouped by person, brand, designer and fashion week. ' + live.length + ' topics, each with at least ' + MIN_ARTICLES + ' articles.'
    : '인물, 브랜드, 디자이너, 패션위크별로 PAP 매거진 기사를 모았습니다. 묶음 ' + live.length + '개, 묶음마다 기사 ' + MIN_ARTICLES + '편 이상.';
  const groups = TYPE_ORDER.map((type) => {
    const items = live.filter((x) => x.hub.type === type).sort((a, b) => b.stat.n - a.stat.n || (a.hub.slug < b.hub.slug ? -1 : 1));
    if (!items.length) return '';
    return '<h2>' + esc(TYPE_LABEL[type][L]) + '</h2>\n<ul class="chips">' + items.map((x) =>
      '<li><a href="' + hubPath(x.hub.slug, L) + '">' + esc(L === 'en' ? x.hub.en : x.hub.ko) + '<span>' + x.stat.n + '</span></a></li>').join('') + '</ul>';
  }).join('\n');
  const schema = {
    '@context': 'https://schema.org', '@type': 'CollectionPage',
    name: L === 'en' ? 'Topics on PAP Magazine' : 'PAP 매거진 주제별 기사 모음', url: canonical, inLanguage: L,
    isPartOf: { '@type': 'WebSite', name: 'PAP Magazine', url: SITE },
    mainEntity: {
      '@type': 'ItemList', numberOfItems: live.length,
      itemListElement: live.map((x, i) => ({ '@type': 'ListItem', position: i + 1, name: L === 'en' ? x.hub.en : x.hub.ko, url: SITE + hubPath(x.hub.slug, L) }))
    }
  };
  const body = `  <div class="crumb"><a href="${L === 'en' ? '/en' : '/'}">PAP MAGAZINE</a> &nbsp;/&nbsp; ${L === 'en' ? 'Topics' : '주제별 모음'}</div>
  <h1>${L === 'en' ? 'Topics' : '주제별 기사 모음'}</h1>
  <p class="lede">${esc(desc)}</p>
  <p class="note" data-nosnippet>${L === 'en' ? 'The number next to each name is how many articles it has.' : '이름 옆 숫자는 기사 편수입니다.'}</p>
  <p class="lang" data-nosnippet><a href="${indexPath(L === 'en' ? 'ko' : 'en')}" hreflang="${L === 'en' ? 'ko' : 'en'}">${L === 'en' ? '한국어로 보기' : 'Read in English'}</a></p>
  ${groups}`;
  return page({
    lang: L, title, desc, canonical,
    alternates: [['ko', SITE + indexPath('ko')], ['en', SITE + indexPath('en')], ['x-default', SITE + indexPath('ko')]],
    robots: live.length ? 'index,follow' : 'noindex,follow', ogImage: '', schema, body
  });
}

function renderSitemap(statsMap) {
  const live = liveHubs(statsMap);
  const newest = live.map((x) => ymd(x.stat.last)).filter(Boolean).sort().pop() || '';
  const url = (loc, lastmod) => '  <url>\n    <loc>' + xmlEsc(loc) + '</loc>\n' +
    (lastmod ? '    <lastmod>' + lastmod + '</lastmod>\n' : '') + '    <changefreq>weekly</changefreq>\n  </url>';
  const urls = [url(SITE + '/topics', newest), url(SITE + '/en/topics', newest)];
  live.forEach((x) => {
    urls.push(url(SITE + hubPath(x.hub.slug, 'ko'), ymd(x.stat.last)));
    urls.push(url(SITE + hubPath(x.hub.slug, 'en'), ymd(x.stat.last)));
  });
  return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls.join('\n') + '\n</urlset>\n';
}

function renderNotFound(lang) {
  const L = lang === 'en' ? 'en' : 'ko';
  return '<!DOCTYPE html><html lang="' + L + '"><head><meta charset="UTF-8"><meta name="robots" content="noindex">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1.0"><title>Topic not found | PAP Magazine</title></head>' +
    '<body style="background:#000;color:#fff;font-family:sans-serif;text-align:center;padding:80px 20px">' +
    '<p>' + (L === 'en' ? 'This topic page does not exist.' : '없는 주제 페이지입니다.') + '</p>' +
    '<p style="margin-top:16px"><a href="' + indexPath(L) + '" style="color:#fff">' + (L === 'en' ? 'All topics' : '주제별 모음 보기') + '</a></p></body></html>';
}

module.exports = { renderHub, renderIndex, renderSitemap, renderNotFound, relatedHubs, liveHubs, hubPath, indexPath };
