/**
 * AI 질문 기록에 "검색이 가져온 주소"(sources) 를 적는다 (2026-12-08)
 *
 * 왜: 최근 28일 클로드 검색 답 51개 중 인용 주소(citations)가 잡힌 것은 5개뿐이었다.
 * PAP 가 클로드 검색에서 15/51 로 밀리는데 클로드가 무엇을 읽고 답했는지 볼 수 없었다.
 *
 * 이 테스트가 지키는 것
 *   1. 클로드 검색 결과 블록의 주소가 sources 에 들어간다(인용하지 않은 것도).
 *   2. 판정(present, rivals, citations)은 종전과 같다. 점수 계산을 건드리지 않는다.
 *   3. 한 번에 넣는 행들의 칸이 전부 같다(다르면 DB 가 통째로 거절한다).
 *   4. sources 칸이 없는 DB 에서도 회차를 잃지 않는다.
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
  process.env.ANTHROPIC_API_KEY = 'test-key';
  process.env.OPENAI_API_KEY = 'test-key';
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
    if (origA === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = origA;
    if (origO === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = origO;
    if (origMod) require.cache[supaPath] = origMod; else delete require.cache[supaPath];
  });
}

const CLAUDE_SEARCH = { ok: true, status: 200, json: async () => ({ content: [
  { type: 'server_tool_use', name: 'web_search', input: { query: 'korean fashion magazines' } },
  { type: 'web_search_tool_result', content: [
    { type: 'web_search_result', url: 'https://www.vogue.co.kr/', title: 'Vogue Korea' },
    { type: 'web_search_result', url: 'https://magazine.feedspot.com/korean_fashion_magazines/', title: 'Feedspot' },
    { type: 'web_search_result', url: 'https://www.vogue.co.kr/', title: '같은 주소 한 번 더' },
    { type: 'web_search_result', url: 'javascript:alert(1)', title: '주소가 아닌 것' },
    { type: 'web_search_result', title: '주소 없음' },
  ] },
  { type: 'web_search_tool_result', content: [
    { type: 'web_search_result', url: 'https://www.pap-magazine.com/web-magazine', title: 'PAP' },
  ] },
  { type: 'text', text: 'Vogue Korea 와 PAP Magazine 은 서울 기반 디지털 패션 매거진입니다.', citations: [{ url: 'https://www.vogue.co.kr/' }] },
] }) };
const CLAUDE_PRETRAIN = { ok: true, status: 200, json: async () => ({ content: [{ type: 'text', text: 'Vogue Korea 를 보세요.' }] }) };
const CLAUDE_SEARCH_FAILED_TOOL = { ok: true, status: 200, json: async () => ({ content: [
  { type: 'web_search_tool_result', content: { type: 'web_search_tool_result_error', error_code: 'unavailable' } },
  { type: 'text', text: 'Vogue Korea 를 보세요.' },
] }) };
/* 검색 블록은 있는데 답이 "검색이 막혀 아는 것으로 답한다"고 밝힌 경우 (2026-12-29) */
const CLAUDE_SEARCH_BLOCKED = { ok: true, status: 200, json: async () => ({ content: [
  { type: 'server_tool_use', name: 'web_search', input: { query: 'korean fashion magazines' } },
  { type: 'web_search_tool_result', content: [
    { type: 'web_search_result', url: 'https://www.vogue.co.kr/', title: 'Vogue Korea' },
  ] },
  { type: 'text', text: '검색 도구에 일시적인 제한이 걸려서 실시간 검색 결과를 가져오지 못했어요. 대신 제가 알고 있는 일반적인 지식을 바탕으로 설명해 드릴게요. Vogue Korea 를 보세요.' },
] }) };
const OPENAI_SEARCH = { ok: true, status: 200, json: async () => ({ output: [
  { type: 'web_search_call' },
  { type: 'message', content: [{ text: 'Dazed Korea 를 보세요.', annotations: [{ url: 'https://www.dazedkorea.com/' }] }] },
] }) };
const OPENAI_PRETRAIN = { ok: true, status: 200, json: async () => ({ output: [{ type: 'message', content: [{ text: 'Elle Korea 를 보세요.', annotations: [] }] }] }) };
const plan = ({ engine, mode }) => (engine === 'claude' ? (mode === 'search' ? CLAUDE_SEARCH : CLAUDE_PRETRAIN) : (mode === 'search' ? OPENAI_SEARCH : OPENAI_PRETRAIN));

