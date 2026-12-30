/**
 * POST /api/article-submissions/paypal-authorize — 아티클 기고료 €600 결제 승인(묶기) (2026-12-23)
 *
 * body: { order_id }  →  { ok:true, outcome:'authorized'|'duplicate', slaDeadline, slaHours }
 *
 * 도메니코: "아티클 기고는 무조건 600유로의 비용을 받는걸로해줘. 유료서브미션과 마찬가지로 600유로를 지불하고
 *           내가 받아들이면 입금이되고 글이 게시되는 구조야."  (결제 방식: "에디토리얼과 같게")
 *
 * api/submissions/paypal-authorize.js 를 그대로 따른다 — 테이블만 article_submissions, 주문 종류만 article_fee.
 *   주문 GET → custom_id·소유자·금액 확인 → authorize → 금액 재확인 → DB(authorized, 만료 시각)
 * 청구는 심사 수락 때(api/article-submissions/[id]/review.js → settleAuthorization),
 * 거절·보완이면 void, 48시간 안에 심사 못 하면 cron/submission-authorization-sweep 이 void.
 */

'use strict';

const { requireAuthStrict } = require('../_lib/auth');
const { handleCors } = require('../_lib/cors');
const { supabaseAdmin } = require('../_lib/supabase');
const { rateLimit, RATE_LIMITS } = require('../_lib/rateLimit');
const { paypalFetch, resolveAmount, centsToValue, parseCustomId } = require('../_lib/paypalOrders');
const {
  authorizeOrder, voidAuthorization, honorExpiryFrom, slaDeadlineFrom, ARTICLE_REVIEW_SLA_HOURS,
} = require('../_lib/paypalAuthorizations');
const { sendTextToTelegramSafe } = require('../_lib/telegram');

// 알림은 반드시 await 한다 — 서버리스는 응답 반환 후 함수를 얼려 전송을 잃는다.
// (2026-08-12 샌드박스 리허설에서 실제로 당했다. 커밋 6a13439)
async function alertStuck(text) {
  try { await sendTextToTelegramSafe(text); } catch (_) { /* 알림 실패가 응답을 막지 않는다 */ }
}

