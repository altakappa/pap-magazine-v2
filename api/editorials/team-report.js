/**
 * GET /team-report/:id/:token  (vercel.json 이 /api/editorials/team-report?id=&k= 로 넘긴다)
 *
 * 팀 성적표 페이지 — 2026-12-11 도메니코 "1번은 진행하자".
 * 제출자가 받은 성적표 메일의 "팀에게 공유" 링크로 들어온다. 가입 없이 본다.
 * 왜·무엇·도메니코 결정은 api/_lib/teamReport.js 머리말에 있다.
 *
 * 열리는 조건(셋 다):
 *   ① 토큰이 그 화보 id 의 서명과 같다
 *   ② 화보가 게재 중이고 크리에이터 제출분이다(source_submission_id)
 *   ③ 성적표 메일이 이미 나갔다(report_card_sent_at). 메일이 안 나간 화보는 링크도 없다.
 *
 * 숫자는 메일이 나간 시점의 것이다. 인스타 숫자는 ig_post_metric 에서 그 시각 이전의
 * 마지막 스냅숏을 읽는다(메일이 읽은 것과 같은 줄). 조회가 실패하면 0 을 보여 주지 않고
 * 잠시 뒤 다시 오라고 한다(12/02 "도달 0" 사고의 교훈).
 *
 * 보는 횟수는 funnel_events 에 step='team_report_view' 로 센다(봇 제외).
 * 눈금: 화보 1편당 회원 수 1 → 3, 60일 재제출률 3% → 10%.
 */
'use strict';
const { supabaseAdmin } = require('../_lib/supabase');
const { handleCors } = require('../_lib/cors');
const { rateLimit, RATE_LIMITS } = require('../_lib/rateLimit');
const { isBot } = require('../_lib/botDetect');
const { latestIgRowsForEditorials } = require('../_lib/editorialIgMetrics');
const R = require('../_lib/creatorReport');
const T = require('../_lib/teamReport');

const SITE = process.env.NEXT_PUBLIC_URL || 'https://www.pap-magazine.com';

module.exports = async function handler(req, res) {
  if (handleCors(req, res)) return;
  if (req.method !== 'GET') return res.status(405).json({ message: 'Method not allowed' });
  if (rateLimit(req, res, RATE_LIMITS.api)) return;

  const q = req.query || {};
  const lang = T.pickLang(q, req.headers && req.headers['accept-language']);
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Referrer-Policy', 'no-referrer');   // 비밀 링크가 바깥 사이트의 리퍼러로 새지 않게

  const id = String(q.id || '').trim().toLowerCase();
  const token = String(q.k || '').trim();
  // 토큰을 DB 보다 먼저 본다. 틀린 주소로는 DB 를 건드리지 않는다.
  if (!T.UUID_RE.test(id) || !T.verifyTeamToken(id, token)) {
    return res.status(404).send(T.renderUnavailable(lang));
  }

  try {
    const { data: ed, error } = await supabaseAdmin.from('editorials')
      .select('id, title, slug, status, published_date, cover_image, thumbnail, credits, source_submission_id, source_instagram_url, report_card_sent_at')
      .eq('id', id).maybeSingle();
    if (error) throw error;
    if (!ed || ed.status !== 'published' || !ed.source_submission_id || !ed.report_card_sent_at) {
      return res.status(404).send(T.renderUnavailable(lang));
    }

    const sentAt = ed.report_card_sent_at;
    const { rows: igRows, error: igErr } = await latestIgRowsForEditorials(supabaseAdmin, [ed], { asOf: sentAt });
    if (igErr) {
      console.error('[team-report] ig 조회 실패', id, igErr);
      res.setHeader('Retry-After', '120');
      return res.status(503).send(T.renderUnavailable(lang));
    }
    const ig = R.pickIgMetrics(igRows);

    // 웹 조회수는 인스타 숫자가 없을 때만 쓴다(메일의 worthSending 과 같은 자리).
    let web = 0;
    if (!ig) {
      try {
        const { count } = await supabaseAdmin.from('editorial_views')
          .select('id', { count: 'exact', head: true }).eq('editorial_id', id).lte('viewed_at', sentAt);
        web = Number(count || 0);
      } catch (_) { web = 0; }
    }

    if (!isBot(req.headers && req.headers['user-agent'])) {
      try {
        await supabaseAdmin.from('funnel_events')
          .insert({ step: 'team_report_view', source: 'internal', path: '/team-report/' + id });
      } catch (e) { console.warn('[team-report] 계측 실패:', e && e.message); }
    }

    return res.status(200).send(T.renderTeamReport({
      ed, ig, web, lang,
      asOf: (ig && ig.capturedAt) || sentAt,
      selfUrl: SITE + '/team-report/' + id + '/' + token,
    }));
  } catch (e) {
    console.error('[team-report]', (e && e.message) || e);
    return res.status(500).send(T.renderUnavailable(lang));
  }
};
