/**
 * PAP Magazine. 주제 묶음 페이지 (2026-12-08)
 *
 * 주소 (vercel.json rewrite)
 *   /topic/:slug          이 파일, 한국어
 *   /en/topic/:slug       이 파일, ?lang=en
 *   /topics, /en/topics   이 파일, ?view=index      (묶음 전체 목록)
 *   /sitemap-topics.xml   이 파일, ?view=sitemap
 *
 * 무엇을 하나: 허용 목록(api/_lib/topicHubs.js)에 있는 이름 하나에 대해, 그 태그가 달린
 * 발행 기사를 최신순으로 보여 준다. 글을 새로 쓰지 않는다. 목록에 없는 주소는 404.
 *
 * DB: 함수 두 개만 부른다(마이그레이션 195). 묶음 편수표는 6시간, 묶음별 기사 줄은 10분 동안
 * 인스턴스 메모리에 둔다. 11/05 에 수집기가 브랜드 페이지 수천 개를 한 번씩 열어 DB 가 멈춘 적이
 * 있어서(api/seo/brand/[id].js 머리말), 처음 여는 주소가 몰려도 읽기가 묶음당 한 번만 나가게 한다.
 * 실패하면 503 을 캐시 없이 낸다(빈 페이지가 한 시간 굳는 것을 막는다).
 */
'use strict';

const { supabaseAdmin } = require('../../_lib/supabase');
const { handleCors } = require('../../_lib/cors');
const hubs = require('../../_lib/topicHubs');
const view = require('../../_lib/topicHubPage');
/* 2026-12-08 AI 로봇이 묶음 페이지를 읽어 갔는지 적는다(ai_crawl_daily). 기사·화보만 적고 있어서
   "AI 가 /topic 을 읽나"를 판정할 수 없었다(같은 날 현황 파악에서 발견). 실제로 있는 묶음과 목록만 적는다.
   없는 주소(404)와 사이트맵은 적지 않는다. 기록은 조용히 실패하고 화면을 막지 않는다. */
const { logAiCrawl } = require('../../_lib/aiCrawlLog');

const ROWS_TTL_MS = 10 * 60 * 1000;
const _rows = new Map();   // slug → { at, rows, pending }

async function hubRows(hub) {
  const now = Date.now();
  const c = _rows.get(hub.slug);
  if (c && c.rows && now - c.at < ROWS_TTL_MS) return c.rows;
  if (c && c.pending) return c.pending;
  const pending = (async () => {
    const { data, error } = await supabaseAdmin.rpc('topic_hub_articles', { p_tags: hub.tags, p_limit: 200 });
    if (error) throw error;
    const rows = data || [];
    _rows.set(hub.slug, { at: Date.now(), rows, pending: null });
    return rows;
  })().catch((e) => {
    const prev = _rows.get(hub.slug);
    _rows.set(hub.slug, { at: prev ? prev.at : 0, rows: prev ? prev.rows : null, pending: null });
    if (prev && prev.rows) return prev.rows;   // 직전에 읽은 줄이 있으면 그걸 쓴다
    throw e;
  });
  _rows.set(hub.slug, { at: c ? c.at : 0, rows: c ? c.rows : null, pending });
  return pending;
}

function unavailable(res) {
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Retry-After', '120');
  return res.status(503).send('temporarily unavailable');
}

module.exports = async function handler(req, res) {
  if (handleCors(req, res)) return;
  require('../../_lib/ssrUaLog').logSsrUa('topic', req);
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.setHeader('Allow', 'GET, HEAD, OPTIONS'); return res.status(405).end(); }

  const q = req.query || {};
  const lang = q.lang === 'en' ? 'en' : 'ko';
  const mode = q.view === 'index' || q.view === 'sitemap' ? q.view : 'hub';

  try {
    const statsMap = await hubs.loadStats(supabaseAdmin);

    if (mode === 'sitemap') {
      if (!statsMap.size) return unavailable(res);
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      res.setHeader('Cache-Control', 'public, s-maxage=21600, stale-while-revalidate=86400');
      return res.status(200).send(view.renderSitemap(statsMap));
    }
    if (mode === 'index') {
      if (!statsMap.size) return unavailable(res);
      await logAiCrawl(req);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
      return res.status(200).send(view.renderIndex({ statsMap, lang }));
    }

    let slug = '';
    try { slug = decodeURIComponent(String(q.slug || '')).trim().toLowerCase(); } catch (_) { slug = ''; }
    const hub = hubs.getHub(slug);
    if (!hub) {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'public, s-maxage=300');
      return res.status(404).send(view.renderNotFound(lang));
    }
    const rows = await hubRows(hub);
    await logAiCrawl(req);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
    return res.status(200).send(view.renderHub({ hub, rows, stat: statsMap.get(hub.slug) || null, lang, statsMap }));
  } catch (err) {
    console.error('[topic] error:', err && err.message);
    return unavailable(res);
  }
};
