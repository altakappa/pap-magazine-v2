'use strict';
/**
 * 글쓰기는 ChatGPT(OpenAI API)로 (2026-12-29, 도메니코 "글을 쓰는 모든 부분 ... chatgpt에서").
 *
 * 지키는 것
 *  · OPENAI_API_KEY 가 있으면 글쓰기 요청이 OpenAI 로 가고, 답은 호출부가 읽던 Claude 모양으로 돌아온다
 *  · 키가 없거나 WRITER_PROVIDER=anthropic 이면 예전처럼 Claude 한 번만 부른다
 *  · OpenAI 가 실패하거나 빈 답이면 같은 요청을 Claude 로 다시 보낸다 (글이 안 나오는 일은 없다)
 *  · 사진 칸, 도구(구조화 출력) 칸을 OpenAI 모양으로 바꾼다
 *  · 글쓰기 호출부 12곳이 writerFetch 를 쓴다. 번역·심사·분류, 그리고 네이버 초안은 Claude 그대로다
 *
 * Run with `node tests/writer-openai.test.js` (wired into `npm test`).
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const R = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
function t(n, ok, x) { if (ok) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x ? '  — ' + x : '')); } }

const W = require('../api/_lib/writer');
const { claudeText, toolInput } = require('../api/_lib/claudeModel');
const A_URL = 'https://api.anthropic.com/v1/messages';
const O_URL = 'https://api.openai.com/v1/chat/completions';
const saved = { k: process.env.OPENAI_API_KEY, p: process.env.WRITER_PROVIDER, m: process.env.OPENAI_WRITER_MODEL, e: process.env.OPENAI_WRITER_EFFORT };
const quiet = { log: console.log, warn: console.warn };
function mute() { console.warn = () => {}; }
function unmute() { console.warn = quiet.warn; }

function mkFetch(handler) {
  const calls = [];
  const f = async (url, init) => { calls.push({ url, init, body: init && init.body ? JSON.parse(init.body) : null }); return handler(url, init, calls.length); };
  f.calls = calls;
  return f;
}
const J = (obj, status) => new Response(JSON.stringify(obj), { status: status || 200, headers: { 'Content-Type': 'application/json' } });
const claudeAnswer = { content: [{ type: 'text', text: 'CLAUDE' }], stop_reason: 'end_turn' };
const req = (extra) => ({ method: 'POST', headers: { 'x-api-key': 'k' }, body: JSON.stringify(Object.assign({ model: 'claude-sonnet-5-5', max_tokens: 700, system: 'SYS', messages: [{ role: 'user', content: 'hello' }] }, extra || {})) });

(async () => {
  console.log('\n=== 글쓰기는 ChatGPT 로 ===');
  delete process.env.WRITER_PROVIDER; delete process.env.OPENAI_WRITER_MODEL; delete process.env.OPENAI_WRITER_EFFORT;

  /* 1. 키 없음 → Claude 그대로 */
  delete process.env.OPENAI_API_KEY; W._resetForTest();
  let f = mkFetch(() => J(claudeAnswer));
  let r = await W.writerFetch(A_URL, req(), f);
  t('키가 없으면 Claude 한 번만 부른다', f.calls.length === 1 && f.calls[0].url === A_URL && claudeText(await r.json()) === 'CLAUDE');
  t('공급자 판정: 키 없음 = anthropic', W.writerProvider() === 'anthropic');

  /* 2. 키 있음 → OpenAI */
  process.env.OPENAI_API_KEY = 'test-key'; W._resetForTest();
  console.log = () => {};
  f = mkFetch(() => J({ id: 'x', model: 'gpt-6.2-sol', choices: [{ message: { role: 'assistant', content: 'GPT SAYS' }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } }));
  r = await W.writerFetch(A_URL, req(), f);
  console.log = quiet.log;
  let j = await r.json();
  const b = f.calls[0].body;
  t('키가 있으면 OpenAI 로 한 번만 간다', f.calls.length === 1 && f.calls[0].url === O_URL);
  t('모델은 gpt-6.2-sol', b.model === 'gpt-6.2-sol' && W.DEFAULT_WRITER_MODEL === 'gpt-6.2-sol');
  t('system 은 developer 메시지로 간다', b.messages[0].role === 'developer' && b.messages[0].content === 'SYS' && b.messages[1].role === 'user');
  t('출력 상한은 max_completion_tokens 이고 호출부 값보다 넉넉하다', b.max_completion_tokens >= 700 * 2 && b.max_tokens === undefined);
  t('temperature 는 보내지 않는다', !('temperature' in b));
  t('Authorization 헤더로 OpenAI 키를 보낸다 (Claude 키는 안 보낸다)', f.calls[0].init.headers.Authorization === 'Bearer test-key' && !f.calls[0].init.headers['x-api-key']);
  t('답은 Claude 모양으로 돌아온다 (claudeText 가 읽는다)', r.ok && claudeText(j) === 'GPT SAYS' && j.stop_reason === 'end_turn' && j.writer === 'openai');

  /* 3. 잘림 */
  j = W.toClaudeJson({ choices: [{ message: { content: 'cut' }, finish_reason: 'length' }] });
  t('finish_reason=length 는 stop_reason=max_tokens 로 바뀐다', j.stop_reason === 'max_tokens');

  /* 4. 사진 */
  const ob = W.toOpenAiBody({ max_tokens: 100, messages: [{ role: 'user', content: [
    { type: 'text', text: 'look' },
    { type: 'image', source: { type: 'base64', media_type: 'image/webp', data: 'QUJD' } },
    { type: 'image', source: { type: 'url', url: 'https://example.com/a.jpg' } }] }] });
  const c = ob.messages[0].content;
  t('사진 칸을 image_url 로 바꾼다 (base64 는 data URL)', c[0].type === 'text' && c[1].image_url.url === 'data:image/webp;base64,QUJD' && c[2].image_url.url === 'https://example.com/a.jpg');

  /* 5. 도구(구조화 출력). 2026-12-29 실측: gpt-6.2-sol 은 Chat Completions 에서 function tools 를 400 으로 거절한다
        ("function tools conflict with the requested 'reasoning_effort'"). 그래서 도구를 보내지 않고 JSON 으로 받는다. */
  const TOOL = { name: 'save_draft', description: 'd', input_schema: { type: 'object', properties: { title: { type: 'string' } }, required: ['title'] } };
  const tb = W.toOpenAiBody({ max_tokens: 100, system: 'Respond ONLY by calling the `save_draft` tool.', messages: [{ role: 'user', content: 'x' }], tools: [TOOL], tool_choice: { type: 'auto' } });
  t('도구 요청에 function tools 를 보내지 않는다', !('tools' in tb) && !('tool_choice' in tb));
  t('대신 JSON 으로 답하라고 하고 스키마를 지시문에 적는다', tb.response_format && tb.response_format.type === 'json_object'
    && tb.messages[0].role === 'developer' && /save_draft/.test(tb.messages[0].content) && tb.messages[0].content.includes('"required":["title"]')
    && tb.messages[0].content.indexOf('Respond ONLY by calling') < tb.messages[0].content.indexOf('OUTPUT FORMAT'));
  j = W.toClaudeJson({ choices: [{ message: { content: '{"title":"T"}' }, finish_reason: 'stop' }] }, 'save_draft');
  t('JSON 글자 답을 도구 칸으로 싸서 toolInput 이 읽는다', (toolInput(j, 'save_draft') || {}).title === 'T' && j.stop_reason === 'tool_use');
  j = W.toClaudeJson({ choices: [{ message: { content: '```json\n{"title":"F"}\n```' }, finish_reason: 'stop' }] }, 'save_draft');
  t('코드 울타리가 붙어 와도 읽는다', (toolInput(j, 'save_draft') || {}).title === 'F');
  let bad = false; try { W.toClaudeJson({ choices: [{ message: { content: 'sorry, no json' }, finish_reason: 'stop' }] }, 'save_draft'); } catch (_) { bad = true; }
  t('JSON 이 아니면 던진다 (Claude 가 대신 쓴다)', bad);
  let two = false; try { W.toOpenAiBody({ max_tokens: 10, messages: [{ role: 'user', content: 'a' }], tools: [TOOL, { name: 'other', input_schema: {} }], tool_choice: { type: 'auto' } }); } catch (_) { two = true; }
  t('도구가 둘 이상이면 바꾸지 않는다', two);
  /* 도구 요청 전체 흐름: response_format 을 거절하면 빼고 다시, 생각 세기는 끄지 않는다 */
  mute(); console.log = () => {}; W._resetForTest();
  {
    const ff = mkFetch((url, init, n) => n === 1 ? J({ error: { message: 'response_format unsupported' } }, 400) : J({ choices: [{ message: { content: '{"title":"OK"}' }, finish_reason: 'stop' }] }));
    const rr = await W.writerFetch(A_URL, req({ tools: [TOOL], tool_choice: { type: 'auto' } }), ff);
    const jj = await rr.json();
    const rr2 = await W.writerFetch(A_URL, req(), ff);
    t('도구 요청이 OpenAI 로 가고 답이 도구 칸으로 온다', (toolInput(jj, 'save_draft') || {}).title === 'OK' && ff.calls[0].url === O_URL && !('tools' in ff.calls[0].body));
    t('400 이면 response_format 만 빼고 다시 보낸다', ff.calls[0].body.response_format && !('response_format' in ff.calls[1].body) && ff.calls[1].body.reasoning_effort === 'low');
    t('그 400 때문에 생각 세기를 꺼 버리지 않는다', ff.calls[2].body.reasoning_effort === 'low' && rr2.ok);
  }
  console.log = quiet.log; unmute();

  /* 6. 바꿀 수 없는 요청 → 던진다 (writerFetch 가 Claude 로 돌린다) */
  let threw = false; try { W.toOpenAiBody({ max_tokens: 10, messages: [{ role: 'user', content: 'a' }, { role: 'assistant', content: '{' }] }); } catch (_) { threw = true; }
  t('prefill 요청은 바꾸지 않는다', threw);

  /* 7. OpenAI 실패 → Claude 가 대신 */
  mute(); W._resetForTest();
  f = mkFetch((url) => url === O_URL ? J({ error: { message: 'boom' } }, 500) : J(claudeAnswer));
  r = await W.writerFetch(A_URL, req(), f);
  t('OpenAI 가 500 이면 같은 요청을 Claude 로 다시 보낸다', f.calls.length === 2 && f.calls[1].url === A_URL && f.calls[1].body.system === 'SYS' && claudeText(await r.json()) === 'CLAUDE');
  f = mkFetch((url) => url === O_URL ? J({ choices: [{ message: { content: '' }, finish_reason: 'length' }] }) : J(claudeAnswer));
  r = await W.writerFetch(A_URL, req(), f);
  t('OpenAI 가 빈 답이면 Claude 가 대신 쓴다', f.calls.length === 2 && claudeText(await r.json()) === 'CLAUDE');

  /* 8. 생각 세기 거절 → 빼고 다시 */
  W._resetForTest();
  f = mkFetch((url, init, n) => n === 1 ? J({ error: { message: 'unsupported reasoning_effort' } }, 400) : J({ choices: [{ message: { content: 'OK2' }, finish_reason: 'stop' }] }));
  console.log = () => {};
  r = await W.writerFetch(A_URL, req(), f);
  const r2 = await W.writerFetch(A_URL, req(), f);
  console.log = quiet.log; unmute();
  t('reasoning_effort 를 거절하면 빼고 다시 보낸다', f.calls.length === 3 && f.calls[0].body.reasoning_effort === 'low' && !('reasoning_effort' in f.calls[1].body) && claudeText(await r.json()) === 'OK2');
  t('그 뒤로는 처음부터 빼고 보낸다', !('reasoning_effort' in f.calls[2].body) && r2.ok);

  /* 9. 되돌리기 스위치 */
  process.env.WRITER_PROVIDER = 'anthropic'; W._resetForTest();
  f = mkFetch(() => J(claudeAnswer));
  await W.writerFetch(A_URL, req(), f);
  t('WRITER_PROVIDER=anthropic 이면 키가 있어도 Claude 로 간다', f.calls.length === 1 && f.calls[0].url === A_URL);
  delete process.env.WRITER_PROVIDER;

  /* 10. 다른 주소는 건드리지 않는다 */
  f = mkFetch(() => J({ ok: 1 }));
  await W.writerFetch('https://example.com/x', { method: 'GET' }, f);
  t('Claude 주소가 아니면 그대로 fetch 한다', f.calls.length === 1 && f.calls[0].url === 'https://example.com/x');

  /* 11. 호출부 */
  const WRITERS = ['api/_lib/editorialAi.js', 'api/_lib/instagramImport.js', 'api/_lib/socialHook.js', 'api/_lib/digestCopy.js',
    'api/_lib/socialRepurpose.js', 'api/_lib/threadsAutopost.js', 'api/_lib/faqBackfill.js', 'api/_lib/editorialFaqBackfill.js',
    'api/_lib/creatorTheme.js', 'api/admin/article-title-backfill.js',
    'api/admin/article-body-backfill.js', 'api/cron/weekly-news.js'];
  for (const p of WRITERS) {
    const s = R(p);
    t(p + ' 는 writerFetch 로 글을 쓴다', /writerFetch(With\(fetchImpl\))?\((apiUrl|'https:\/\/api\.anthropic\.com\/v1\/messages')/.test(s)
      && !/await fetch\((apiUrl|'https:\/\/api\.anthropic\.com\/v1\/messages')/.test(s));
  }
  /* 글쓰기가 아닌 일은 그대로 Claude: 번역, 투고 심사, 홍보성 판정.
     네이버 블로그 초안도 Claude 다 (2026-12-29 도메니코 "네이버는 클로드가 써도 돼"). */
  for (const p of ['api/_lib/seoTranslateBackfill.js', 'api/admin/submissions/[id]/triage.js', 'api/_lib/articlePromoAi.js', 'api/admin/naver-blog-draft.js']) {
    t(p + ' 는 건드리지 않았다 (Claude 그대로)', !/writerFetch/.test(R(p)));
  }

  /* 배포 관문은 테스트에서 OpenAI 키를 뗀다 (2026-12-29: 키가 있는 빌드에서만 글쓰기 테스트가 OpenAI 길로 돌아 배포가 죽었다) */
  const gate = R('scripts/vercel-build.js');
  t('배포 관문이 테스트 환경에서 OPENAI_API_KEY 와 공급자 스위치를 뗀다',
    /delete testEnv\.OPENAI_API_KEY;/.test(gate) && /delete testEnv\.WRITER_PROVIDER;/.test(gate));

  /* 12. 보도자료 기사는 ChatGPT 가 쓴다 (2026-12-29 도메니코 "웹사이트 보도자료 기사는 챗지피티가 써줘").
        예약 작업이 글쓰기만 /api/admin/gpt-write 로 넘긴다. 이 길은 Claude 로 돌리지 않는다. */
  process.env.OPENAI_API_KEY = 'test-key'; W._resetForTest(); mute();
  f = mkFetch(() => J({ model: 'gpt-6.2-sol', choices: [{ message: { content: '{"title":"A"}' }, finish_reason: 'stop' }], usage: { completion_tokens: 7 } }));
  let out = await W.askChatGpt({ system: 'S', user: 'U', maxTokens: 8000 }, { fetchImpl: f });
  t('askChatGpt 는 OpenAI 만 부르고 글자를 돌려준다', f.calls.length === 1 && f.calls[0].url === O_URL && out.text === '{"title":"A"}' && out.model === 'gpt-6.2-sol');
  f = mkFetch(() => J({ error: { message: 'down' } }, 500));
  let died = false; try { await W.askChatGpt({ user: 'U' }, { fetchImpl: f }); } catch (_) { died = true; }
  t('askChatGpt 는 실패하면 던진다. Claude 를 부르지 않는다', died && f.calls.every((c) => c.url === O_URL));
  delete process.env.OPENAI_API_KEY;
  died = false; try { await W.askChatGpt({ user: 'U' }, { fetchImpl: f }); } catch (_) { died = true; }
  t('키가 없으면 askChatGpt 는 던진다', died);
  unmute();
  const gw = R('api/admin/gpt-write.js');
  t('gpt-write 는 서비스 키 Bearer 로만 열린다', /bearerOk\(auth, secret\)/.test(gw) && /process\.env\.SUPABASE_SERVICE_KEY/.test(gw) && /status\(401\)/.test(gw)
    && /if \(!sameString && !\(await isServiceKey\(presented\)\)\) return res\.status\(401\)/.test(gw));
  /* 문을 실제로 두드려 본다: 키 없음, 엉터리 키, 글자가 같은 키, 글자는 다르지만 Supabase 가 서비스 키라고 확인해 준 키 */
  {
    const handler = require('../api/admin/gpt-write');
    const savedEnv = { s: process.env.SUPABASE_SERVICE_KEY, u: process.env.SUPABASE_URL, k: process.env.OPENAI_API_KEY };
    process.env.SUPABASE_SERVICE_KEY = 'server-key-AAAAAAAAAAAAAAAAAAAA'; process.env.SUPABASE_URL = 'https://proj.supabase.co'; process.env.OPENAI_API_KEY = 'test-key';
    const realFetch = global.fetch; const seen = [];
    global.fetch = async (url, init) => {
      seen.push(String(url));
      if (String(url).includes('/auth/v1/admin/users')) return new Response('{}', { status: init.headers.apikey === 'sb_secret_GOODGOODGOODGOODGOOD' ? 200 : 401 });
      if (String(url) === O_URL) return J({ model: 'gpt-6.2-sol', choices: [{ message: { content: 'WRITTEN' }, finish_reason: 'stop' }], usage: { completion_tokens: 3 } });
      return new Response('nope', { status: 500 });
    };
    const call = async (authz) => {
      const res = { code: 0, body: null, setHeader() {}, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
      await handler({ method: 'POST', headers: authz ? { authorization: authz } : {}, body: { system: 'S', user: 'U' } }, res);
      return res;
    };
    mute(); console.log = () => {};
    const r0 = await call(''); const r1 = await call('Bearer sb_secret_BADBADBADBADBADBADBAD');
    const r2 = await call('Bearer server-key-AAAAAAAAAAAAAAAAAAAA'); const r3 = await call('Bearer sb_secret_GOODGOODGOODGOODGOOD');
    console.log = quiet.log; unmute();
    global.fetch = realFetch;
    for (const [k, v] of [['SUPABASE_SERVICE_KEY', savedEnv.s], ['SUPABASE_URL', savedEnv.u], ['OPENAI_API_KEY', savedEnv.k]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    t('키가 없거나 엉터리면 401, ChatGPT 를 부르지 않는다', r0.code === 401 && r1.code === 401);
    t('서버 키와 글자가 같으면 연다', r2.code === 200 && r2.body.text === 'WRITTEN' && r2.body.writer === 'openai');
    t('글자가 달라도 Supabase 가 서비스 키라고 확인하면 연다 (맥 미니의 sb_secret 키)', r3.code === 200 && r3.body.text === 'WRITTEN');
    t('엉터리 키로는 OpenAI 호출이 한 번도 없었다', seen.filter((u) => u === O_URL).length === 2);
  }
  t('gpt-write 는 Claude 로 돌리지 않는다 (실패는 502)', !/writerFetch|api\.anthropic\.com|ANTHROPIC_API_KEY/.test(gw) && /status\(502\)/.test(gw) && /writer: 'openai'/.test(gw));
  const gs = R('scripts/gpt-write.js');
  t('gpt-write 스크립트는 키를 찍지 않는다', !/console\.(log|error|warn)\([^)]*\bkey\b/.test(gs) && /SUPABASE_SERVICE_ROLE_KEY/.test(gs) && /process\.exit\(2\)/.test(gs));
  const cm = R('CLAUDE.md');
  t('저장소 CLAUDE.md 에 보도자료 글쓰기 규칙이 있다', cm.includes('## 보도자료 기사 글은 ChatGPT 가 쓴다') && cm.includes('node scripts/gpt-write.js --system') && cm.includes('ChatGPT 실패, Claude 가 씀'));

  const pkg = R('package.json');
  t('npm test 에 이 테스트가 묶여 있다', pkg.includes('node tests/writer-openai.test.js'));

  for (const [k, v] of [['OPENAI_API_KEY', saved.k], ['WRITER_PROVIDER', saved.p], ['OPENAI_WRITER_MODEL', saved.m], ['OPENAI_WRITER_EFFORT', saved.e]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  if (fail) process.exit(1);
})().catch((e) => { console.log = quiet.log; console.warn = quiet.warn; console.error(e); process.exit(1); });
