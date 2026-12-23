/**
 * /api/article-submissions/:id/resubmit — 보완 요청 받은 기고를 고쳐서 다시 내기 (제출자)
 * (2026-12-08 도메니코 "수정 피드백이나 거절 항목이 필요해" → 기존 글 수정 방식)
 *
 *   GET  → 수정 폼을 채울 내 글 (본인 · status='revision' 일 때만)
 *   POST → 고친 글 저장 + status 'pending' 으로 되돌림 (심사 대기열 재진입)
 *
 * ■ 같은 건을 이어 쓴다. 새 행을 만들지 않는다 — 심사 기록·게재료 판정·결제 상태가
 *   그대로 따라간다. 결제 칸(fee_type·payment_status·paypal_*)은 여기서 건드리지 않는다.
 * ■ 검증은 첫 접수와 같은 규칙(api/_lib/articleSubmissionFields.js).
 * ■ 동시 두 번 누름: UPDATE 를 status='revision' 조건으로 걸어 한 번만 먹는다.
 */
'use strict';

const { supabaseAdmin } = require('../../_lib/supabase');
const { requireAuth } = require('../../_lib/auth');
const { handleCors } = require('../../_lib/cors');
const { rateLimit, RATE_LIMITS } = require('../../_lib/rateLimit');
const { parseArticleFields } = require('../../_lib/articleSubmissionFields');
const { sendTextToTelegramSafe } = require('../../_lib/telegram');

const EDIT_COLS = 'id, user_id, status, title, subtitle, topic, body_lang, body, sources, author_bio, author_name, '
  + 'author_instagram, author_website, cover_url, image_urls, feedback, review_reasons, revision_count, admin_notes, payment_status';

module.exports = async function handler(req, res) {
  if (handleCors(req, res)) return;
  if (req.method !== 'GET' && req.method !== 'POST') return res.status(405).json({ message: 'Method not allowed' });
  if (rateLimit(req, res, req.method === 'POST' ? RATE_LIMITS.upload : RATE_LIMITS.api)) return;

  const user = requireAuth(req, res);
  if (!user) return;

  const id = req.query && req.query.id;
  if (!id) return res.status(400).json({ message: 'Missing id', code: 'missing_id' });

  try {
    const { data: sub, error } = await supabaseAdmin
      .from('article_submissions').select(EDIT_COLS).eq('id', id).maybeSingle();
    if (error) throw error;
    // 남의 글은 '없음'으로 — 있다는 사실도 알려주지 않는다.
    if (!sub || sub.user_id !== user.id) return res.status(404).json({ message: 'Submission not found', code: 'not_found' });
    if (sub.status !== 'revision') {
      return res.status(409).json({ message: 'This submission is not waiting for changes.', code: 'not_revisable', status: sub.status });
    }

    if (req.method === 'GET') {
      const out = Object.assign({}, sub);
      delete out.admin_notes;   // 관리자 메모는 제출자에게 내려가지 않는다
      delete out.user_id;
      return res.status(200).json({ submission: out });
    }

    let body = req.body;
    if (!body || typeof body === 'string') {
      try { body = body ? JSON.parse(body) : {}; } catch (_) { body = {}; }
    }
    const parsed = parseArticleFields(body.data || body || {}, user.id);
    if (!parsed.ok) {
      try { console.warn('[article-resubmit] 400 %s user=%s', parsed.code, user.id); } catch (_) {}
      return res.status(400).json(Object.assign({ code: parsed.code, message: parsed.message }, parsed.extra || {}));
    }

    const now = new Date().toISOString();
    const round = (Number(sub.revision_count) || 0) + 1;
    const marker = '[Resubmitted ' + now.slice(0, 16).replace('T', ' ') + ' UTC by submitter · round ' + round + ']';
    /* 2026-12-23 — 아티클 기고 €600: 보완 요청 때 묶인 돈을 풀었으므로(void) 다시 내면 다시 묶어야 한다.
       결제 칸을 '승인 대기' 로 되돌리고, 폼이 응답의 needsAuthorization 을 보고 결제 승인 창을 연다.
       이미 청구(paid)·면제(waived)된 건은 그대로 둔다. */
    const _payReset = (['paid', 'waived', 'authorized'].indexOf(String(sub.payment_status)) === -1)
      ? { payment_status: 'awaiting_authorization', paypal_authorization_id: null, authorized_at: null, authorization_expires_at: null }
      : {};
    const patch = Object.assign({}, parsed.row, _payReset, {
      status: 'pending',
      resubmitted_at: now,
      revision_count: round,
      admin_notes: sub.admin_notes ? sub.admin_notes + '\n\n' + marker : marker,
      updated_at: now,
    });

    const { data: upd, error: uErr } = await supabaseAdmin
      .from('article_submissions').update(patch)
      .eq('id', id).eq('status', 'revision')
      .select('id, status');
    if (uErr) throw uErr;
    if (!upd || !upd.length) {
      return res.status(409).json({ message: 'This submission is not waiting for changes.', code: 'not_revisable' });
    }

    try {
      await sendTextToTelegramSafe('🔁 아티클 기고 재제출 (' + round + '회차)'
        + '\n제목: ' + String(parsed.row.title).slice(0, 80)
        + '\n분량: ' + parsed.measure.count + ' ' + parsed.measure.unit
        + '\nsubmission=' + id);
    } catch (_) { /* 알림 실패는 저장을 막지 않는다 */ }

    return res.status(200).json({ ok: true, status: 'pending', revision_count: round, needsAuthorization: !!_payReset.payment_status });
  } catch (error) {
    console.error('[article-submissions/resubmit] error:', error);
    return res.status(500).json({ message: 'Could not save your changes. Please try again.', code: 'resubmit_failed' });
  }
};
