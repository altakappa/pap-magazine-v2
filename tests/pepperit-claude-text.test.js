/**
 * 페퍼릿 수집이 Claude 답을 버리지 않는가 (2026-12-17 목요일 확장)
 *
 * [근거] 12/01~12/17 sync-pepperit 매 회차 6~10건 실패, 사유 전부 '객체를 찾지 못함: (빈칸)'.
 * content[0].text 만 읽어 첫 칸이 생각 칸이면 뒤의 진짜 답을 버렸다.
 * 소스 정규식이 아니라 생성 함수와 핸들러를 스텁 위에서 실제로 돌린다.
 */
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
function t(n, c, d) { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n, d === undefined ? '' : JSON.stringify(d).slice(0, 300)); } }
function stub(rel, exportsObj) {
  const p = require.resolve(path.join(ROOT, rel));
  require.cache[p] = { id: p, filename: p, loaded: true, exports: exportsObj };
}

const ART = JSON.stringify({ title: '제목', body: '본문', category: 'LOOK', tags: ['#Lisa'], slug: 'lisa-look' });
const TXT = (s) => ({ type: 'text', text: s });
const THINK = { type: 'thinking', thinking: '생각 {"title":"가짜"}' };
let reply = {};
process.env.ANTHROPIC_API_KEY = 'test-key-not-real';
process.env.CRON_SECRET = 'test-cron-secret';
global.fetch = async () => ({ ok: true, status: 200, headers: { get: () => 'image/jpeg' }, json: async () => reply, text: async () => '' });

const cronRows = [], inserted = [];
function builder(table) {
  const st = { op: 'select', payload: null, single: false };
  const b = {};
  for (const k of ['select', 'order', 'limit', 'gte', 'lte', 'in', 'eq', 'is', 'not', 'lt']) b[k] = () => b;
  b.single = b.maybeSingle = () => { st.single = true; return b; };
  for (const k of ['insert', 'update', 'upsert']) b[k] = (p) => { st.op = k; st.payload = p; return b; };
  b.then = (res, rej) => Promise.resolve(run()).then(res, rej);
  function run() {
    if (table === 'cron_runs' && st.op === 'insert') { const r = Object.assign({ id: cronRows.length + 1 }, st.payload); cronRows.push(r); return { data: st.single ? r : [r], error: null }; }
    if (table === 'cron_runs' && st.op === 'update') { Object.assign(cronRows[cronRows.length - 1] || {}, st.payload); return { data: null, error: null }; }
    if (table === 'pepperit_articles' && st.op === 'insert') { inserted.push(st.payload); return { data: { id: 'x' + inserted.length, slug: st.payload.slug }, error: null }; }
    return { data: st.single ? null : [], error: null };
  }
  return b;
}
stub('api/_lib/supabase.js', { supabase: null, supabaseAdmin: { from: (tb) => builder(tb), rpc: async () => ({ data: null, error: null }) } });
stub('api/_lib/instagramImport.js', { archiveImagesToStorage: async () => ['https://x/a.jpg'], archiveVideosToStorage: async () => [] });
stub('api/_lib/pingSearch.js', { submitIndexNowPepperit: async () => 'ok', pingWebSub: async () => 'ok', PEPPERIT_SITE: 'https://pepperitmag.com' });
stub('api/_lib/xPost.js', { postPepperitTweet: async () => ({ ok: false }), buildPepperitTweet: () => '', isPepperitConfigured: () => false, isPepperitEnabled: () => false });

const lib = require(path.join(ROOT, 'api/_lib/pepperitImport.js'));
const post = { id: '1', caption: 'c', mediaUrls: [], videoUrls: [] };
async function gen(json) { reply = json; try { return { v: await lib.generatePepperitArticle(post) }; } catch (e) { return { err: e.message }; } }

