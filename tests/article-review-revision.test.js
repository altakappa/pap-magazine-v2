/**
 * 아티클 기고 심사: 보완 요청 + 정해진 사유 항목 + 같은 건 재제출 (2026-12-08)
 * 도메니코 "홈페이지 아티클 기고시 수정 피드백이나 거절 항목이 필요해" → 둘 다, 기존 글 수정 방식.
 *
 * 핸들러를 스텁 위에서 실제로 돌린다 (article-submission-handler.test.js 와 같은 방식).
 * 1 사유 사전 9개 언어  2 관리자 화면 코드 = 서버 코드  3 review: revision/reject/approve
 * 4 resubmit: 본인·상태·검증(첫 접수와 같은 code)·결제 칸 불가침  5 mine: 화면 언어로 사유 문장
 * 6 메일  7 화면 배선
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const P = (f) => path.join(ROOT, f);
const R = (f) => fs.readFileSync(P(f), 'utf8');

const USER = { id: '11111111-1111-1111-1111-111111111111', email: 'writer@example.com' };
const OTHER = '22222222-2222-2222-2222-222222222222';
const SUB_ID = '33333333-3333-3333-3333-333333333333';
const PREFIX = 'https://example.supabase.co/storage/v1/object/public/submissions/' + USER.id + '/';

process.env.SUPABASE_URL = 'https://example.supabase.co';
process.env.SUPABASE_ANON_KEY = 'x';
process.env.SUPABASE_SERVICE_KEY = 'x';
process.env.JWT_SECRET = 'x';
process.env.ARTICLE_PROMO_AI = 'off';

let pass = 0, fail = 0;
function t(n, c, d) { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n); if (d) console.log('     ', d); } }

function stub(rel, exp) {
  const k = require.resolve(P(rel));
  require.cache[k] = { id: k, loaded: true, exports: exp };
}
// supabase 를 먼저 막는다. 진짜 클라이언트가 뜨면 프로세스가 안 끝난다.
const DB = { sub: null, updates: [], inserts: [], updateResult: null, profile: { email: 'w@example.com', display_name: 'W', language: 'zh', country: 'HK' }, rows: [] };
function chain(table) {
  const c = { _eqs: [] };
  ['select', 'order', 'range', 'in', 'limit', 'neq'].forEach((m) => { c[m] = () => c; });   // limit·neq: 게시 slug 중복 확인(2026-12-23)
  c.eq = (k, v) => { c._eqs.push([k, v]); return c; };
  c.update = (patch) => { DB.updates.push({ table, patch, eqs: c._eqs }); c._isUpdate = true; return c; };
  c.insert = (row) => { DB.inserts.push({ table, row }); c._isInsert = true; return c; };
  c.upsert = (row) => { (DB.upserts = DB.upserts || []).push({ table, row }); c._isUpsert = true; return c; };
  c.maybeSingle = async () => ({ data: DB.sub, error: null });
  c.single = async () => {
    if (c._isInsert) return { data: { id: 'new-article', status: (DB.inserts[DB.inserts.length - 1] || {}).row && DB.inserts[DB.inserts.length - 1].row.status || 'draft' }, error: null };
    if (table === 'profiles') return { data: DB.profile, error: null };
    return { data: DB.sub, error: null };
  };
  c.then = (res, rej) => {
    let out;
    if (c._isUpdate) out = DB.updateResult || { data: [{ id: SUB_ID, status: 'pending' }], error: null };
    else if (table === 'article_submissions') out = { data: DB.rows, error: null };
    else out = { data: [], error: null };
    return Promise.resolve(out).then(res, rej);
  };
  return c;
}
stub('api/_lib/supabase.js', { supabaseAdmin: { from: (tb) => chain(tb) } });

const realTemplates = require(P('api/_lib/email.js')).templates;   // 실제 메일 렌더는 따로 본다
const SENT = [];
const tplRec = {};
['articleSubmissionRevision', 'articleSubmissionRejected', 'articleSubmissionApproved', 'articleSubmissionFee', 'articleSubmissionReceived'].forEach((n) => {
  tplRec[n] = (u, s, l) => { SENT.push({ tpl: n, s, l }); return { subject: '', html: '' }; };
});
stub('api/_lib/email.js', { sendEmail: async () => true, templates: tplRec });
let AUTH_USER = USER;
stub('api/_lib/auth.js', { requireAuth: () => AUTH_USER, requireAdmin: async () => ({ id: 'admin' }) });
stub('api/_lib/cors.js', { handleCors: () => false });
stub('api/_lib/rateLimit.js', { rateLimit: () => false, RATE_LIMITS: { api: {}, upload: {} } });
const TG = [];
stub('api/_lib/telegram.js', { sendTextToTelegramSafe: async (m) => { TG.push(m); return true; } });
/* 2026-12-23 — 수락 시 빠진 한국어·영어 번역. 진짜 AI 는 부르지 않는다. TR.fail 이면 실패를 흉내 낸다. */
const TR = { fail: false, calls: [] };
stub('api/_lib/articleSubmissionTranslate.js', { translateForPublish: async (s) => {
  TR.calls.push(s.body_lang);
  if (TR.fail) throw new Error('translation_unparsed');
  const src = { title: s.title, subtitle: s.subtitle || '', body: s.body };
  const fake = (l) => ({ title: '[' + l + '] ' + s.title, subtitle: '', body: '[' + l + '] ' + s.body });
  return { ko: s.body_lang === 'ko' ? src : fake('ko'), en: s.body_lang === 'en' ? src : fake('en'),
    original: (s.body_lang === 'ko' || s.body_lang === 'en') ? null : Object.assign({ lang: s.body_lang }, src) };
} });

