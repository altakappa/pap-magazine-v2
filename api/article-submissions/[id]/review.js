/**
 * POST /api/article-submissions/:id/review — 아티클 기고 심사 (관리자)
 *
 * body: { action, feeType?, feedback?, notes? }
 *   action='set_fee'  — 홍보성 판정. feeType 'free' | 'branded'(€790)
 *   action='approve'  — 승인 → articles 에 **status='draft'** INSERT
 *   action='reject'   — 거절 (+ 제출자에게 보일 feedback, reasons)
 *   action='revision' — 보완 요청 (+ feedback, reasons). 제출자가 같은 건을 고쳐
 *                       /api/article-submissions/:id/resubmit 으로 다시 낸다 (2026-12-08)
 *   reasons = 정해진 사유 코드 배열 (api/_lib/articleReviewReasons.js). 회원 언어로 번역돼 나간다.
 *   action='notes'    — 관리자 메모만
 *
 * ■ 유료 건은 결제 전에 승인되지 않는다
 * 도메니코 결정(2026-11-12): €790 안내는 **심사 후**에 보낸다. 그래서 제출은
 * 무료로 접수되고, 관리자가 branded 로 판정하면 안내 메일이 나가고
 * payment_status='awaiting_authorization' 이 된다. 그 상태에서 승인을 허용하면
 * **게재 후에 €790 을 영영 못 받는다** — 에디토리얼 쪽에서 이미 같은 이유로
 * 같은 게이트를 두고 있다. 그래서 여기서도 결제(또는 면제) 없이는 409 다.
 *
 * ■ 발행은 사람이 한다 (절대 규칙 4)
 * 승인은 `articles` 에 **draft** 를 만드는 데까지다. status='published' 로
 * 바꾸는 코드 경로는 이 파일에 없다. 발행 판단은 도메니코가 한다.
 *
 * ■ 본문은 우리가 안전한 HTML 로 만들어 넣는다
 * `articles.content` 는 공개 상세에서 innerHTML 로 들어간다. 그래서 접수 단계에서
 * 태그를 거부하고(articleSubmission.hasHtmlTag), 여기서 문단마다 <p> 로 감싸며
 * 안쪽 글자를 이스케이프한다(bodyToSafeHtml). 회원이 적은 글자가 마크업으로
 * 해석되는 경로를 아예 없앤다.
 */

const { supabaseAdmin } = require('../../_lib/supabase');
const { requireAdmin } = require('../../_lib/auth');
const { handleCors } = require('../../_lib/cors');
const { rateLimit, RATE_LIMITS } = require('../../_lib/rateLimit');
const A = require('../../_lib/articleSubmission');
const { sendEmail, templates } = require('../../_lib/email');
const { resolveEmailLang } = require('../../_lib/emailLocale');
const { sendTextToTelegramSafe } = require('../../_lib/telegram');
const RR = require('../../_lib/articleReviewReasons');
/* 2026-12-23 도메니코 — 아티클 기고는 무조건 €600. 제출 때 묶고(AUTHORIZE), 수락하면 청구, 거절·보완이면 푼다.
   정산은 에디토리얼과 같은 함수(settleAuthorization)를 테이블만 바꿔 쓴다. */
const { settleSubmissionAuthorization } = require('../../_lib/settleAuthorization');
const { resolveAmount } = require('../../_lib/paypalOrders');
async function _tg(text) { try { await sendTextToTelegramSafe(text); } catch (_) { /* 알림 실패는 무시 */ } }
function _articleFeeCents(sub) { const a = resolveAmount(sub, 'article_fee', null); return a && a.cents ? a.cents : A.ARTICLE_FEE_CENTS; }

/* 홍보성 아티클 게재료 — 에디토리얼 branded 와 같은 €790 (도메니코 2026-11-11
   "게재료가 790유로로 똑같이 적용"). 금액 상수는 submissionPayment 의 값을
   그대로 빌려 쓴다 — 두 벌로 두면 한쪽만 올라간다. */