(async () => {
  console.log('\n[1] 응답 모양별 읽기');
  let r = await gen({ content: [TXT(ART)], stop_reason: 'end_turn' });
  t('글자 칸 하나(종전 모양) → 그대로 된다', r.v && r.v.title === '제목' && r.v.category === 'LOOK' && r.v.tags[0] === 'lisa', r);
  r = await gen({ content: [THINK, TXT(ART)], stop_reason: 'end_turn' });
  t('생각 칸이 먼저 와도 진짜 답을 읽는다(12/01 사고 모양)', r.v && r.v.title === '제목', r);
  r = await gen({ content: [TXT(ART.slice(0, 20)), TXT(ART.slice(20))], stop_reason: 'end_turn' });
  t('글자 칸이 둘로 갈라져도 이어 읽는다', r.v && r.v.slug === 'lisa-look', r);
  r = await gen({ content: [THINK], stop_reason: 'max_tokens' });
  t('생각 칸뿐이면 사유에 stop_reason·칸 종류', /글자 0 · stop_reason=max_tokens · blocks=thinking/.test(r.err || ''), r);
  r = await gen({ content: [], stop_reason: 'end_turn' });
  t('빈 content(경계 0칸)', /blocks=없음/.test(r.err || ''), r);
  r = await gen({});
  t('content 자체가 없어도 사유를 남기고 던진다', /stop_reason=\? · blocks=없음/.test(r.err || ''), r);
  r = await gen({ content: [TXT('  \n ')], stop_reason: 'end_turn' });
  t('공백뿐인 글자는 0으로 친다', /글자 0/.test(r.err || ''), r);

  console.log('\n[2] 핸들러 실제 구동 (진짜 cronGuard)');
  const media = (n) => Array.from({ length: n }, (_, i) => ({ id: 'm' + i, media_type: 'IMAGE', media_url: 'https://x/i.jpg', caption: 'c', permalink: 'p', timestamp: '2026-12-17T00:00:00Z' }));
  process.env.IG_ACCESS_TOKEN = 'test'; process.env.IG_USER_ID = '1';
  const handler = require(path.join(ROOT, 'api/cron/sync-pepperit.js'));
  async function run(claudeReply, n) {
    global.fetch = async (u) => ({ ok: true, status: 200, headers: { get: () => 'image/jpeg' }, arrayBuffer: async () => new ArrayBuffer(4), text: async () => '',
      json: async () => /graph\.facebook/.test(String(u)) ? { business_discovery: { media: { data: media(n) } } } : claudeReply });
    const res = { statusCode: 200, locals: {}, headersSent: false, setHeader() {}, getHeader() {}, end() { return res; } };
    res.status = (c) => { res.statusCode = c; return res; };
    res.json = (b) => { res.body = b; res.headersSent = true; return res; };
    await handler({ method: 'GET', headers: { authorization: 'Bearer test-cron-secret' }, query: {} }, res);
    return { res, row: cronRows[cronRows.length - 1] || {} };
  }
  const err = console.error; console.error = () => {};
  let o = await run({ content: [THINK, TXT(ART)], stop_reason: 'end_turn' }, 3);
  t('생각 칸 모양 3건 → 3건 수집·실패 0', o.res.body.imported === 3 && o.res.body.failed === 0 && inserted.length === 3, o.res.body);
  t('실패 0 이면 note 는 종전 자동요약 그대로', /^자동요약 · imported 3 · skipped_existing 0 · failed 0/.test(o.row.note || ''), o.row.note);
  o = await run({ content: [THINK], stop_reason: 'max_tokens' }, 2);
  t('실패가 있으면 note 에 개수와 사유', /^자동요약 · ⚠️ imported 0 · skipped_existing 0 · failed 2 \[Claude 응답 글자 0 · stop_reason=max_tokens/.test(o.row.note || ''), o.row.note);
  t('HTTP 200·ok=true 는 종전대로', o.res.statusCode === 200 && o.row.ok === true, o.row);
  console.error = err;

  console.log('\n[3] failureNote 경계');
  const f = handler.failureNote;
  t('실패 0·null 은 null', f({ failed: 0 }) === null && f(null) === null);
  t('errors 가 비어도 안 죽는다', /\[사유 없음\]/.test(f({ imported: 0, skipped_existing: 0, failed: 1, errors: [] })));
  const s = f({ imported: 1, skipped_existing: 2, failed: 1, remaining: 4, errors: [{ error: 'bad access_token=EAAB1234567890abcdef ' + 'z'.repeat(500) }] });
  t('토큰은 가리고 길이는 자르고 remaining 은 남긴다', !/EAAB123/.test(s) && s.length < 260 && / · remaining 4$/.test(s), s);

  console.log(`\n결과: ${pass} 통과 / ${fail} 실패`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