const RR = require(P('api/_lib/articleReviewReasons.js'));
const review = require(P('api/article-submissions/[id]/review.js'));
const resubmit = require(P('api/article-submissions/[id]/resubmit.js'));
const intake = require(P('api/article-submissions/index.js'));
const mine = require(P('api/article-submissions/mine.js'));

function mkRes() {
  const r = { code: 0, body: null };
  r.status = (c) => { r.code = c; return r; };
  r.json = (b) => { r.body = b; return r; };
  return r;
}
async function call(h, req) { const res = mkRes(); await h(Object.assign({ headers: {}, query: {} }, req), res); return res; }
function baseSub(over) {
  return Object.assign({
    id: SUB_ID, user_id: USER.id, status: 'pending', title: 'Old title', subtitle: null, topic: 'fashion',
    category: 'Fashion', body_lang: 'en', body: 'x', fee_type: 'branded', payment_status: 'paid',
    feedback: null, review_reasons: [], revision_count: 0, admin_notes: 'secret note', published_article_id: null,
    cover_url: PREFIX + 'c.jpg', image_urls: [],
  }, over || {});
}
function form(over) {
  return Object.assign({
    title: 'New title', subtitle: 'Sub', topic: 'fashion', bodyLang: 'en',
    body: Array(820).fill('word').join(' '), authorBio: 'Writes from Milan.', authorName: 'A. Writer',
    coverUrl: PREFIX + 'cover.jpg', imageUrls: [PREFIX + 'a.jpg'],
  }, over || {});
}
function reset(sub) { DB.sub = sub; DB.updates = []; DB.inserts = []; DB.upserts = []; DB.updateResult = null; SENT.length = 0; TG.length = 0; AUTH_USER = USER; }
const ALL9 = ['ko', 'en', 'it', 'fr', 'es', 'ja', 'zh', 'ru', 'de'];