const { SUBMISSION_FEE_CENTS } = require('../../_lib/submissionPayment');
const BRANDED_FEE_CENTS = SUBMISSION_FEE_CENTS.branded;

const FEE_TYPES = ['free', 'branded'];
const PAID_OK = ['paid', 'waived'];

async function loadProfile(userId) {
  const { data } = await supabaseAdmin
    .from('profiles')
    .select('email, display_name, language, email_language, country')
    .eq('id', userId)
    .single();
  return data || null;
}

module.exports = async function handler(req, res) {
  if (handleCors(req, res)) return;
  if (rateLimit(req, res, RATE_LIMITS.api)) return;
  if (req.method !== 'POST') return res.status(405).json({ message: 'Method not allowed' });

  const admin = await requireAdmin(req, res);
  if (!admin) return;

  const id = req.query && req.query.id;
  if (!id) return res.status(400).json({ message: 'Missing id', code: 'missing_id' });

  let body = req.body;
  if (!body || typeof body === 'string') {
    try { body = body ? JSON.parse(body) : {}; } catch (_) { body = {}; }
  }
  const action = String((body && body.action) || '').trim();

  try {
    const { data: sub, error } = await supabaseAdmin
      .from('article_submissions').select('*').eq('id', id).maybeSingle();
    if (error) throw error;
    if (!sub) return res.status(404).json({ message: 'Submission not found', code: 'not_found' });

    const now = new Date().toISOString();

    // ── 관리자 메모 ──
    if (action === 'notes') {
      const notes = String(body.notes == null ? '' : body.notes).slice(0, 4000);
      const { error: e } = await supabaseAdmin.from('article_submissions')
        .update({ admin_notes: notes, updated_at: now }).eq('id', id);
      if (e) throw e;
      return res.status(200).json({ ok: true, admin_notes: notes });
    }

    // ── 홍보성 판정 ──
    if (action === 'set_fee') {
      const feeType = String(body.feeType || '').trim().toLowerCase();
      if (FEE_TYPES.indexOf(feeType) === -1) {
        return res.status(400).json({ message: 'feeType must be free or branded', code: 'fee_type_invalid' });
      }
      /* 2026-12-29 도메니코 "우리 비용을 전부 유료 600유로로 바꿨어": 홍보성 €790 판정을 더 받지 않는다.
         12/23 부터 아티클 기고는 전부 €600 고정이다. 이 판정이 살아 있으면 관리자 화면의 옛 버튼 하나로
         기고자에게 €790 안내 메일이 나간다. 'free' 로 되돌리는 것만 남긴다(예전 접수분 정리용). */
      if (feeType === 'branded') {
        return res.status(410).json({ message: 'The EUR 790 promotional verdict was retired. Article submissions are a flat EUR 600.', code: 'branded_fee_retired' });
      }
      if (feeType === sub.fee_type) {
        return res.status(200).json({ ok: true, unchanged: true, fee_type: sub.fee_type, payment_status: sub.payment_status });
      }
      // 이미 결제된 건을 free 로 되돌리는 것은 환불 문제다 — 코드로 하지 않는다.
      if (feeType === 'free' && PAID_OK.indexOf(String(sub.payment_status)) !== -1) {
        return res.status(409).json({ message: 'This submission is already settled. Handle the refund first.', code: 'already_settled' });
      }

      const patch = feeType === 'branded'
        ? { fee_type: 'branded', payment_status: 'awaiting_authorization', fee_notified_at: now, updated_at: now }
        : { fee_type: 'free', payment_status: 'none', fee_notified_at: null, updated_at: now };
      const { error: e } = await supabaseAdmin.from('article_submissions').update(patch).eq('id', id);
      if (e) throw e;

      // €790 안내 메일 — ★ await (fire-and-forget 은 서버리스 프리즈로 안 나간다)
      if (feeType === 'branded') {
        try {
          const prof = await loadProfile(sub.user_id);
          if (prof && prof.email) {
            await sendEmail(prof.email, templates.articleSubmissionFee(
              { name: prof.display_name || '' },
              { title: sub.title, feeCents: BRANDED_FEE_CENTS },
              resolveEmailLang(prof)));
          }
        } catch (e2) {
          console.error('[article-review] €790 안내 메일 실패(판정은 저장됨):', (e2 && e2.message) || e2);
        }
        try {
          await sendTextToTelegramSafe('💰 아티클 홍보성 판정 → €790 안내 발송'
            + '\n제목: ' + String(sub.title || '').slice(0, 80) + '\nsubmission=' + id);
        } catch (_) {}
      }
      return res.status(200).json({ ok: true, fee_type: feeType, payment_status: patch.payment_status });
    }

    // ── 거절 ──
    if (action === 'reject') {
      /* 결제가 끝난 건을 코드로 거절하지 않는다 — 환불 대화이기 때문이다.
         €790 판정은 사실상 "내면 싣는다" 는 수락이고, 제출자는 그 말을 믿고
         결제했다. 그걸 뒤집는 결정은 돈을 돌려주는 절차와 함께 사람이 해야
         한다. fee_type 을 free 로 되돌릴 때와 같은 이유, 같은 code 다. */
      if (PAID_OK.indexOf(String(sub.payment_status)) !== -1) {
        return res.status(409).json({
          message: 'This submission is already paid. Handle the refund first, then reject it.',
          code: 'already_settled',
          payment_status: sub.payment_status,
        });
      }
      const feedback = String(body.feedback == null ? '' : body.feedback).slice(0, 4000);
      const reasons = RR.normalizeReasons(body.reasons);
      const { error: e } = await supabaseAdmin.from('article_submissions')
        .update({ status: 'rejected', feedback: feedback || null, review_reasons: reasons, reviewed_by: admin.id, reviewed_at: now, updated_at: now })
        .eq('id', id);
      if (e) throw e;
      // 2026-12-23 — 묶인 €600 을 푼다(청구 없음). 상태 먼저, 돈 나중(에디토리얼과 같은 순서).
      await settleSubmissionAuthorization(supabaseAdmin, sub, 'rejected', _tg, { table: 'article_submissions', cents: _articleFeeCents(sub) });
      try {
        const prof = await loadProfile(sub.user_id);
        if (prof && prof.email) {
          await sendEmail(prof.email, templates.articleSubmissionRejected(
            { name: prof.display_name || '' }, { title: sub.title, feedback, reasons }, resolveEmailLang(prof)));
        }
      } catch (e2) {
        console.error('[article-review] 거절 메일 실패(판정은 저장됨):', (e2 && e2.message) || e2);
      }
      return res.status(200).json({ ok: true, status: 'rejected' });
    }

    // ── 보완 요청 (2026-12-08) ──
    /* 게재 쪽으로 가는 길이다 — 거절이 아니다. 그래서 결제된 건도 막지 않는다
       (고쳐서 다시 내면 그대로 심사한다). 이미 승인돼 기사 초안이 생긴 건,
       철회된 건은 되돌리지 않는다. 무엇을 고칠지 하나도 안 적힌 요청은 받지
       않는다 — 회원이 메일을 받고 할 수 있는 게 없다. */
    if (action === 'revision') {
      if (sub.status === 'approved' || sub.status === 'withdrawn' || sub.published_article_id) {
        return res.status(409).json({ message: 'This submission can no longer be sent back for changes.', code: 'not_revisable', status: sub.status });
      }
      const feedback = String(body.feedback == null ? '' : body.feedback).slice(0, 4000).trim();
      const reasons = RR.normalizeReasons(body.reasons);
      if (!feedback && !reasons.length) {
        return res.status(400).json({ message: 'Tick at least one item or write feedback.', code: 'revision_needs_feedback' });
      }
      const { error: e } = await supabaseAdmin.from('article_submissions')
        .update({ status: 'revision', feedback: feedback || null, review_reasons: reasons, reviewed_by: admin.id, reviewed_at: now, updated_at: now })
        .eq('id', id);
      if (e) throw e;
      // 2026-12-23 — 보완 요청이면 묶인 돈을 푼다. 고쳐서 다시 낼 때 다시 묶는다(에디토리얼과 같은 규칙).
      await settleSubmissionAuthorization(supabaseAdmin, sub, 'revision', _tg, { table: 'article_submissions', cents: _articleFeeCents(sub) });
      try {
        const prof = await loadProfile(sub.user_id);
        if (prof && prof.email) {
          await sendEmail(prof.email, templates.articleSubmissionRevision(
            { name: prof.display_name || '' }, { id: sub.id, title: sub.title, feedback, reasons }, resolveEmailLang(prof)));
        }
      } catch (e2) {
        console.error('[article-review] 보완 요청 메일 실패(상태는 저장됨):', (e2 && e2.message) || e2);
      }
      return res.status(200).json({ ok: true, status: 'revision' });
    }

    // ── 승인 → articles draft ──
    if (action === 'approve') {
      if (sub.published_article_id) {
        return res.status(200).json({ ok: true, unchanged: true, article_id: sub.published_article_id });
      }
      /* 2026-12-23 도메니코 — "600유로를 지불하고 내가 받아들이면 입금이되고 글이 게시되는 구조".
         결제 승인(묶기)이 없으면 수락할 수 없다. 묶여 있으면 **먼저 청구**하고, 청구가 안 되면 수락하지 않는다
         (승인 만료 등) — 돈을 못 받은 채 글이 게시되는 일을 막는다. 예전 무료 접수분(none)도 같은 규칙. */
      const _pay = String(sub.payment_status || '');
      /* 예전(2026-12-23 이전) "무료" 약속으로 접수된 건(fee_type free · payment_status none)은 그 약속대로
         청구 없이 수락하고, 예전처럼 초안으로만 만든다. 바꿀지 말지는 도메니코가 정한다. */
      const _legacyFree = String(sub.fee_type || '') === 'free' && _pay === 'none';
      /* 2026-12-23 도메니코 "2번 고쳐줘" — 어떤 언어로 썼든 수락하면 바로 게시한다.
         사이트 기사는 한국어 칸과 영어 칸이 둘 다 있어야 하므로 빠진 쪽을 **청구 전에** 번역한다.
         번역이 실패하면 청구하지 않고 502 로 돌려준다 → 다시 누르면 된다(묶인 돈은 그대로).
         그래야 "돈을 받았으면 글은 게시돼 있다" 가 늘 참이다. */
      let tr = null, trErr = null;
      if (!_legacyFree) {
        try {
          tr = await require('../../_lib/articleSubmissionTranslate').translateForPublish(sub);
        } catch (te) { trErr = (te && te.message) || String(te); console.error('[article-review] 번역 실패:', trErr); }
        if (!tr) {
          return res.status(502).json({
            message: 'Automatic translation failed, so nothing was charged and nothing was published. Try again in a minute.',
            code: 'translation_failed', detail: String(trErr || '').slice(0, 120),
          });
        }
      }
      if (_legacyFree) {
        /* 청구 없음 */
      } else if (_pay === 'authorized') {
        const st = await settleSubmissionAuthorization(supabaseAdmin, sub, 'approved', _tg, { table: 'article_submissions', cents: _articleFeeCents(sub) });
        if (!st || !st.captured) {
          /* 2026-12-23 — 아티클은 심사 3일(PayPal 이 확실히 지켜 주는 기간). 그걸 넘겨 청구가 실패하면
             묶음을 풀고 '결제 승인 대기' 로 되돌린다 → 기고자 현황 화면에 다시 묶기 버튼이 뜬다. */
          if (st && st.error === 'capture_failed') {
            try {
              const { voidAuthorization } = require('../../_lib/paypalAuthorizations');
              await voidAuthorization(sub.paypal_authorization_id);
              await supabaseAdmin.from('article_submissions').update({
                payment_status: 'awaiting_authorization', paypal_authorization_id: null,
                authorized_at: null, authorization_expires_at: null, authorization_voided_at: now, updated_at: now,
              }).eq('id', sub.id);
              await _tg('⚠️ 아티클 기고 €600 청구 실패 → 묶음 풀고 결제 승인 대기로 되돌림 (기고자가 다시 묶어야 함)\n제목: '
                + String(sub.title || '').slice(0, 80) + '\nsubmission=' + sub.id);
            } catch (ve) { console.error('[article-review] 청구 실패 후 되돌리기 실패:', (ve && ve.message) || ve); }
          }
          return res.status(409).json({
            message: 'Could not charge the €600 fee (the authorization may have expired). Ask the writer to authorize the payment again.',
            code: 'capture_failed', detail: st && (st.error || st.skipped || st.code),
          });
        }
      } else if (PAID_OK.indexOf(_pay) === -1) {
        return res.status(409).json({
          message: 'The €600 fee has not been authorized yet. Approve it after the writer authorizes the payment.',
          code: 'fee_unpaid', payment_status: sub.payment_status,
        });
      }

      const gallery = [sub.cover_url].concat(Array.isArray(sub.image_urls) ? sub.image_urls : []).filter(Boolean);
      /* 2026-12-23 도메니코 "글쓸때 'ㅡ' 이건 빼줘" → 게시될 때 자동으로 뺀다(articleSubmission.stripDashes).
         기고자 원문(article_submissions.body)은 그대로 둔다. */
      /* 한국어 칸 = 한국어(원문 또는 번역), 영어 칸 = 영어(원문 또는 번역). 번역이 없으면 예전처럼 원문을 넣는다. */
      const koSrc = tr ? tr.ko : { title: sub.title, subtitle: sub.subtitle, body: sub.body };
      const cleanTitle = A.stripDashes(koSrc.title).trim();
      const cleanSubtitle = koSrc.subtitle ? A.stripDashes(koSrc.subtitle).trim() : null;
      const safeContent = A.bodyToSafeHtml(A.stripDashes(koSrc.body));
      const enTitle = tr ? A.stripDashes(tr.en.title).trim() : (sub.body_lang === 'en' ? cleanTitle : null);
      const enContent = tr ? A.bodyToSafeHtml(A.stripDashes(tr.en.body)) : (sub.body_lang === 'en' ? safeContent : null);
      /* 2026-12-23 도메니코 — 수락하면 **웹사이트에만** 게시된다(web_only: 홈 캐러셀만 빠지고 목록·상세·검색·사이트맵에 나간다).
         한국어·영어 원문은 바로 published. 다른 언어(일본어·중국어 등) 원문은 사이트의 기준 칸(한국어·영어)에 넣을
         번역이 아직 없으므로 draft 로 만들고 텔레그램으로 알린다(번역 후 도메니코가 발행). */
      const canPublish = !_legacyFree && !!tr;   // 예전 무료 접수분은 예전처럼 초안
      let pubSlug = null;
      if (canPublish) {
        try {
          const { generateAsciiSlug, ensureUniqueSlug } = require('../../_lib/slug');
          pubSlug = await ensureUniqueSlug(supabaseAdmin, 'articles', generateAsciiSlug(cleanTitle, enTitle) || 'article');
        } catch (_) { pubSlug = null; }
      }
      const bylineName = sub.author_name || null;

      const row = {
        title: cleanTitle,
        subtitle: cleanSubtitle,
        category: sub.category,
        // 작성 언어가 영어면 영어 칸에도 같은 본문을 넣는다 — 언어 전환 시
        // 본문이 비어 보이지 않게(상세는 비-한국어 모드에서 content_en 을 본다).
        content: safeContent,
        content_en: enContent,
        title_en: enTitle,
        thumbnail_url: sub.cover_url || null,
        hero_image_url: sub.cover_url || null,
        gallery,
        // credits 는 **배열**로 소비된다(pap-content-article.js: det.credits.map).
        // 객체를 넣으면 렌더러가 조용히 건너뛴다. 바이라인도 배열 원소로 넣는다.
        credits: bylineName
          ? [{ role: 'Words', name: bylineName, instagram: sub.author_instagram || '', website: sub.author_website || '' }]
          : [],
        slug: canPublish ? pubSlug : null,
        published_date: canPublish ? now.slice(0, 10) : null,
        // 2026-12-23 도메니코 — 수락(이 버튼)이 곧 게시다. 도메니코가 직접 누르는 행동이라 '발행은 사람이' 규칙 안이다.
        status: canPublish && pubSlug ? 'published' : 'draft',
        web_only: true,
        source_article_submission_id: sub.id,
        created_by: admin.id,
      };

      const { data: article, error: insErr } = await supabaseAdmin
        .from('articles').insert(row).select('id, status').single();
      if (insErr) {
        console.error('[article-review] articles insert failed:', insErr);
        throw insErr;
      }

      /* 원문이 한국어·영어가 아니면 그 언어 칸에는 기계 번역이 아니라 **기고자 원문**을 넣는다.
         backfill-translations 크론은 이미 있는 (kind, content_id, lang) 을 건너뛰므로 원문이 덮이지 않는다. */
      if (tr && tr.original) {
        try {
          const o = tr.original;
          const { error: stErr } = await supabaseAdmin.from('seo_translations').upsert({
            kind: 'article', content_id: article.id, lang: o.lang,
            title: A.stripDashes(o.title).trim().slice(0, 300),
            description: o.subtitle ? A.stripDashes(o.subtitle).trim().slice(0, 2000) : null,
            body: A.bodyToSafeHtml(A.stripDashes(o.body)),
            updated_at: now,
          }, { onConflict: 'kind,content_id,lang' });
          if (stErr) console.error('[article-review] 원문 언어 칸 저장 실패:', stErr.message);
        } catch (e3) { console.error('[article-review] 원문 언어 칸 저장 실패:', (e3 && e3.message) || e3); }
      }

      const { error: e } = await supabaseAdmin.from('article_submissions')
        .update({
          status: 'approved',
          published_article_id: article.id,
          feedback: String(body.feedback == null ? '' : body.feedback).slice(0, 4000) || null,
          review_reasons: [],   // 보완 요청 때 고른 항목은 승인으로 끝난다
          reviewed_by: admin.id, reviewed_at: now, updated_at: now,
        })
        .eq('id', id);
      if (e) throw e;

      try {
        const prof = await loadProfile(sub.user_id);
        if (prof && prof.email) {
          await sendEmail(prof.email, templates.articleSubmissionApproved(
            { name: prof.display_name || '' }, { title: sub.title, live: article.status === 'published' }, resolveEmailLang(prof)));
        }
      } catch (e2) {
        console.error('[article-review] 승인 메일 실패(승인은 저장됨):', (e2 && e2.message) || e2);
      }
      try {
        await sendTextToTelegramSafe((article.status === 'published'
            ? '✅ 아티클 기고 수락 → ' + (_legacyFree ? '청구 없음(예전 무료 접수분)' : '€600 청구') + ' → 웹사이트 게시 (원문 ' + sub.body_lang + (tr && sub.body_lang !== 'ko' && sub.body_lang !== 'en' ? ', 한국어·영어 자동 번역' : '') + ')'
            : '📝 아티클 기고 수락 → ' + (_legacyFree ? '청구 없음(예전 무료 접수분)' : '€600 청구') + ' → 기사 초안 (발행은 기사 화면에서)')
          + '\n제목: ' + String(cleanTitle || '').slice(0, 80)
          + (article.status === 'published' && pubSlug ? '\nhttps://www.pap-magazine.com/article/' + pubSlug : '')
          + '\narticle=' + article.id
          + '\nsubmission=' + id);
      } catch (_) {}

      return res.status(200).json({ ok: true, status: 'approved', article_id: article.id, article_status: article.status });
    }

    return res.status(400).json({ message: 'Unknown action', code: 'unknown_action' });
  } catch (error) {
    console.error('[article-submissions/review] error:', error);
    // 원문 노출 금지 (.claude/rules/api.md A-3)
    return res.status(500).json({ message: 'Review action failed. Check the server logs.', code: 'review_failed' });
  }
};