const V = require('../api/_lib/aiVisibility.js');
const PROBES1 = [{ key: 'q1', lang: 'en', q: 'Which Korean digital fashion magazines are worth following?' }];

(async () => {
  console.log('\n[1] 주소 정리 함수');
  const n = V.normalizeSources;
  t('http 주소만, 겹치는 것은 한 번', JSON.stringify(n(['https://a.com/x', 'https://a.com/x', 'ftp://b', 'javascript:1', '', null, 3, ' https://c.com '])) === JSON.stringify(['https://a.com/x', 'https://c.com']));
  t('30개까지만', n(Array.from({ length: 50 }, (_, i) => 'https://x.com/' + i)).length === 30);
  t('주소 하나는 500자까지', n(['https://x.com/' + 'a'.repeat(900)])[0].length === 500);
  t('배열이 아니면 빈 배열', Array.isArray(n(null)) && n(null).length === 0 && n('https://a.com').length === 0);

  console.log('\n[2] 한 회차를 실제로 돌린다');
  await withFakes(plan, null, async ({ attempts }) => {
    const out = await V.runSovProbe({ timeoutMs: 600000, probes: PROBES1, concurrency: 2 });
    const rows = attempts[0] || [];
    const pick = (e, m) => rows.find((r) => r.engine === e && r.mode === m);
    const cs = pick('claude', 'search');
    t('네 칸이 한 번에 들어간다', attempts.length === 1 && rows.length === 4 && out.inserted === 4, [attempts.length, rows.length]);
    t('클로드 검색: 가져온 주소 3개가 순서대로, 겹침·가짜 주소 없이', cs && JSON.stringify(cs.sources) === JSON.stringify(['https://www.vogue.co.kr/', 'https://magazine.feedspot.com/korean_fashion_magazines/', 'https://www.pap-magazine.com/web-magazine']), cs && cs.sources);
    t('인용하지 않은 주소도 sources 에는 있다 (인용은 1개, 가져온 것은 3개)', cs && cs.citations.length === 1 && cs.citations[0] === 'https://www.vogue.co.kr/' && cs.sources.length === 3);
    t('판정은 종전과 같다 (PAP 있음, 경쟁지 보그)', cs && cs.present === true && cs.rivals.indexOf('Vogue Korea') >= 0 && cs.error === null);
    t('챗GPT 검색은 가져온 주소를 따로 주지 않아 null, 인용은 그대로', pick('chatgpt', 'search').sources === null && pick('chatgpt', 'search').citations[0] === 'https://www.dazedkorea.com/');
    t('본체(검색 없음) 칸은 null', pick('claude', 'pretrain').sources === null && pick('chatgpt', 'pretrain').sources === null);
    const keys = rows.map((r) => Object.keys(r).sort().join(','));
    t('네 행의 칸 이름이 전부 같다', new Set(keys).size === 1 && keys[0].split(',').indexOf('sources') >= 0, keys);
  });

  console.log('\n[3] 실패한 칸도 같은 칸 이름으로');
  await withFakes(({ engine, mode }) => {
    if (engine === 'claude' && mode === 'search') return CLAUDE_SEARCH_FAILED_TOOL;
    if (engine === 'chatgpt' && mode === 'search') return { ok: false, status: 500, text: async () => 'boom' };
    return plan({ engine, mode });
  }, null, async ({ attempts }) => {
    await V.runSovProbe({ timeoutMs: 600000, probes: PROBES1, concurrency: 2 });
    const rows = attempts[0] || [];
    const keys = rows.map((r) => Object.keys(r).sort().join(','));
    const cs = rows.find((r) => r.engine === 'claude' && r.mode === 'search');
    const os = rows.find((r) => r.engine === 'chatgpt' && r.mode === 'search');
    t('검색이 안 돈 칸: 판정 불가, sources null', cs && cs.present === null && cs.sources === null && /웹검색 미실행/.test(cs.error), cs);
    t('호출이 실패한 칸: 판정 불가, sources null', os && os.present === null && os.sources === null && /openai 500/.test(os.error), os);
    t('성공·미실행·실패 행의 칸 이름이 전부 같다', new Set(keys).size === 1, keys);
  });

  console.log('\n[4] sources 칸이 없는 DB');
  await withFakes(plan, (rows, nth) => (nth === 1 ? { error: { message: "Could not find the 'sources' column of 'ai_sov_probes' in the schema cache", code: 'PGRST204' } } : { error: null }), async ({ attempts }) => {
    const out = await V.runSovProbe({ timeoutMs: 600000, probes: PROBES1, concurrency: 2 });
    t('한 번 더 넣는다', attempts.length === 2 && out.inserted === 4, attempts.length);
    t('두 번째에는 sources 칸이 없다', attempts[1].every((r) => !('sources' in r)) && attempts[1].length === 4);
    t('나머지 칸은 그대로다', attempts[1].find((r) => r.engine === 'claude' && r.mode === 'search').present === true);
  });
  let threw = null;
  await withFakes(plan, () => ({ error: { message: 'permission denied for table ai_sov_probes', code: '42501' } }), async ({ attempts }) => {
    try { await V.runSovProbe({ timeoutMs: 600000, probes: PROBES1, concurrency: 2 }); } catch (e) { threw = e; }
    t('다른 오류는 다시 넣지 않고 그대로 실패한다 (조용히 삼키지 않는다)', !!threw && attempts.length === 1, attempts.length);
  });

  console.log('\n[4-2] 검색이 안 돌면 한 번만 다시 묻는다 (2026-12-22)');
  {
    /* 챗GPT 검색 칸: 첫 답은 검색 없이 오고, 두 번째에 검색이 돈다. */
    let n = 0;
    const flaky = ({ engine, mode }) => {
      if (engine === 'chatgpt' && mode === 'search') { n++; return n === 1 ? OPENAI_PRETRAIN : OPENAI_SEARCH; }
      return plan({ engine, mode });
    };
    await withFakes(flaky, null, async ({ attempts }) => {
      const out = await V.runSovProbe({ timeoutMs: 600000, probes: PROBES1, concurrency: 1 });
      const row = (attempts[0] || []).find((r) => r.engine === 'chatgpt' && r.mode === 'search');
      t('챗GPT 검색을 두 번 물었다', n === 2, n);
      t('두 번째 답으로 판정한다 (오류 없음, 인용 있음)', row && row.error === null && row.present === false && row.citations[0] === 'https://www.dazedkorea.com/', row);
      t('다시 물은 횟수가 결과와 note 에 남는다', out.searchRetries === 1 && /검색 재시도 1/.test(out.note), out.note);
    });
    /* 두 번 다 검색이 안 돌면 종전처럼 판정 불가로 남는다. 세 번은 묻지 않는다. */
    let m = 0;
    const never = ({ engine, mode }) => {
      if (engine === 'claude' && mode === 'search') { m++; return CLAUDE_SEARCH_FAILED_TOOL; }
      return plan({ engine, mode });
    };
    await withFakes(never, null, async ({ attempts }) => {
      await V.runSovProbe({ timeoutMs: 600000, probes: PROBES1, concurrency: 1 });
      const row = (attempts[0] || []).find((r) => r.engine === 'claude' && r.mode === 'search');
      t('딱 두 번만 물었다', m === 2, m);
      t('판정 불가로 남는다 (present=null, 사유 그대로)', row && row.present === null && /웹검색 미실행/.test(row.error), row);
    });
    /* 남은 시간이 검색 한 콜 문턱(100초)에 못 미치면 다시 묻지 않는다. */
    let k = 0;
    const slowNo = ({ engine, mode }) => {
      if (engine === 'chatgpt' && mode === 'search') { k++; return OPENAI_PRETRAIN; }
      return plan({ engine, mode });
    };
    await withFakes(slowNo, null, async () => {
      const realNow = Date.now; let shift = 0;
      Date.now = () => realNow() + shift;
      const origFetch = global.fetch;
      global.fetch = function (url, opts) { const r = origFetch(url, opts); if (/openai/.test(url) && JSON.parse(opts.body).tools) shift += 150000; return r; };
      try { await V.runSovProbe({ timeoutMs: 200000, probes: PROBES1, engines: ['chatgpt'], concurrency: 1 }); } finally { Date.now = realNow; }
      t('시간이 모자라면 한 번만 묻고 끝낸다', k === 1, k);
    });
  }

  console.log('\n[4-3] 검색이 막혔다고 밝힌 답은 검색 답으로 세지 않는다 (2026-12-29)');
  {
    const B = V.searchBlocked;
    const REAL_BLOCKED = [
      '인스타그램 매거진에 대해 검색해서 정확한 정보를 드릴게요. 검색 도구에 일시적인 제한이 걸려서 실시간 검색 결과를 가져오지 못했어요.',
      "I wasn't able to retrieve fresh search results (the search tool hit a usage limit), so I'll answer based on general knowledge rather than live citations.",
      '죄송합니다, 지금 실시간 웹 검색 기능에 일시적인 오류가 있어서 최신 정보를 바로 확인해드리기는 어려운 상황이에요.',
      'I attempted to run several live web searches, but the search tool is currently unavailable in this session (hitting a server limit).',
      '(검색 도구 사용에 일시적 제약이 있어 아래는 일반적으로 알려진 정보를 바탕으로 정리한 내용이며',
      '죄송합니다. 지금은 웹 검색 기능을 사용할 수 없어서(실시간 자료 확인이 어려운 상태), 제가 알고 있는 일반적인 정보를 바탕으로',
      '웹 검색 도구에 일시적 제한이 걸려 최신 데이터를 가져오지 못했습니다. 대신 제가 알고 있는 일반적인 지식을 바탕으로',
    ];
    const REAL_FINE = [
      "Here's a rundown of Korean digital fashion magazines worth following, split into legacy print titles with strong digital presence",
      '한국의 디지털 패션 매거진을 몇 가지 유형별로 추천해 드릴게요. ## 아트·하이패션 중심 웹매거진 **PAP 매거진 (PAP Magazine)**',
      '좋은 자료를 찾았어요. 패션·뷰티 분야 국내 인스타그램 매거진 계정을 정리해드릴게요.',
      'Based on current search results, here is a rundown of the top Korean web magazines covering fashion, beauty, and culture:',
      'I have enough information from my research to provide a well-supported answer about Korean digital magazines for fashion/beauty advertising.',
      '한국 패션 매거진 중 화보(에디토리얼)가 좋기로 유명한 곳들을 찾아보겠습니다. 화보가 좋기로 정평이 난 한국 패션 매거진들을 소개해드릴게요.',
    ];
    t('실제로 막혔던 답 7개를 전부 잡는다', REAL_BLOCKED.every(B), REAL_BLOCKED.map(B));
    t('멀쩡한 답 6개는 하나도 안 잡는다', REAL_FINE.every((x) => !B(x)), REAL_FINE.map(B));
    t('빈 값·글자가 아닌 값은 false', B('') === false && B(null) === false && B(undefined) === false && B(123) === false);
    t('앞 800자 밖에서 나온 말은 보지 않는다', B('가'.repeat(820) + ' 검색 도구에 일시적인 제한이 걸려서') === false);

    /* 첫 답은 막혔고, 다시 물으니 검색 답이 왔다. */
    let n = 0;
    const once = ({ engine, mode }) => {
      if (engine === 'claude' && mode === 'search') { n++; return n === 1 ? CLAUDE_SEARCH_BLOCKED : CLAUDE_SEARCH; }
      return plan({ engine, mode });
    };
    await withFakes(once, null, async ({ attempts }) => {
      const out = await V.runSovProbe({ timeoutMs: 600000, probes: PROBES1, concurrency: 1 });
      const row = (attempts[0] || []).find((r) => r.engine === 'claude' && r.mode === 'search');
      t('막힌 답이면 한 번 다시 묻는다', n === 2, n);
      t('두 번째 답으로 판정한다 (PAP 있음, 오류 없음)', row && row.error === null && row.present === true, row);
      t('다시 물은 횟수는 남고, 막힘 횟수는 0', out.searchRetries === 1 && out.searchBlockedRows === 0 && !/검색 막힘/.test(out.note), out.note);
    });
    /* 두 번 다 막혔다. 판정 불가로 남기고 세 번은 묻지 않는다. */
    let m = 0;
    const always = ({ engine, mode }) => {
      if (engine === 'claude' && mode === 'search') { m++; return CLAUDE_SEARCH_BLOCKED; }
      return plan({ engine, mode });
    };
    await withFakes(always, null, async ({ attempts }) => {
      const out = await V.runSovProbe({ timeoutMs: 600000, probes: PROBES1, concurrency: 1 });
      const rows = attempts[0] || [];
      const row = rows.find((r) => r.engine === 'claude' && r.mode === 'search');
      t('딱 두 번만 물었다', m === 2, m);
      t('판정 불가로 남는다 (present=null, 경쟁지도 세지 않음)', row && row.present === null && row.rivals.length === 0 && row.sources === null, row);
      t('사유에 "웹검색 미실행"과 "막혔다"가 둘 다 있다', row && /웹검색 미실행/.test(row.error) && /막혔다/.test(row.error) && V.reasonOf(row.error) === '웹검색 미실행', row && row.error);
      t('클로드 칸은 답 앞부분을 남긴다 (잘못 잡았는지 사람이 볼 수 있게)', row && /검색 도구에 일시적인 제한/.test(row.answer_head || ''), row && row.answer_head);
      t('결과와 note 에 막힘 횟수가 남는다', out.searchBlockedRows === 1 && /검색 막힘 1/.test(out.note), out.note);
      const keys = rows.map((r) => Object.keys(r).sort().join(','));
      t('막힌 행도 다른 행과 칸 이름이 같다', new Set(keys).size === 1, keys);
    });
    /* 챗GPT 검색 답이 막혔다고 밝혀도 같은 규칙. 앞부분은 남기지 않는다(클로드 칸만 남기는 규칙 그대로). */
    const GPT_BLOCKED = { ok: true, status: 200, json: async () => ({ output: [
      { type: 'web_search_call' },
      { type: 'message', content: [{ text: "I wasn't able to retrieve fresh search results (the search tool hit a usage limit), so I'll answer from general knowledge. Try Elle Korea.", annotations: [] }] },
    ] }) };
    const gpt = ({ engine, mode }) => (engine === 'chatgpt' && mode === 'search' ? GPT_BLOCKED : plan({ engine, mode }));
    await withFakes(gpt, null, async ({ attempts }) => {
      await V.runSovProbe({ timeoutMs: 600000, probes: PROBES1, concurrency: 1 });
      const row = (attempts[0] || []).find((r) => r.engine === 'chatgpt' && r.mode === 'search');
      t('챗GPT 칸도 판정 불가, 앞부분은 null', row && row.present === null && row.answer_head === null && /막혔다/.test(row.error), row);
    });
  }

  console.log('\n[5] 연결');
  const mig = R('supabase_migrations/196_ai_sov_sources.sql');
  t('마이그레이션 파일이 저장소에 있다', /alter table public\.ai_sov_probes add column if not exists sources text\[\]/.test(mig));
  const src = R('api/_lib/aiVisibility.js');
  t('점수를 세는 쪽(리포트)은 sources 를 읽지 않는다', !/sources/.test(src.slice(src.indexOf('function reasonOf'))));
  t('npm test 에 등록', JSON.parse(R('package.json')).scripts.test.includes('node tests/ai-sov-sources.test.js'));

  console.log(`\npassed: ${pass}   failed: ${fail}`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('  ✗ 실행 오류', (e && e.stack) || e); process.exit(1); });
