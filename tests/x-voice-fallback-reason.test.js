/**
 * X 글이 기계식으로 나간 사유가 남는가 (2026-12-24 목요일 확장)
 *
 * [근거] 12/02~12/23 X 본문 99건 중 96건이 폴백(11월까지 8%)인데 사유가 어디에도 없었다.
 * 가짜 응답으로 buildThreadsParityTweet 를 실제로 돌린다. 나가는 글이 종전과 같은지도 본다.
 */
'use strict';
let pass = 0, fail = 0;
function t(n, c, d) { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n, d === undefined ? '' : JSON.stringify(d).slice(0, 400)); } }
process.env.ANTHROPIC_API_KEY = 'test-key-not-real';
const { buildThreadsParityTweet } = require('../api/_lib/xPost');
const { voiceNote } = require('../api/_lib/postTally');

const ART = { title: '현진의 연말', url: 'https://www.pap-magazine.com/article/x', tags: ['hyunjin', 'dior'], body: '<p>현진이 캠페인 화보를 공개했다. 이번 시즌 룩이다.</p>', category: 'news' };
const FALLBACK = '현진의 연말\n\n현진이 캠페인 화보를 공개했다.\n\n#HYUNJIN #DIOR #PAPMAGAZINE';
const TXT = (o) => ({ type: 'text', text: typeof o === 'string' ? o : JSON.stringify(o) });
const THINK = { type: 'thinking', thinking: '비밀생각' };
let calls = 0, sent = [];
const reply = (json, status) => { global.fetch = async (u, o) => { calls++; sent.push(o.body); return { ok: !status, status: status || 200, json: async () => json }; }; };
async function run(json, status, art) { calls = 0; sent = []; reply(json, status); return buildThreadsParityTweet(art || ART); }

(async () => {
  let g = await run({ content: [TXT({ text: '현진의 연말 향\n소바쥬를 골랐다.' })], stop_reason: 'end_turn' });
  t('AI 성공 → 글 그대로, fallback 없음', g.body === '현진의 연말 향\n소바쥬를 골랐다.\n\n#PAPMAGAZINE' && !g.fallback && calls === 1, g);
  t('사유 통은 모델에 보내지 않는다', !/_trace/.test(sent.join('')), sent);
  t('입력 객체를 바꾸지 않는다', !('_trace' in ART));

  g = await run({ content: [THINK], stop_reason: 'max_tokens', usage: { output_tokens: 700 } });
  t('생각만 하다 상한 → stop·칸·토큰', g.fallback === 'JSON없음 stop=max_tokens 칸=thinking 토큰=700 글자=0 / JSON없음 stop=max_tokens 칸=thinking 토큰=700 글자=0', g.fallback);
  t('나가는 폴백 글은 종전과 같다', g.body === FALLBACK, g.body);
  t('모델의 생각은 사유에 안 샌다', !/비밀생각/.test(JSON.stringify(g)));

  g = await run({ content: [TXT('{"text": 깨짐}')], stop_reason: 'end_turn' });
  t('깨진 JSON', /^JSON깨짐 stop=end_turn 칸=text/.test(g.fallback), g.fallback);
  g = await run({ content: [TXT({ text: ' ' })] });
  t('빈 글', /^빈글 stop=\?/.test(g.fallback), g.fallback);
  g = await run({}, 0);
  t('content 가 없어도 안 죽는다', /칸=없음/.test(g.fallback), g.fallback);
  g = await run({}, 529);
  t('HTTP 오류는 상태코드', g.fallback === 'HTTP 529 / HTTP 529', g.fallback);
  global.fetch = async () => { throw Object.assign(new Error('sk-secret'), { name: 'TimeoutError' }); };
  g = await buildThreadsParityTweet(ART);
  t('예외는 이름만(원문 안 실음)', g.fallback === '예외 TimeoutError / 예외 TimeoutError', g.fallback);

  // 경계값: 본문 상한 80*1.3=104
  g = await run({ content: [TXT({ text: '후킹\n' + '가'.repeat(104) })] });
  t('본문 104자는 통과(경계)', !g.fallback && g.body.includes('가'.repeat(104)), g.fallback);
  g = await run({ content: [TXT({ text: '후킹\n' + '가'.repeat(105) })] });
  t('본문 105자는 길이초과와 숫자', /^길이초과 본문105 전체108 \//.test(g.fallback), g.fallback);
  g = await run({ content: [] }, 0, Object.assign({}, ART, { body: '음주운전 사과문' }));
  t('차단 소재: 모델을 안 부르고 폴백, 사유 표시', calls === 0 && /사유없음/.test(g.fallback), g);

  t('note: 만든 글 0·전부 AI 면 빈칸(종전 note 그대로)', voiceNote() === '' && voiceNote([]) === '' && voiceNote(['']) === '');
  t('note: 섞이면 개수와 사유', voiceNote(['', 'HTTP 529']) === ' · X 폴백글 1/2 [HTTP 529]', voiceNote(['', 'HTTP 529']));
  t('note: 길면 자른다', voiceNote(['x'.repeat(900)]).length < 230);
  const src = require('fs').readFileSync(require('path').join(__dirname, '../api/cron/sync-instagram.js'), 'utf8');
  t('sync-instagram 배선', /results\.x_voice = [^\n]*gen\.fallback/.test(src) && /\+ voiceNote\(results\.x_voice\)/.test(src));
  console.log(`\n결과: ${pass} 통과 / ${fail} 실패`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
