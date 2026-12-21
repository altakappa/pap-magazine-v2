/**
 * PAP Magazine — Server-Side Rendered Article Page (SEO)
 * Route: /article/:slug   (rewritten in vercel.json)
 *
 * Same shape as /editorial/:slug but for the `articles` table:
 *   - schema.org NewsArticle (Google rich-result eligible for news/articles)
 *   - falls back across slug → custom_url → title → UUID id
 *   - renders rich-text `content` field if present
 */

/* 2026-12-21 — 페이지 그리기는 시간 제한·회로 차단기가 붙은 supabaseSsr 로 읽는다 (_lib/dbGuard.js).
   테스트가 _lib/supabase.js 를 가짜로 바꾸면 supabaseSsr 가 없으니 supabaseAdmin 으로 돈다. */
const _sb = require('../../_lib/supabase');
const supabaseAdmin = _sb.supabaseSsr || _sb.supabaseAdmin;
const { anyOutage, sendOutage } = require('../../_lib/dbOutage');
// 2026-09-14 — select('*') 를 쓰면 렌더에 안 쓰는 embedding(19KB, 한 줄의 74%)까지
// 끌어온다. 전송량 초과로 사이트가 멈춘 뒤 렌더에 쓰는 열만 고른다 (_lib/articleCols.js).
const { ARTICLE_SELECT } = require('../../_lib/articleCols');
const { handleCors } = require('../../_lib/cors');
const { renderSeoHtml, renderNotFoundHtml } = require('../../_lib/seoRenderer');
const { logSocialInclick } = require('../../_lib/socialInclick');
// 2026-08-19 — AI 크롤러가 어떤 글을 읽어 갔는지 기록. 사람 유입(위)과 다른 신호다.
const { logAiCrawl } = require('../../_lib/aiCrawlLog');
// 2026-08-08 — MORE ARTICLES 빌더를 공용 lib 로 추출. SPA 상세 API
// (api/articles/[id].js)와 같은 규칙을 쓴다 — 규칙이 두 벌이면 한쪽만 고쳐진다.
const { buildMoreArticles } = require('../../_lib/moreArticles');
const { overlayRelatedTitles } = require('../../_lib/relatedI18n');
// 2026-08-16 — 정규-슬러그 301 의 목적지 생성. 순수 함수라 테스트가 동작을
// 직접 검증한다 (이 파일 자체는 supabase 때문에 env 없이 load 되지 않는다).
const { REDIRECT_LANGS, buildCanonicalRedirect } = require('../../_lib/articleRedirect');

