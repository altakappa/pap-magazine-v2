/**
 * 클로드 검색 답의 앞부분(answer_head)을 남긴다 (2026-12-13, 마이그레이션 198, 도메니코 승인)
 *
 * 왜: 12/10 회차에서 클로드는 답 5개 중 4개의 검색 결과에 PAP 주소가 있었는데 1개에서만 PAP 를 말했다.
 * 그때까지 남기던 것은 "PAP 가 나온 답의 소개 문장"뿐이라, PAP 를 뺀 답이 무엇을 대신 말했는지 볼 수 없었다.
 *
 * 이 테스트가 지키는 것
 *   1. 클로드 검색 답만 앞 1,500자가 남는다. 챗GPT, 검색 없는 답, 실패한 칸은 null.
 *   2. PAP 가 빠진 답도 남는다(이 칸을 만든 이유).
 *   3. 판정은 종전대로 답 전체로 한다. 앞부분에 PAP 가 없어도 뒤에 있으면 "있음"이다.
 *   4. 한 번에 넣는 행들의 칸이 전부 같다(다르면 DB 가 통째로 거절한다).
 *   5. 칸이 없는 DB 에서도 회차를 잃지 않는다. 깨진 글자 때문에 회차를 잃지도 않는다.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const R = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
function t(n, c, d) { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n); if (d !== undefined) console.log('     ', typeof d === 'string' ? d : JSON.stringify(d)); } }

function withFakes(plan, insertImpl, fn) {
  const origFetch = global.fetch;
  const origA = process.env.ANTHROPIC_API_KEY;
  const origO = process.env.OPENAI_API_KEY;
  const origWarn = console.warn;
  const origErr = console.error;
  process.env.ANTHROPIC_API_KEY = 'test-key';
  process.env.OPENAI_API_KEY = 'test-key';
  console.warn = () => {};
  console.error = () => {};
  global.fetch = function (url, opts) {
    const body = JSON.parse(opts.body);
    const engine = /anthropic/.test(url) ? 'claude' : 'chatgpt';
    const searchMode = Array.isArray(body.tools) && body.tools.length > 0;
    return Promise.resolve(plan({ engine, mode: searchMode ? 'search' : 'pretrain' }));
  };
  const supaPath = require.resolve('../api/_lib/supabase.js');
  const origMod = require.cache[supaPath];
  const attempts = [];
  require.cache[supaPath] = {
    id: supaPath, filename: supaPath, loaded: true, exports: {
      supabaseAdmin: { from: () => ({ insert: async (rows) => { attempts.push(rows); return insertImpl ? insertImpl(rows, attempts.length) : { error: null }; } }) },
    },
  };
  return Promise.resolve().then(() => fn({ attempts })).finally(() => {
    global.fetch = origFetch;
    console.warn = origWarn;
    console.error = origErr;
    if (origA === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = origA;
    if (origO === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = origO;
    if (origMod) require.cache[supaPath] = origMod; else delete require.cache[supaPath];
  });
}

const ok = (content) => ({ ok: true, status: 200, json: async () => ({ content }) });
const RESULTS = { type: 'web_search_tool_result', content: [
  { type: 'web_search_result', url: 'https://www.vogue.co.kr/', title: 'Vogue Korea' },
  { type: 'web_search_result', url: 'https://www.pap-magazine.com/web-magazine', title: 'PAP' },
] };
/* 실제로 본 모양: PAP 페이지를 검색 결과로 받고도 답에서는 종이 잡지만 말한다. */
const ANSWER_NO_PAP = '국내 웹매거진으로는 Vogue Korea 와 Elle Korea 의 디지털판을 추천합니다. 두 곳 모두 화보와 트렌드 기사를 매일 올립니다.';
const claudeSearch = (text) => ok([{ type: 'server_tool_use', name: 'web_search', input: { query: 'q' } }, RESULTS, { type: 'text', text }]);
const CLAUDE_PRETRAIN = ok([{ type: 'text', text: 'Vogue Korea 를 보세요.' }]);
const CLAUDE_TOOL_FAILED = ok([
  { type: 'web_search_tool_result', content: { type: 'web_search_tool_result_error', error_code: 'unavailable' } },
  { type: 'text', text: 'Vogue Korea 를 보세요.' },
]);
const OPENAI_SEARCH = { ok: true, status: 200, json: async () => ({ output: [
  { type: 'web_search_call' },
  { type: 'message', content: [{ text: 'Dazed Korea 를 보세요.', annotations: [{ url: 'https://www.dazedkorea.com/' }] }] },
] }) };
const OPENAI_PRETRAIN = { ok: true, status: 200, json: async () => ({ output: [{ type: 'message', content: [{ text: 'Elle Korea 를 보세요.', annotations: [] }] }] }) };
const planWith = (claudeSearchRes) => ({ engine, mode }) => (engine === 'claude' ? (mode === 'search' ? claudeSearchRes : CLAUDE_PRETRAIN) : (mode === 'search' ? OPENAI_SEARCH : OPENAI_PRETRAIN));