(async () => {
  console.log('=== 1. 사유 사전 ===');
  t('사유 9개', RR.CODES.length === 9, String(RR.CODES.length));
  const missing = [];
  RR.CODES.forEach((c) => RR.LANGS.forEach((l) => { if (!String(RR.REASONS[c][l] || '').trim()) missing.push(c + '/' + l); }));
  t('9개 언어가 모두 채워져 있다', missing.length === 0, missing.join(','));
  t('라벨(항목·의견)도 9개 언어', RR.LANGS.every((l) => RR.LABELS[l] && RR.LABELS[l].reasons && RR.LABELS[l].feedback));
  t('모르는 코드·중복은 버리고 정해진 순서로', JSON.stringify(RR.normalizeReasons(['images', 'zzz', 'off_topic', 'images'])) === '["off_topic","images"]');
  t('배열이 아니면 빈 배열', RR.normalizeReasons('off_topic').length === 0 && RR.normalizeReasons(null).length === 0);
  t('모르는 언어는 영어', RR.reasonTexts(['title'], 'xx')[0] === RR.REASONS.title.en);

  console.log('\n=== 2. 관리자 화면 코드 = 서버 코드 ===');
  const ADM = R('frontend/pap-admin.js');
  const block = (ADM.match(/var ART_REVIEW_REASONS = \[([\s\S]*?)\];/) || [])[1] || '';
  const admCodes = (block.match(/\['([a-z_]+)'/g) || []).map((x) => x.slice(2, -1));
  t('관리자 체크박스 코드가 서버 사전과 같다 (순서까지)', JSON.stringify(admCodes) === JSON.stringify(RR.CODES), admCodes.join(','));
  t('보완 요청 버튼과 핸들러', /data-artrevision=/.test(ADM) && /action: 'revision'/.test(ADM));
  t('거절에도 사유를 싣는다', /action: 'reject', feedback: note, reasons: reasons/.test(ADM));
  t('보완 요청 상태 칩', /revision: \['#7c3aed', '보완 요청'\]/.test(ADM));
  t('목록 필터에 보완 요청', /filterArticleSubs\('revision',this\)/.test(R('frontend/admin.html')));
  t('pap-admin.js 캐시버스트 178 이상', Number((R('frontend/admin.html').match(/pap-admin\.js\?v=(\d+)/) || [])[1]) >= 178);

  console.log('\n=== 3. 심사 핸들러 ===');
  reset(baseSub());
  let r = await call(review, { method: 'POST', query: { id: SUB_ID }, body: { action: 'revision', feedback: '  ', reasons: ['nope'] } });
  t('보완 요청: 항목도 의견도 없으면 400', r.code === 400 && r.body.code === 'revision_needs_feedback', r.code + ' ' + JSON.stringify(r.body));
  t('400 이면 아무것도 안 바뀐다', DB.updates.length === 0 && SENT.length === 0);

  reset(baseSub());
  r = await call(review, { method: 'POST', query: { id: SUB_ID }, body: { action: 'revision', feedback: 'Tighten the intro.', reasons: ['structure', 'images', 'bogus'] } });
  const up = DB.updates[0] && DB.updates[0].patch;
  t('보완 요청: 200 + status revision', r.code === 200 && up && up.status === 'revision', JSON.stringify(r.body));
  t('사유는 알려진 코드만 저장', up && JSON.stringify(up.review_reasons) === '["structure","images"]', up && JSON.stringify(up.review_reasons));
  t('의견 저장', up && up.feedback === 'Tighten the intro.');
  t('결제 칸을 건드리지 않는다', up && !('payment_status' in up) && !('fee_type' in up));
  t('보완 요청 메일 (id·사유·회원 언어 zh)', SENT.length === 1 && SENT[0].tpl === 'articleSubmissionRevision'
    && SENT[0].s.id === SUB_ID && SENT[0].s.reasons.length === 2 && SENT[0].l === 'zh', JSON.stringify(SENT));

  reset(baseSub({ status: 'approved', published_article_id: 'a1' }));
  r = await call(review, { method: 'POST', query: { id: SUB_ID }, body: { action: 'revision', feedback: 'x' } });
  t('승인된 건은 보완 요청으로 되돌리지 않는다 (409)', r.code === 409 && r.body.code === 'not_revisable');
  reset(baseSub({ status: 'withdrawn' }));
  r = await call(review, { method: 'POST', query: { id: SUB_ID }, body: { action: 'revision', feedback: 'x' } });
  t('철회된 건도 409', r.code === 409);

  reset(baseSub({ payment_status: 'none', fee_type: 'free' }));
  r = await call(review, { method: 'POST', query: { id: SUB_ID }, body: { action: 'reject', feedback: '', reasons: ['off_topic'] } });
  const rj = DB.updates[0] && DB.updates[0].patch;
  t('거절: 사유 저장 + 거절 메일에 사유', r.code === 200 && rj && JSON.stringify(rj.review_reasons) === '["off_topic"]'
    && SENT[0] && SENT[0].tpl === 'articleSubmissionRejected' && SENT[0].s.reasons[0] === 'off_topic', JSON.stringify(SENT));
  reset(baseSub({ payment_status: 'paid' }));
  r = await call(review, { method: 'POST', query: { id: SUB_ID }, body: { action: 'reject', reasons: ['off_topic'] } });
  t('결제된 건 거절은 여전히 막힌다 (환불 먼저)', r.code === 409 && r.body.code === 'already_settled');

  // 2026-12-23 도메니코 — 모든 아티클 €600: 묶이지도 결제되지도 않은 건은 수락할 수 없다
  reset(baseSub({ fee_type: 'standard', payment_status: 'awaiting_authorization', status: 'pending' }));
  r = await call(review, { method: 'POST', query: { id: SUB_ID }, body: { action: 'approve' } });
  t('€600 결제 승인 전이면 수락 409 fee_unpaid', r.code === 409 && r.body.code === 'fee_unpaid' && !DB.inserts.length, r.code + ' ' + JSON.stringify(r.body));
  reset(baseSub({ fee_type: 'free', payment_status: 'none', status: 'pending' }));
  r = await call(review, { method: 'POST', query: { id: SUB_ID }, body: { action: 'approve' } });
  t('예전 무료 접수분은 약속대로 청구 없이 수락, 초안으로만', r.code === 200 && DB.inserts[0] && DB.inserts[0].row.status === 'draft', r.code + ' ' + JSON.stringify(r.body).slice(0, 120));
  reset(baseSub({ fee_type: 'standard', payment_status: 'waived', status: 'pending', review_reasons: ['title'], revision_count: 1, body_lang: 'ko',
    title: '봄 컬렉션 ㅡ 그리고 여름', body: '첫 문단 — 둘째 문장.\n\n2020–2024 기록' }));
  r = await call(review, { method: 'POST', query: { id: SUB_ID }, body: { action: 'approve' } });
  const ap = DB.updates.find((u) => u.table === 'article_submissions');
  t('승인하면 지난 사유를 비운다', r.code === 200 && ap && Array.isArray(ap.patch.review_reasons) && ap.patch.review_reasons.length === 0, JSON.stringify(ap));
  const _row = (DB.inserts[0] && DB.inserts[0].row) || {};
  t('웹사이트 전용으로 만든다 (web_only)', _row.web_only === true, JSON.stringify(_row).slice(0, 200));
  t('게시될 때 긴 줄표가 빠진다 (제목·본문)', _row.title === '봄 컬렉션, 그리고 여름'
    && String(_row.content).indexOf('—') === -1 && String(_row.content).indexOf('2020-2024') !== -1, _row.title + ' | ' + String(_row.content).slice(0, 120));
  console.log('    (게시 상태: ' + _row.status + ' · slug=' + _row.slug + ')');
  t('한국어 원문은 수락 즉시 게시 (slug · 게시일)', _row.status === 'published' && !!_row.slug && /^\d{4}-\d{2}-\d{2}$/.test(String(_row.published_date)), _row.status + ' ' + _row.slug);
  reset(baseSub({ fee_type: 'standard', payment_status: 'paid', status: 'pending', body_lang: 'ja' }));
  r = await call(review, { method: 'POST', query: { id: SUB_ID }, body: { action: 'approve' } });
  const _rowJa = (DB.inserts[0] && DB.inserts[0].row) || {};
  // 2026-12-23 도메니코 "2번 고쳐줘" — 어떤 언어든 수락하면 바로 게시. 한국어·영어 칸은 번역으로 채운다.
  t('일본어 원문도 수락 즉시 게시', r.code === 200 && _rowJa.status === 'published' && !!_rowJa.slug && _rowJa.web_only === true, r.code + ' ' + _rowJa.status);
  t('한국어 칸·영어 칸이 번역으로 채워진다', /^\[ko\]/.test(_rowJa.title) && /^\[en\]/.test(_rowJa.title_en) && /\[en\]/.test(String(_rowJa.content_en)), _rowJa.title + ' | ' + _rowJa.title_en);
  const _orig = DB.upserts && DB.upserts.find((x) => x.table === 'seo_translations');
  t('일본어 칸에는 기고자 원문이 들어간다', _orig && _orig.row.lang === 'ja' && _orig.row.kind === 'article' && _orig.row.content_id === 'new-article'
    && _orig.row.body.indexOf('[') === -1, JSON.stringify(_orig && _orig.row).slice(0, 160));
  reset(baseSub({ fee_type: 'standard', payment_status: 'authorized', paypal_authorization_id: 'AUTH-1', status: 'pending', body_lang: 'zh' }));
  TR.fail = true;
  r = await call(review, { method: 'POST', query: { id: SUB_ID }, body: { action: 'approve' } });
  TR.fail = false;
  t('번역이 실패하면 청구도 게시도 안 한다 (502, 다시 누르면 됨)', r.code === 502 && r.body.code === 'translation_failed' && !DB.inserts.length
    && !DB.updates.some((x) => x.patch && x.patch.payment_status === 'paid'), r.code + ' ' + JSON.stringify(DB.updates).slice(0, 160));

  console.log('\n=== 4. 재제출 핸들러 ===');
  reset(baseSub({ status: 'revision', user_id: OTHER }));
  r = await call(resubmit, { method: 'GET', query: { id: SUB_ID } });
  t('남의 글은 404 (있다는 것도 알리지 않는다)', r.code === 404);
  reset(baseSub({ status: 'pending' }));
  r = await call(resubmit, { method: 'POST', query: { id: SUB_ID }, body: { data: form() } });
  t('보완 요청 상태가 아니면 409', r.code === 409 && r.body.code === 'not_revisable');
  t('409 면 저장 안 함', DB.updates.length === 0);

  reset(baseSub({ status: 'revision' }));
  r = await call(resubmit, { method: 'GET', query: { id: SUB_ID } });
  t('GET: 내 글을 돌려준다', r.code === 200 && r.body.submission && r.body.submission.title === 'Old title');
  t('GET: 관리자 메모는 내려가지 않는다', r.body.submission && !('admin_notes' in r.body.submission));

  // 첫 접수와 같은 code 인지: 같은 나쁜 입력을 두 경로에 넣는다
  const badCases = [
    ['제목 없음', { title: ' ' }], ['분류 밖', { topic: 'politics' }], ['언어', { bodyLang: 'pt' }],
    ['본문 태그', { body: Array(820).fill('w').join(' ') + ' <b>x</b>' }], ['짧은 본문', { body: 'short' }],
    ['소개 없음', { authorBio: '' }], ['남의 커버', { coverUrl: 'https://evil.example/x.jpg' }],
    ['이미지 10장', { imageUrls: Array(10).fill(PREFIX + 'a.jpg') }], ['인스타 형식', { authorInstagram: 'bad handle!' }], ['인스타 주소', { authorInstagram: 'https://www.instagram.com/balenciaga' }],
    ['웹사이트 스킴', { authorWebsite: 'javascript:alert(1)' }],
  ];
  for (const [name, over] of badCases) {
    reset(baseSub({ status: 'revision' }));
    const a = await call(resubmit, { method: 'POST', query: { id: SUB_ID }, body: { data: form(over) } });
    const b = await call(intake, { method: 'POST', body: { data: Object.assign(form(over), { promoSelfDeclared: false, socialConsent: true, termsAgreed: true }) } });
    t('검증 정합 · ' + name + ' → ' + (a.body && a.body.code), a.code === 400 && b.code === 400 && a.body.code === b.body.code,
      'resubmit=' + (a.body && a.body.code) + ' intake=' + (b.body && b.body.code));
  }

  reset(baseSub({ status: 'revision', revision_count: 1, admin_notes: 'secret note' }));
  r = await call(resubmit, { method: 'POST', query: { id: SUB_ID }, body: { data: form() } });
  const rs = DB.updates[0] || {};
  const pt = rs.patch || {};
  t('재제출: 200 + pending 으로 돌아간다', r.code === 200 && pt.status === 'pending', r.code + ' ' + JSON.stringify(r.body));
  t('회차가 하나 늘고 시각이 찍힌다', pt.revision_count === 2 && typeof pt.resubmitted_at === 'string');
  t('고친 글이 저장된다', pt.title === 'New title' && pt.word_count === 820 && pt.cover_url === PREFIX + 'cover.jpg');
  t('관리자 메모에 재제출 표시를 덧붙인다 (지우지 않는다)', /^secret note\n\n\[Resubmitted .* round 2\]$/.test(pt.admin_notes || ''), pt.admin_notes);
  t('결제·게재료·동의 칸을 건드리지 않는다', ['fee_type', 'payment_status', 'paid_amount', 'paypal_order_id', 'promo_self_declared', 'social_consent', 'terms_agreed', 'user_id']
    .every((k) => !(k in pt)), Object.keys(pt).join(','));
  t('UPDATE 는 status=revision 조건 (두 번 눌러도 한 번만)', rs.eqs && rs.eqs.some((e) => e[0] === 'status' && e[1] === 'revision'));
  t('텔레그램 알림', TG.length === 1 && /재제출 \(2회차\)/.test(TG[0]));

  reset(baseSub({ status: 'revision' }));
  DB.updateResult = { data: [], error: null };
  r = await call(resubmit, { method: 'POST', query: { id: SUB_ID }, body: { data: form() } });
  t('그 사이 상태가 바뀌었으면 409 (조건 UPDATE 가 0행)', r.code === 409, String(r.code));

  console.log('\n=== 5. 내 목록 ===');
  const MN = R('api/article-submissions/mine.js');
  const sel = (MN.match(/\.select\('([^']+)'\)/) || [])[1] || '';
  t('사유·회차를 내려준다', /review_reasons/.test(sel) && /revision_count/.test(sel));
  t('관리자 칸은 여전히 안 내려간다', sel.indexOf('admin_notes') === -1 && sel.indexOf('promo_ai') === -1);
  reset(null);
  DB.rows = [{ id: SUB_ID, status: 'revision', review_reasons: ['images'], published_article_id: null }];
  r = await call(mine, { method: 'GET', query: { lang: 'ja' } });
  t('화면 언어로 사유 문장을 붙인다 (ja)', r.code === 200 && r.body.submissions[0].review_reason_texts[0] === RR.REASONS.images.ja, JSON.stringify(r.body).slice(0, 200));

  console.log('\n=== 6. 메일 ===');
  const rv = realTemplates.articleSubmissionRevision({ name: 'K' }, { id: SUB_ID, title: 'T', feedback: 'a\nb', reasons: ['images'] }, 'de');
  t('보완 요청 메일: 같은 건 수정 폼 링크', rv.html.indexOf('/submission/article?edit=' + SUB_ID) !== -1);
  t('보완 요청 메일: 사유가 회원 언어로', rv.html.indexOf(RR.REASONS.images.de) !== -1);
  t('보완 요청 메일: 의견 줄바꿈', /a<br>b/.test(rv.html));
  const bad = realTemplates.articleSubmissionRevision({ name: 'K' }, { id: '"><script>', title: 'T' }, 'en');
  t('id 가 UUID 가 아니면 링크에 싣지 않는다', bad.html.indexOf('<script>') === -1 && /submission\/article\/status/.test(bad.html));
  t('보완 요청 메일 9개 언어 제목이 다 다르다 (영어 폴백 없음)',
    new Set(ALL9.map((l) => realTemplates.articleSubmissionRevision({}, { title: 'T' }, l).subject)).size === 9);
  const rjm = realTemplates.articleSubmissionRejected({ name: 'K' }, { title: 'T', reasons: ['off_topic'] }, 'fr');
  t('거절 메일에도 사유', rjm.html.indexOf(RR.REASONS.off_topic.fr) !== -1);

  console.log('\n=== 7. 화면 ===');
  const ST = R('frontend/submission-article-status.html');
  t('현황: 보완 요청 상태 칩', /revision:'stRevision'/.test(ST));
  t('현황: 같은 건 수정 링크', /\/submission\/article\?edit=' \+ encodeURIComponent\(s\.id\)/.test(ST));
  t('현황: 화면 언어로 목록을 받는다', /\/api\/article-submissions\/mine\?lang=/.test(ST));
  const keysST = ['stRevision', 'reasonsLabel', 'reviseBtn', 'reviseNote', 'resubmitted'];
  t('현황: 새 문구 9개 언어', ALL9.every((l) => { const line = (ST.match(new RegExp('^' + l + ':\\{.*$', 'm')) || [''])[0]; return keysST.every((k) => line.indexOf(k + ':') !== -1); }));
  const FM = R('frontend/submission-article.html');
  t('폼: 수정 모드 엔드포인트', /\/resubmit'/.test(FM) && /editIdFromUrl\(\)/.test(FM));
  t('폼: 수정 모드는 동의를 다시 묻지 않는다', /if \(!ST\.editId\) \{\s*if \(!\$\('social'\)\.checked\)/.test(FM));
  t('폼: 그대로 둔 이미지는 다시 올리지 않는다', /typeof x !== 'string'/.test(FM));
  const keysFM = ['editBanner', 'btnResubmit', 'okEditTitle', 'okEditBody', 'editLoadFail'];
  t('폼: 새 문구 9개 언어', ALL9.every((l) => { const line = (FM.match(new RegExp('^' + l + ':\\{.*$', 'm')) || [''])[0]; return keysFM.every((k) => line.indexOf(k + ':') !== -1); }));
  const MG = R('supabase_migrations/197_article_review_reasons.sql');
  t('마이그레이션 197: 세 칸을 덧붙이기만', /ADD COLUMN IF NOT EXISTS review_reasons jsonb NOT NULL DEFAULT '\[\]'/.test(MG)
    && /ADD COLUMN IF NOT EXISTS revision_count integer NOT NULL DEFAULT 0/.test(MG)
    && /ADD COLUMN IF NOT EXISTS resubmitted_at timestamptz/.test(MG) && !/DROP|DELETE|UPDATE /i.test(MG));

  console.log(`\npassed: ${pass}   failed: ${fail}`);
  if (fail) { console.log('❌ article-review-revision FAILED'); process.exit(1); }
  console.log('✅ article-review-revision passed');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