module.exports = async function handler(req, res) {
  if (handleCors(req, res)) return;
  require('../../_lib/ssrUaLog').logSsrUa('article', req);   // 2026-11-04 크롤 폭주 때 요청자 식별 (ssrUaLog.js 머리말)
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET, OPTIONS');
    return res.status(405).end();
  }

  const { slug } = req.query;
  if (!slug || typeof slug !== 'string') {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.status(404).send(renderNotFoundHtml('article', ''));
  }

  const decoded = (() => { try { return decodeURIComponent(slug); } catch { return slug; } })();
  // QA #222 — articles authored via the admin "뉴스" flow usually leave
  // slug + custom_url NULL, so the SPA renders the title-as-URL with
  // spaces replaced by hyphens (자크뮈스가-담아낸-...). The SSR must
  // mirror that transform on the way back in: when no exact match is
  // found, swap `-` → ` ` and try the title column with both equality
  // (fast path) and ilike (forgiving of trailing punctuation / extra
  // spaces). We also try the slug column with the same dash-space swap
  // so a partially-slugified record still resolves.
  const dehyphenated = decoded.replace(/-/g, ' ').replace(/\s+/g, ' ').trim();

  try {
    let data = null;

    /* 0) 빠른 길 (2026-12-21, B 2단계): 평범한 슬러그면 custom_url·slug 를 한 번에 묻는다.
       종전엔 custom_url → slug 를 따로 물어 보통 기사도 DB 를 2번 읽었다. 우선순위는 그대로
       (custom_url 일치가 먼저). 쉼표·괄호가 든 슬러그는 or() 문법을 깨므로 아래 원래 순서로 간다. */
    let r = null;
    if (/^[A-Za-z0-9._~-]+$/.test(slug)) {
      r = await supabaseAdmin.from('articles').select(ARTICLE_SELECT)
        .or(`custom_url.eq.${slug},slug.eq.${slug}`).eq('status', 'published').limit(2);
      if (anyOutage(r)) return sendOutage(res, 'article ' + slug);
      const rows = Array.isArray(r.data) ? r.data : [];
      data = rows.find((x) => x && x.custom_url === slug) || rows.find((x) => x && x.slug === slug) || null;
    }

    /* 1) custom_url match (articles use custom_url for SEO slugs) */
    if (!data && !r) {
      r = await supabaseAdmin.from('articles').select(ARTICLE_SELECT)
        .eq('custom_url', slug).eq('status', 'published').limit(1).maybeSingle();
      data = r.data;
    }

    /* 2) decoded custom_url */
    if (!data && decoded !== slug) {
      r = await supabaseAdmin.from('articles').select(ARTICLE_SELECT)
        .eq('custom_url', decoded).eq('status', 'published').limit(1).maybeSingle();
      data = r.data;
    }

    /* 2b) slug column (decoded + dehyphenated) — QA #222 */
    if (!data) {
      /* 2026-09-14 — DB 장애를 404 로 말하지 않는다 (_lib/dbOutage.js 머리말).
         supabase-js 는 실패를 throw 하지 않고 { data:null, error } 로 준다.
         error 를 안 보면 '전송량 초과로 잠김' 과 '그런 글 없음' 이 같은 404 가 되고,
         구글은 그걸 '페이지가 사라졌다' 로 읽어 색인에서 뺀다. */
      if (anyOutage(r)) return sendOutage(res, 'article ' + slug);
      if (!(decoded === slug && /^[A-Za-z0-9._~-]+$/.test(slug))) {   // 빠른 길이 이미 물었다
        r = await supabaseAdmin.from('articles').select(ARTICLE_SELECT)
          .eq('slug', decoded).eq('status', 'published').limit(1).maybeSingle();
        data = r.data;
      }
    }
    if (!data && dehyphenated !== decoded) {
      r = await supabaseAdmin.from('articles').select(ARTICLE_SELECT)
        .eq('slug', dehyphenated).eq('status', 'published').limit(1).maybeSingle();
      data = r.data;
    }

    /* 3) title match (exact) */
    if (!data) {
      /* 장애면 404 로 넘기지 않는다 (2026-09-14, _lib/dbOutage.js) */
      if (anyOutage(r)) return sendOutage(res, 'article ' + slug);
      r = await supabaseAdmin.from('articles').select(ARTICLE_SELECT)
        .eq('title', decoded).eq('status', 'published').limit(1).maybeSingle();
      data = r.data;
    }

    /* 3b) title match with hyphens stripped — QA #222 */
    if (!data && dehyphenated !== decoded) {
      r = await supabaseAdmin.from('articles').select(ARTICLE_SELECT)
        .eq('title', dehyphenated).eq('status', 'published').limit(1).maybeSingle();
      data = r.data;
    }

    /* 3c) title ilike (forgiving of trailing punctuation / whitespace) — QA #222 */
    if (!data && dehyphenated.length >= 3) {
      const safe = dehyphenated.replace(/[\\%_]/g, ch => '\\' + ch);
      r = await supabaseAdmin.from('articles').select(ARTICLE_SELECT)
        .ilike('title', safe).eq('status', 'published').limit(1).maybeSingle();
      data = r.data;
    }

    /* 4) UUID id (legacy /article/<id>) */
    if (!data && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(slug)) {
      r = await supabaseAdmin.from('articles').select(ARTICLE_SELECT)
        .eq('id', slug).eq('status', 'published').limit(1).maybeSingle();
      data = r.data;
    }

    /* 5) redirect_from — 옛 슬러그 보존 301 (2026-07-26, lever ②).
       레거시 슬러그(categoryfashion…)를 깨끗한 슬러그로 바꾸면 옛 /article/<old>
       URL 이 404 → 순위 소실. 옛 슬러그를 articles.redirect_from(text[])에
       담아두면 여기서 해석되고, 아래 정규-슬러그 301 블록이 새 URL 로 넘긴다.
       컬럼 미생성 환경에서도 안전: 쿼리 에러면 r.data 가 없어 그대로 통과. */
    if (!data) {
      /* 장애면 404 로 넘기지 않는다 (2026-09-14, _lib/dbOutage.js) */
      if (anyOutage(r)) return sendOutage(res, 'article ' + slug);
      try {
        r = await supabaseAdmin.from('articles').select(ARTICLE_SELECT)
          .contains('redirect_from', [slug]).eq('status', 'published').limit(1).maybeSingle();
        if (r && r.data) data = r.data;
        if (!data && decoded !== slug) {
          r = await supabaseAdmin.from('articles').select(ARTICLE_SELECT)
            .contains('redirect_from', [decoded]).eq('status', 'published').limit(1).maybeSingle();
          if (r && r.data) data = r.data;
        }
      } catch (_) { /* redirect_from 컬럼 미생성 — 무시하고 404 로 진행 */ }
    }

    if (!data) {
      /* 장애면 404 로 넘기지 않는다 (2026-09-14, _lib/dbOutage.js) */
      if (anyOutage(r)) return sendOutage(res, 'article ' + slug);
      /* 2026-08-08 — 내려간 기사는 404 가 아니라 410 Gone.
         GSC '찾을 수 없음(404)' 839건 분석: 표본 대부분이 발행됐다가
         draft 로 내려간 기사·화보였다 (draft 기사 162 + draft 화보 213 ×
         언어 프리픽스). 404 는 "일시적일 수 있음"이라 구글이 계속 재방문하며
         집계가 늘고, 410 은 "의도적으로 제거됨" — 색인에서 더 빨리 빠지고
         재크롤이 준다. 존재한 적 없는 URL 은 그대로 404. */
      try {
        let g = await supabaseAdmin.from('articles').select('id')
          .eq('custom_url', decoded).neq('status', 'published').limit(1).maybeSingle();
        let goneRow = g.data;
        if (!goneRow) {
          g = await supabaseAdmin.from('articles').select('id')
            .eq('slug', decoded).neq('status', 'published').limit(1).maybeSingle();
          goneRow = g.data;
        }
        if (!goneRow && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(slug)) {
          g = await supabaseAdmin.from('articles').select('id')
            .eq('id', slug).neq('status', 'published').limit(1).maybeSingle();
          goneRow = g.data;
        }
        if (goneRow) {
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=86400');
          return res.status(410).send(renderNotFoundHtml('article', slug));
        }
      } catch (_) { /* 410 판별 실패 → 기존 404 로 진행 */ }
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300');
      return res.status(404).send(renderNotFoundHtml('article', slug));
    }

    /* QA(2026-07) #7 — 정규 슬러그로 301 리다이렉트.
     *
     * 기사 URL 이 한글 인코딩(%EA%B2%90%EC%A1%B0…)과 영문 슬러그로 혼재해
     * 공유·SEO·가독성이 나빴다. 슬러그를 ASCII 로 정리하면 옛 한글 URL 은
     * custom_url 조회(위 1단계)로 계속 해석되는데, 그대로 200 을 주면 같은
     * 기사가 두 URL 로 색인되는 중복 콘텐츠가 된다.
     *
     * 그래서 요청 경로가 정규 슬러그(data.slug)와 다르면 301 로 정규 URL 에
     * 넘긴다 → 옛 공유 링크는 살아있고(끊기지 않음), 색인·공유는 새 ASCII URL
     * 하나로 수렴한다. data.slug 가 없거나 이미 정규면 리다이렉트하지 않는다
     * (루프 방지).
     */
    const canonicalSlug = (data.slug || '').trim();
    if (canonicalSlug && canonicalSlug !== decoded && canonicalSlug !== slug) {
      /* 쿼리스트링(utm 등)은 보존, 내부 라우팅 파라미터(slug·lang)는 제거.
         이유와 실측 근거는 buildCanonicalRedirect() 주석 참조 (2026-08-16). */
      res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=86400');
      res.setHeader('Location', buildCanonicalRedirect(req.url, canonicalSlug));
      return res.status(301).end();
    }

    // 소셜 유입 계측 (utm_source 있을 때만 기록, 실패는 삼킨다 — 2026-07-16)
    await logSocialInclick(req, 'article');
    await logAiCrawl(req);

    /* 다국어 (2026-07-21): 에디토리얼은 2026-07-16 부터 it/fr/es/ja SSR 이
       있었는데 기사는 en 하나뿐이었다 — 밀라노 기반 매체가 이탈리아어 기사
       검색에 잡히지 않는 상태. 에디토리얼과 동일한 구조로 맞춘다.
       ko|en 은 DB 원본 필드, 그 외는 seo_translations(kind='article').
       번역이 없으면 /en/ 으로 302 — 빈 번역 페이지를 색인시키지 않는다. */
    const VALID_LANGS = REDIRECT_LANGS;
    const lang = VALID_LANGS.includes(String(req.query.lang || '')) ? String(req.query.lang) : 'ko';

    let translation = null;
    let availableLangs = ['ko', 'en'];
    try {
      const { data: trs } = await supabaseAdmin
        .from('seo_translations')
        .select('lang, title, description, body, faq')
        .eq('kind', 'article')
        .eq('content_id', data.id);
      for (const t of trs || []) {
        if (!availableLangs.includes(t.lang)) availableLangs.push(t.lang);
        if (t.lang === lang) translation = { title: t.title, description: t.description, body: t.body, faq: t.faq };
      }
    } catch (_) { /* 테이블 미생성 등 — ko/en 만으로 렌더 */ }

    if (lang !== 'ko' && lang !== 'en' && !translation) {
      /* 2026-08-16 — 여기가 두 번째 중복 URL 공장이었다.
         custom_url 을 먼저 썼는데, 위키스 이관분 264편의 custom_url 은
         '/category/Fashion/3130/news/' 같은 옛 경로다. 그대로 인코딩하면
         Location 이 /en/article/%2Fcategory%2FFashion%2F3130%2Fnews%2F 가 되고
         구글이 그 주소를 색인했다 — GSC 실측 33개가 이 모양이다.
         정규 슬러그(data.slug)를 먼저 쓴다. 위 301 블록과 목적지가 같아진다. */
      res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=1800');
      res.setHeader('Location', '/en/article/' + encodeURIComponent(data.slug || data.custom_url || slug));
      return res.status(302).end();
    }

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    /* 2026-09-14 — 전송량 초과 사고 후속. 엣지 신선도 5분 → 1시간.
       같은 URL 을 반복해 긁는 함대가 5분마다 DB 를 한 번씩 깨우고 있었다.
       기사는 발행 뒤 거의 안 바뀌므로 1시간이면 충분하다. 수정이 급하면
       재배포하면 즉시 반영된다 (엣지 캐시는 배포마다 새로 시작한다). */
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400');
    res.setHeader('X-Robots-Tag', 'index, follow, max-image-preview:large');

    /* 2026-07-23 (Ahrefs Tip #3: 내부 링크로 중요 페이지 강화) — 아티클 상세
       본문 내 "More Articles" 내부링크 블록. 이전/다음(발행일 체인) +
       같은 카테고리 발행일 인접(앞 2 + 뒤 2).

       2026-07-27 변경 (내부링크 그래프 개선):
       기존 related 는 "카테고리 최신 4건 고정"이라 최신 4개 기사만 대량
       인바운드를 받고 오래된 기사는 prev/next 2개뿐이었다 → 색인 우선순위가
       낮아 미색인의 원인(서치콘솔 크롤됨-미색인 다수 = 오래된 기사). related 를
       "발행일 인접(앞2+뒤2)"으로 바꿔 오래된 기사끼리도 상호 연결 →
       토픽 클러스터 밀도↑, 오래된 기사 인바운드 2→6. 렌더러 형식(4건)은 유지. */
    try {
      // 2026-08-08 — 빌더 본체는 api/_lib/moreArticles.js 로 이사했다
      // (SPA 상세 API 와 공유). 언어 프리픽스 주석(_lang)은 번역 테이블을
      // 아는 이 파일에 남긴다.
      data.more_articles = await buildMoreArticles(data);
      /* 2026-08-04 (GSC '발견됨 - 현재 색인이 생성되지 않음' 4,474건) —
         내부링크 언어 프리픽스. 지금까지 /ja/article/x 안의 이전·다음·관련
         카드가 전부 /article/y (한국어)를 가리켰다. 그래서 en/ja/fr/it/es
         번역 페이지는 사이트맵에만 있는 고아였고, 구글이 '발견'만 하고 크롤
         우선순위를 계속 낮게 잡았다(표본 1,000건 중 914건이 번역 URL).
         실제 번역이 있는 항목에만 프리픽스를 붙인다 — 없는데 붙이면 302
         체인이 생겨 '리디렉션이 포함된 페이지'를 다시 키우기 때문.
         (en 은 DB 원본 필드라 항상 존재.) */
      if (lang !== 'ko') {
        const _mo = data.more_articles;
        const _items = [_mo.prev, _mo.next, ...(_mo.related || [])].filter(Boolean);
        if (lang === 'en') {
          _items.forEach(e => { e._lang = 'en'; });
          /* 2026-08-25 — 카드 제목도 영어로. 언어판에 남는 한국어 제목은
             ko 정본과의 중복 신호(GSC 표준 태그 충돌 1,655건 진단). */
          overlayRelatedTitles(_items, 'en', null);
        } else if (_items.length) {
          const { data: _trRows } = await supabaseAdmin
            .from('seo_translations').select('content_id, title')
            .eq('kind', 'article').eq('lang', lang)
            .in('content_id', _items.map(e => e.id).filter(Boolean));
          const _have = new Set((_trRows || []).map(r => r.content_id));
          _items.forEach(e => { if (_have.has(e.id)) e._lang = lang; });
          /* 2026-08-25 — 같은 조회로 받아온 번역 제목을 카드에 입힌다.
             번역이 없으면 ko 원제 유지 (빈 제목 금지). */
          const _titleById = {};
          (_trRows || []).forEach(r => { if (r && r.title) _titleById[r.content_id] = r.title; });
          overlayRelatedTitles(_items, lang, _titleById);
        }
      }
    } catch (_) { /* 내부링크 블록은 best-effort */ }

    /* 2026-12-08 태그 칩을 주제 묶음(/topic/:slug)으로 잇는 표. 인스턴스에 6시간 두고,
       처음 한 번도 0.7초 넘게 기다리지 않는다. 못 받으면 링크 없이 종전대로 그린다. */
    let topicLinks = null;
    try { topicLinks = await require('../../_lib/topicHubs').linkMap(supabaseAdmin, 700); } catch (_) { topicLinks = null; }

    return res.status(200).send(renderSeoHtml('article', data, { lang, translation, availableLangs, topicLinks }));

  } catch (err) {
    console.error('[seo/article] error', err);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.status(500).send(renderNotFoundHtml('article', slug));
  }
};
