/**
 * POST /api/funnel/step — 전환 깔때기 한 걸음 기록 (2026-08-13 신설)
 *
 * 왜 ────────────────────────────────────────────────────────────────
 * 2026-08-12 기사 조회 계측으로 하루 661명이 사이트 안에서 기사를 연다는 게
 * 드러났다. 그런데 그 다음이 깜깜하다 — 구독 페이지에 몇 명이 닿는지 아무도
 * 모른다. Vercel Web Analytics 는 꺼져 있고(404 확인), 페이지에 붙은 분석
 * 스크립트도 없다. 웹의 존재 이유가 유료 구독자 증식(성장 헌법 1항)인데
 * 그 깔때기가 통째로 계측되지 않고 있었다.
 *
 * 설계는 api/articles/[id]/view.js 를 그대로 미러링한다 — 익명 친화, 봇 제외,
 * 실패는 조용히, 마이그레이션 미실행이면 204. 규칙을 새로 만들지 않는다.
 *
 * ⚠️ 결제 경로는 건드리지 않는다. 'checkout_start' 같은 단계는 STEPS 에
 *    넣어두지 않았다 — PayPal 전환(2026-08-10~12) 중에 결제 코드를 계측
 *    때문에 수정하는 건 순서가 틀렸다. 전환이 안정된 뒤 별건으로 한다.
 */

'use strict';

const { supabaseAdmin } = require('../_lib/supabase');
const { handleCors } = require('../_lib/cors');
const { rateLimit, RATE_LIMITS } = require('../_lib/rateLimit');
const { isBot } = require('../_lib/botDetect');
const { verifyToken } = require('../_lib/auth');

/* 화이트리스트 — 아무 문자열이나 받으면 표가 쓰레기통이 된다.
   결제 단계는 의도적으로 없다(위 주석 참조). */
/* 2026-08-27 — 화보 페이월 계측. 벽을 세웠으면 몇 명이 부딪히고 몇 명이
   넘어오는지 재야 한다. 안 재면 이 변경이 먹혔는지 알 수 없다.
   gallery_lock_view  = 앞 2장 + 잠금 패널을 본 횟수
   locked_popup_view  = 못 여는 화보를 눌러 팝업이 뜬 횟수
   그 다음 걸음(subscribe_view)은 이미 재고 있고, CTA 에 utm 이 붙어 있어
   어느 벽에서 넘어왔는지도 구분된다. */
/* kr_pay_interest (2026-09-25): 구독 페이지의 '한국 카드로 결제하고 싶다' 버튼. 결제 단계가 아니라 수요 표시다. */
/* locked_popup_cta (2026-09-29): 잠금 팝업의 버튼 클릭. path 끝의 '?lp=a|b' 가 A/B 변형이다(pap-subscription.js). */
/* cite_copy · copy_with_source (2026-12-08): 인용 도구(/pap-cite.js)가 쓰인 횟수. 결제 단계가 아니다.
   cite_copy = "이 글 인용하기" 상자의 복사 버튼, copy_with_source = 본문 80자 이상 복사에 출처 한 줄이 붙은 횟수. */
/* engage_view · engage_focus (2026-12-08): 댓글 칸이 화면에 1초 넘게 보인 횟수, 글쓰기 칸을 누른 횟수(/pap-engage.js).
   11/15 익명 개방 뒤 기사 조회 13만 번에 댓글 14개였는데 "칸까지 내려온 사람"을 몰라 원인을 못 갈랐다.
   조회(article_views) → engage_view → engage_focus → 댓글(content_comments) 순으로 읽는다. path 끝의 '?k=article|editorial|film' 이 글 종류다. */
const STEPS = new Set(['subscribe_view', 'gallery_lock_view', 'locked_popup_view', 'locked_popup_cta', 'cite_copy', 'copy_with_source', 'engage_view', 'engage_focus', 'kr_pay_interest']);

/* 성장 헌법 3항의 utm_source 목록 + 내부 유입. 그 외는 'other' 로 접는다 —
   자유 문자열을 그대로 저장하면 집계가 안 된다. */
const SOURCES = new Set([
  'x', 'ig', 'naver', 'kakao', 'newsletter', 'threads', 'tiktok', 'youtube',
  'internal', 'direct', 'other',
]);

const clip = (v, n) => (typeof v === 'string' && v ? v.slice(0, n) : null);

module.exports = async function handler(req, res) {
  if (handleCors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ message: 'Method not allowed' });
  if (rateLimit(req, res, RATE_LIMITS.api)) return;

  // 봇은 세지 않는다 (article_views·editorial_views 와 같은 방침).
  if (isBot(req.headers['user-agent'])) return res.status(204).end();

  const body = req.body || {};
  const step = String(body.step || '');
  if (!STEPS.has(step)) return res.status(400).json({ message: 'Unknown step' });

  const rawSource = String(body.source || '').toLowerCase();
  const source = SOURCES.has(rawSource) ? rawSource : 'other';

  let viewerId = null;
  try {
    const claims = verifyToken(req);
    if (claims && claims.userId) viewerId = claims.userId;
    else if (claims && claims.id) viewerId = claims.id;
    else if (claims && claims.sub) viewerId = claims.sub;
  } catch (_e) { /* 토큰 문제로 기록을 잃지 않는다 */ }

  try {
    let { error } = await supabaseAdmin
      .from('funnel_events')
      .insert({ step, source, path: clip(body.path, 200), user_id: viewerId });

    /* 탈퇴 계정의 유효 토큰(7일) → FK 위반. 익명으로 강등해 다시 기록한다.
       (article_views·editorial_views 와 같은 경계) */
    if (error && error.code === '23503' && viewerId) {
      viewerId = null;
      ({ error } = await supabaseAdmin
        .from('funnel_events')
        .insert({ step, source, path: clip(body.path, 200), user_id: null }));
    }

    if (error) {
      // 마이그레이션 124 미실행 — 표가 없다. 조용히 넘어간다.
      if (error.code === '42P01') {
        console.warn('[funnel] funnel_events 표가 없다 — 마이그레이션 124 미실행');
        return res.status(204).end();
      }
      console.error('[funnel] insert failed', error);
      return res.status(500).json({ message: 'Funnel record failed' });
    }

    return res.status(204).end();
  } catch (err) {
    console.error('[funnel] uncaught', err);
    return res.status(500).json({ message: 'Funnel record failed' });
  }
};