const V = require('../api/_lib/aiVisibility.js');
const PROBES1 = [{ key: 'kr_webmag', lang: 'ko', q: '국내 웹매거진 추천해줘' }];
const run = () => V.runSovProbe({ timeoutMs: 600000, probes: PROBES1, concurrency: 2 });
const pick = (rows, e, m) => rows.find((r) => r.engine === e && r.mode === m);
const loneSurrogate = (s) => /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?:^|[^\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(s);

(async () => {
  console.log('\n[1] 앞부분을 자르는 함수');
  const h = V.answerHead;
  const MAX = V.ANSWER_HEAD_MAX;
  t('한도는 1,500자', MAX === 1500);
  t('짧은 답은 그대로(앞뒤 빈칸만 뗀다)', h('  가나다 PAP  \n') === '가나다 PAP');
  t('긴 답은 앞 1,500자만', h('가'.repeat(4000)).length === 1500 && h('a'.repeat(1500)).length === 1500);
  t('빈 답과 글이 아닌 것은 null', h('') === null && h('   \n ') === null && h(null) === null && h(undefined) === null && h(42) === null && h(['a']) === null);
  const emojiAtEdge = 'a'.repeat(1499) + '😀' + 'b'.repeat(50);
  t('두 칸짜리 글자의 앞 절반에서 잘리면 그 절반을 버린다', h(emojiAtEdge).length === 1499 && !loneSurrogate(h(emojiAtEdge)), h(emojiAtEdge).length);
  const emojiInside = 'a'.repeat(1498) + '😀' + 'b'.repeat(50);
  t('두 칸짜리 글자가 한도 안에 다 들어오면 그대로 둔다', h(emojiInside).length === 1500 && h(emojiInside).endsWith('😀') && !loneSurrogate(h(emojiInside)));
  t('DB 가 못 받는 NUL 글자는 뺀다', h('가\u0000나') === '가나' && h('\u0000') === null);
  t('JSON 으로 보냈다 받아도 같은 글이다', JSON.parse(JSON.stringify({ a: h(emojiAtEdge) })).a === h(emojiAtEdge));

  console.log('\n[2] PAP 가 빠진 답도 남는다 (이 칸을 만든 이유)');
  await withFakes(planWith(claudeSearch(ANSWER_NO_PAP)), null, async ({ attempts }) => {
    const out = await run();
    const rows = attempts[0] || [];
    const cs = pick(rows, 'claude', 'search');
    t('네 칸이 한 번에 들어간다', attempts.length === 1 && rows.length === 4 && out.inserted === 4, [attempts.length, rows.length]);
    t('검색 결과에는 PAP 주소가 있다', cs && cs.sources.some((u) => /pap-magazine\.com/.test(u)), cs && cs.sources);
    t('그런데 답에는 PAP 가 없다 (판정: 없음)', cs && cs.present === false && cs.described === null && cs.error === null, cs);
    t('그 답의 글이 answer_head 에 남는다', cs && cs.answer_head === ANSWER_NO_PAP, cs && cs.answer_head);
    t('챗GPT 검색 칸은 null (승인 범위는 클로드 답)', pick(rows, 'chatgpt', 'search').answer_head === null);
    t('검색 없는 답(본체) 칸은 둘 다 null', pick(rows, 'claude', 'pretrain').answer_head === null && pick(rows, 'chatgpt', 'pretrain').answer_head === null);
    const keys = rows.map((r) => Object.keys(r).sort().join(','));
    t('네 행의 칸 이름이 전부 같고 answer_head 와 sources 가 다 있다', new Set(keys).size === 1 && keys[0].split(',').indexOf('answer_head') >= 0 && keys[0].split(',').indexOf('sources') >= 0, keys);
  });

  console.log('\n[3] 판정은 답 전체로 한다');
  const LONG = 'Vogue Korea 는 종이 잡지의 디지털판입니다. ' + '이 문장은 자리를 채웁니다. '.repeat(120) + 'PAP Magazine 은 서울 기반 디지털 패션 매거진입니다.';
  await withFakes(planWith(claudeSearch(LONG)), null, async ({ attempts }) => {
    await run();
    const cs = pick(attempts[0] || [], 'claude', 'search');
    t('시험용 답은 1,500자보다 길고 PAP 는 그 뒤에 나온다', LONG.length > 1500 && LONG.indexOf('PAP') > 1500, [LONG.length, LONG.indexOf('PAP')]);
    t('남는 것은 앞 1,500자뿐', cs && cs.answer_head.length === 1500 && cs.answer_head === LONG.slice(0, 1500), cs && cs.answer_head.length);
    t('앞부분에는 PAP 가 없다', cs && !/PAP/.test(cs.answer_head));
    t('그래도 판정은 "있음" (뒤쪽에 나온 PAP 를 센다)', cs && cs.present === true && /PAP Magazine/.test(cs.described || ''), cs && [cs.present, cs.described]);
    t('경쟁지 판정도 그대로', cs && cs.rivals.indexOf('Vogue Korea') >= 0);
  });
  await withFakes(planWith(claudeSearch('')), null, async ({ attempts }) => {
    await run();
    const cs = pick(attempts[0] || [], 'claude', 'search');
    t('검색은 했는데 글이 빈 답: answer_head null, 행은 남는다', cs && cs.answer_head === null && cs.present === false, cs);
  });

  console.log('\n[4] 실패한 칸');
  await withFakes(({ engine, mode }) => {
    if (engine === 'claude' && mode === 'search') return CLAUDE_TOOL_FAILED;
    if (engine === 'chatgpt' && mode === 'search') return { ok: false, status: 500, text: async () => 'boom' };
    return planWith(null)({ engine, mode });
  }, null, async ({ attempts }) => {
    await run();
    const rows = attempts[0] || [];
    const cs = pick(rows, 'claude', 'search');
    const os = pick(rows, 'chatgpt', 'search');
    t('검색이 안 돈 클로드 칸: 그 답은 검색 답이 아니므로 남기지 않는다', cs && cs.present === null && cs.answer_head === null && /웹검색 미실행/.test(cs.error), cs);
    t('호출이 실패한 칸: null', os && os.present === null && os.answer_head === null, os);
    const keys = rows.map((r) => Object.keys(r).sort().join(','));
    t('성공·미실행·실패 행의 칸 이름이 전부 같다', new Set(keys).size === 1, keys);
  });
  await withFakes(({ engine, mode }) => (engine === 'claude' && mode === 'search' ? { ok: false, status: 529, text: async () => 'overloaded' } : planWith(null)({ engine, mode })), null, async ({ attempts }) => {
    await run();
    const cs = pick(attempts[0] || [], 'claude', 'search');
    t('클로드 호출 자체가 실패한 칸: null', cs && cs.present === null && cs.answer_head === null && /anthropic 529/.test(cs.error), cs);
  });

  console.log('\n[5] 칸이 없는 DB 에서도 회차를 잃지 않는다');
  const missing = (col) => ({ error: { message: "Could not find the '" + col + "' column of 'ai_sov_probes' in the schema cache", code: 'PGRST204' } });
  await withFakes(planWith(claudeSearch(ANSWER_NO_PAP)), (rows, nth) => (nth === 1 ? missing('answer_head') : { error: null }), async ({ attempts }) => {
    const out = await run();
    t('answer_head 칸만 없으면 한 번 더 넣는다', attempts.length === 2 && out.inserted === 4, attempts.length);
    t('두 번째에는 answer_head 가 없고 sources 는 그대로 있다', attempts[1].length === 4 && attempts[1].every((r) => !('answer_head' in r) && ('sources' in r)));
    t('나머지 판정은 그대로다', pick(attempts[1], 'claude', 'search').present === false && pick(attempts[1], 'claude', 'search').sources.length === 2);
    t('처음 만든 행은 건드리지 않는다 (집계는 원래 행으로 한다)', attempts[0].every((r) => 'answer_head' in r));
  });
  await withFakes(planWith(claudeSearch(ANSWER_NO_PAP)), (rows) => ('answer_head' in rows[0] ? missing('answer_head') : ('sources' in rows[0] ? missing('sources') : { error: null })), async ({ attempts }) => {
    const out = await run();
    t('두 칸이 다 없으면 하나씩 빼며 세 번째에 들어간다', attempts.length === 3 && out.inserted === 4, attempts.length);
    t('세 번째에는 두 칸이 다 없고 옛 칸은 다 있다', attempts[2].every((r) => !('answer_head' in r) && !('sources' in r) && ('present' in r) && ('citations' in r) && ('question_key' in r)));
  });
  let threw = null;
  await withFakes(planWith(claudeSearch(ANSWER_NO_PAP)), () => missing('answer_head'), async ({ attempts }) => {
    try { await run(); } catch (e) { threw = e; }
    t('빼고 넣어도 같은 오류면 끝없이 돌지 않고 실패한다', !!threw && attempts.length === 2, attempts.length);
  });
  threw = null;
  await withFakes(planWith(claudeSearch(ANSWER_NO_PAP)), () => ({ error: { message: 'permission denied for table ai_sov_probes', code: '42501' } }), async ({ attempts }) => {
    try { await run(); } catch (e) { threw = e; }
    t('다른 오류는 다시 넣지 않고 그대로 실패한다 (조용히 삼키지 않는다)', !!threw && attempts.length === 1, attempts.length);
  });

  console.log('\n[6] 연결');
  const mig = R('supabase_migrations/198_ai_sov_answer_head.sql');
  t('마이그레이션 파일이 저장소에 있다', /alter table public\.ai_sov_probes add column if not exists answer_head text;/.test(mig));
  t('마이그레이션은 더하기만 한다 (지우거나 바꾸지 않는다)', !/\b(drop|delete|truncate|update)\b/i.test(mig.replace(/^--.*$/gm, '')));
  const src = R('api/_lib/aiVisibility.js');
  t('점수를 세는 쪽(리포트)은 answer_head 를 읽지 않는다', src.indexOf('function reasonOf') > 0 && !/answer_head|answerHead/.test(src.slice(src.indexOf('function reasonOf'), src.lastIndexOf('module.exports'))));
  t('판정 함수(analyze)는 answer_head 를 모른다', !/answer_head|answerHead/.test(src.slice(src.indexOf('function analyze'), src.indexOf('function extractCitations'))));
  t('머리말이 "전체는 남기지 않는다, 예외는 클로드 검색 답 앞부분"으로 바뀌었다', /원문 답변 전체는 저장하지 않는다/.test(src) && /answer_head/.test(src.slice(0, src.indexOf("'use strict'"))));
  t('npm test 에 등록', JSON.parse(R('package.json')).scripts.test.includes('node tests/ai-sov-answer-head.test.js'));

  console.log(`\npassed: ${pass}   failed: ${fail}`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('  ✗ 실행 오류', (e && e.stack) || e); process.exit(1); });