module.exports = async function handler(req, res) {
  if (handleCors(req, res)) return;
  if (rateLimit(req, res, RATE_LIMITS.auth)) return;
  if (req.method !== 'POST') return res.status(405).json({ message: 'Method not allowed' });

  /* 2026-09-04 보안감사 (2군 C) — 결제 경로는 strict 로. requireAuth 는 DB 를 안 봐서
     로그아웃(token_version 증가) 뒤에도 옛 토큰이 7일간 먹는다. 돈이 걸린 곳은 매 요청
     DB 에서 token_version·role 을 대조한다(auth.js:110 주석의 원칙과 일치). */
  const user = await requireAuthStrict(req, res);
  if (!user) return;

  const orderId = String((req.body || {}).order_id || '');
  if (!orderId) return res.status(400).json({ message: 'order_id required' });

  let authorizationId = null;
  try {
    // ── 1) 주문 조회 (읽기 전용) ────────────────────────────────────────────
    const ord = await paypalFetch('/v2/checkout/orders/' + encodeURIComponent(orderId), { method: 'GET' });
    if (!ord.ok) {
      console.error('[article paypal-authorize] 주문 조회 실패', ord.status);
      return res.status(502).json({ code: 'order_lookup_failed', message: 'Could not read the order.' });
    }
    const pu = ((ord.body.purchase_units || [])[0]) || {};
    const meta = parseCustomId(pu.custom_id);
    if (!meta || meta.kind !== 'article_fee' || !meta.submissionId) {
      return res.status(400).json({ code: 'bad_custom_id', message: 'Unsupported order.' });
    }

    // ── 2) 서브미션 + 소유자 ────────────────────────────────────────────────
    const { data: sub, error: sErr } = await supabaseAdmin
      .from('article_submissions')
      .select('id, user_id, title, status, fee_type, payment_status, paypal_authorization_id')
      .eq('id', meta.submissionId)
      .maybeSingle();
    if (sErr) throw new Error(sErr.message);
    if (!sub) return res.status(404).json({ code: 'submission_not_found', message: 'Article submission not found' });
    if (String(sub.user_id) !== String(user.id)) {
      return res.status(403).json({ code: 'not_owner', message: 'Not your submission' });
    }

    // ── 3) 금액 대조 ────────────────────────────────────────────────────────
    const amt = resolveAmount(sub, 'article_fee', null);
    if (amt.error) return res.status(400).json({ code: 'cannot_price', message: 'Cannot price this item' });
    const expected = centsToValue(amt.cents);
    const orderValue = ((pu.amount || {}).value) || '';
    const orderCurrency = ((pu.amount || {}).currency_code) || '';
    if (orderCurrency !== 'EUR' || orderValue !== expected) {
      await alertStuck('🚨 PayPal 승인 금액 불일치(승인 안 함) order=' + orderId
        + ' 기대=' + expected + 'EUR 실제=' + orderValue + orderCurrency + ' article_submission=' + sub.id);
      return res.status(409).json({ code: 'amount_mismatch', message: 'Amount mismatch. Please contact PAP.' });
    }

    // ── 4) 이미 승인/결제됨 ─────────────────────────────────────────────────
    if (String(sub.payment_status) === 'paid') {
      return res.status(409).json({ code: 'already_paid', message: 'This submission is already paid.' });
    }
    if (String(sub.status) === 'rejected' || String(sub.status) === 'withdrawn' || String(sub.status) === 'approved') {
      return res.status(409).json({ code: 'not_payable', message: 'This submission is not awaiting payment' });
    }
    if (String(sub.payment_status) === 'authorized' && sub.paypal_authorization_id) {
      // 같은 건을 다시 보낸 것(네트워크 재시도). 새로 묶지 않는다.
      return res.status(200).json({ ok: true, outcome: 'duplicate' });
    }

    // ── 5) 여기서부터 카드 한도가 묶인다 ────────────────────────────────────
    const a = await authorizeOrder(orderId);
    if (!a.ok) {
      console.error('[article paypal-authorize] 승인 실패', a.status, JSON.stringify(a.body || {}).slice(0, 300));
      return res.status(502).json({ code: 'authorize_failed', message: 'Could not authorize the payment.' });
    }
    authorizationId = a.authorizationId;

    // ── 6) 승인 금액 재확인 ─────────────────────────────────────────────────
    const aVal = ((a.amount || {}).value) || '';
    const aCur = ((a.amount || {}).currency_code) || '';
    if (aCur !== 'EUR' || aVal !== expected) {
      // 우리가 기대한 금액이 아니면 묶어둘 이유가 없다 — 즉시 푼다.
      await voidAuthorization(authorizationId);
      await alertStuck('🚨 PayPal 승인 후 금액 불일치 — 즉시 보이드함 auth=' + authorizationId
        + ' 기대=' + expected + ' 실제=' + aVal + aCur + ' article_submission=' + sub.id);
      return res.status(409).json({ code: 'amount_mismatch', message: 'Amount mismatch. Please contact PAP.' });
    }

    const nowIso = new Date().toISOString();
    const { error: upErr } = await supabaseAdmin.from('article_submissions').update({
      payment_status: 'authorized',
      paypal_authorization_id: authorizationId,
      payment_provider: 'paypal',
      paypal_order_id: orderId,
      authorized_at: nowIso,
      authorization_expires_at: honorExpiryFrom(nowIso),
      authorization_voided_at: null,
      updated_at: nowIso,
    }).eq('id', sub.id);

    if (upErr) {
      // 묶였는데 우리가 모르는 상태 — 가장 위험하다. 알리고, 푼다.
      await alertStuck('🚨 승인은 됐는데 DB 반영 실패 — 보이드 시도함 auth=' + authorizationId
        + ' article_submission=' + sub.id + ' err=' + upErr.message);
      const v = await voidAuthorization(authorizationId);
      return res.status(500).json({
        code: v.ok ? 'authorize_rolled_back' : 'authorized_but_unconfirmed',
        message: 'Could not confirm the authorization. Please contact PAP before trying again.',
      });
    }

    /* 2026-12-30: 이 알림이 운영자가 받는 첫 알림이다(접수 때는 알리지 않는다). 그래서 "새 기고" 라고 적는다. */
    await alertStuck('📝 새 아티클 기고 · €' + expected + ' 묶임(청구 전) · ' + String(sub.title || '').slice(0, 60) + '\narticle_submission=' + sub.id
      + '\n심사 마감: ' + slaDeadlineFrom(nowIso, ARTICLE_REVIEW_SLA_HOURS) + ' (3일 · 자동 풀림 ' + ARTICLE_REVIEW_SLA_HOURS + '시간)'
      + '\n승인하면 청구, 거절하면 청구되지 않습니다.');

    return res.status(200).json({
      ok: true,
      outcome: 'authorized',
      slaDeadline: slaDeadlineFrom(nowIso, ARTICLE_REVIEW_SLA_HOURS),
      slaHours: ARTICLE_REVIEW_SLA_HOURS,
    });
  } catch (e) {
    console.error('[article paypal-authorize] 예외:', e && e.message);
    if (authorizationId) {
      await alertStuck('🚨 승인 후 예외 — 수동 확인 필요 auth=' + authorizationId + ' err=' + (e && e.message));
      return res.status(500).json({ code: 'authorized_but_unconfirmed', message: 'Please contact PAP before trying again.' });
    }
    return res.status(500).json({ code: 'authorize_failed', message: 'Could not authorize the payment.' });
  }
};
