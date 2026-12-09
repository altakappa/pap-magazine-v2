/**
 * 화보 설명 AI 가 현재 모델에서 실제로 돈다 (2026-12-09 도메니코 "여기 있는 항목들도 최근들어 제대로 채워지지 안헤")
 *
 * 사건: 12/01 claude-sonnet-4-5 은퇴 → claude-sonnet-5-5 로 교체. 새 모델은 assistant prefill('{')
 * 이 든 요청을 400 으로 거절한다. editorialAi 만 prefill 을 썼고, 그래서 12/02 부터 승인된
 * 화보 11편 전부 한국어·이탈리아어 설명과 캡션 (KR)(IT)이 비었다 (로그: "translate-mode failed: Claude 400").
 *
 * 여기서는 fetch 를 "prefill 이 있으면 400" 인 가짜 API 로 바꿔 실제 함수를 돌린다.
 */
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..');
const P = (f) => path.join(ROOT, f);
let pass = 0, fail = 0;
function t(n, c, d) { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n, d || ''); } }

const k = require.resolve(P('api/_lib/aiCreditWatch.js'));
require.cache[k] = { id: k, loaded: true, exports: { reportAiResponse: async () => ({}), reportAiParseFailure: async () => ({}) } };
process.env.ANTHROPIC_API_KEY = 'test-key';

const CALLS = [];
let REPLY = 'Here is the JSON:\n{"kr":"나르키소스 신화에서 출발한 이야기","en":"Inspired by the myth of Narcissus","it":"Ispirata al mito di Narciso","hook":"거울 대신 균열을 찾는 얼굴","moodTag":"아방가르드"}';
global.fetch = async (url, opts) => {
  const body = JSON.parse(opts.body);
  CALLS.push(body);
  const last = body.messages[body.messages.length - 1];
  if (last.role === 'assistant') {
    return { ok: false, status: 400, clone() { return this; }, text: async () => '{"type":"error","error":{"type":"invalid_request_error","message":"prefill not supported"}}', json: async () => ({}) };
  }
  return { ok: true, status: 200, json: async () => ({ stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '...' }, { type: 'text', text: REPLY }] }) };
};

const { generateEditorialDescriptions } = require(P('api/_lib/editorialAi.js'));

(async () => {
  const out = await generateEditorialDescriptions({ title: 'Narcise', artistStatement: 'Inspired by the myth of Narcissus, the story explores identity.', imageUrls: [] });
  t('prefill 없이 보낸다 (마지막 메시지가 user)', CALLS.length >= 1 && CALLS[0].messages[CALLS[0].messages.length - 1].role === 'user');
  t('400 으로 떨어지지 않고 성공 (degraded=false)', out && out.degraded === false, JSON.stringify(out));
  t('한국어 칸이 채워진다', out && /나르키소스/.test(out.kr));
  t('이탈리아어 칸이 채워진다', out && /Narciso/.test(out.it));
  t('훅·무드태그도', out && out.hook && out.moodTag === '아방가르드');
  t('생각 칸이 앞에 와도 글자 칸을 읽는다', out && out.en === 'Inspired by the myth of Narcissus');

  CALLS.length = 0;
  REPLY = '"kr":"가","en":"a","it":"b","hook":"h","moodTag":"m"}';   // 여는 중괄호가 빠진 응답
  const out2 = await generateEditorialDescriptions({ title: 'X', artistStatement: 'An English statement about the shoot.', imageUrls: [] });
  t('여는 중괄호가 빠져 와도 건진다', out2 && out2.kr === '가' && out2.degraded === false, JSON.stringify(out2));

  console.log(`\neditorial-ai-no-prefill: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
