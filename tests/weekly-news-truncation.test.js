/*
 * weekly-news-truncation.test.js (2026-12-22)
 *
 * 12/14·12/21 주간 뉴스레터가 두 번 연달아 안 나갔다. 사유는 '쉼표가 없다' 로 적혔지만
 * 실제로는 답이 항목 한가운데서 끊긴 것이었고, 왜 끊겼는지(stop_reason)는 아무 데도 없었다.
 * 핸들러와 claude() 를 가짜 응답으로 실제로 돌린다. 네트워크·DB·메일은 쓰지 않는다.
 */
'use strict';
const path = require('path');
const Module = require('module');
const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
const ok = (c, m, d) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m, d === undefined ? '' : String(d).slice(0, 300)); } };

/* DB 스텁: 무엇을 이어 불러도 빈 결과. email_campaigns 삽입만 붙잡는다. */
let inserted = null;
function chain(table) {
  let row = null;
  const p = new Proxy(function () {}, {
    get(_, k) {
      if (k === 'then') {
        const data = row ? Object.assign({ id: 'c1' }, row) : null;
        return (res) => res({ data, error: null });
      }
      return (a) => { if (k === 'insert' && table === 'email_campaigns') { row = a; inserted = a; } return p; };
    },
  });
  return p;
}
const SB = path.join(ROOT, 'api/_lib/supabase.js');
const stub = new Module(SB);
stub.exports = { supabaseAdmin: { from: chain, rpc: () => chain('rpc') } };
stub.loaded = true;
require.cache[SB] = stub;
process.env.ANTHROPIC_API_KEY = 'test';
process.env.CRON_SECRET = 'test-secret';

const wn = require(path.join(ROOT, 'api/cron/weekly-news.js'));
const { retryableModelError } = require(path.join(ROOT, 'api/_lib/askAgain'));

const item = (i) => ({ title: '제목 ' + i, summary: '요약 문장이다. '.repeat(12), category: 'ART', url: 'https://x.test/' + i, image: '' });
const full = JSON.stringify({ subject: 'PAP 이주의 뉴스', preheader: 'p', hero_headline: 'h', hero_body: 'b', newsItems: Array.from({ length: 10 }, (_, i) => item(i)) });
const cutAt = full.indexOf('제목 8') + 30;          // 9번째 항목 한가운데
const cut = full.slice(0, cutAt);
const reply = (content, stop, tokens) => ({ ok: true, status: 200, json: async () => ({ content, stop_reason: stop, usage: { output_tokens: tokens } }), text: async () => '' });
const T = (text) => ({ type: 'text', text });
const TH = { type: 'thinking', thinking: '생각' };

let queue = [], bodies = [];
const realFetch = global.fetch;
global.fetch = async (url, init) => {
  if (String(url).includes('api.anthropic.com')) {
    bodies.push(JSON.parse(init.body));
    return queue.length > 1 ? queue.shift() : queue[0];
  }
  if (/vogue|hypebeast|dazed|wwd|artnews|hyperallergic|allure/.test(String(url))) {
    const xml = Array.from({ length: 5 }, (_, i) => `<item><title>t${i}</title><link>https://n.test/${i}</link></item>`).join('');
    return { ok: true, status: 200, text: async () => xml };
  }
  throw new Error('테스트가 바깥으로 나가려 했다: ' + url);
};
const call = async (r) => { queue = [r]; try { return { v: await wn.claude('s', 'u', 12000, 5000) }; } catch (e) { return { e: String(e.message) }; } };

(async () => {
  console.log('\n[1] 끊긴 답 (12/14·12/21 모양)');
  let r = await call(reply([TH, T(cut)], 'max_tokens', 12000));
  ok(!!r.e, '끊긴 답을 완성품으로 만들지 않는다');
  ok(/Expected ',' or '\]' after array element/.test(r.e), '운영 기록과 같은 오류 글이 재현된다', r.e);
  ok(/^Claude 답이 상한에서 잘림 \[stop=max_tokens · 칸=thinking,text · 토큰=12000\/12000/.test(r.e), '왜 끊겼는지가 사유 맨 앞에 있다', r.e);
  ok(r.e.slice(0, 200).includes('글자=' + cut.length), 'note 200자 자르기 안에 모양이 다 들어간다');
  ok(retryableModelError(new Error(r.e)) === true, '끊긴 답은 다시 묻는 대상이다');
  r = await call(reply([T(cut)], 'end_turn', 900));
  ok(/^Claude 답 파싱 실패 \[stop=end_turn/.test(r.e), '상한 탓이 아니면 상한 탓이라고 적지 않는다', r.e);

  console.log('\n[2] 칸이 나뉜 답');
  r = await call(reply([TH, T(full.slice(0, cutAt)), T(full.slice(cutAt))], 'end_turn', 5000));
  ok(r.v && r.v.newsItems.length === 10, '두 칸으로 나뉘어도 10건을 다 읽는다', r.e);
  r = await call(reply([T(full)], 'end_turn', 5000));
  ok(r.v && r.v.newsItems.length === 10, '한 칸 답은 종전 그대로');
  r = await call(reply([TH], 'max_tokens', 12000));
  ok(/텍스트 블록 없음 \[stop=max_tokens · 칸=thinking/.test(r.e), '생각만 하다 끝나면 그렇게 적는다', r.e);
  r = await call(reply([T('  ')], 'end_turn', 1));
  ok(/텍스트 블록 없음/.test(r.e), '빈칸뿐인 답도 빈 답이다', r.e);
  r = await call({ ok: true, json: async () => ({}) });
  ok(/stop=\? · 칸=없음/.test(r.e), '모양이 이상한 응답에도 죽지 않는다', r.e);

  console.log('\n[3] 크론을 통째로 돌린다: 첫 답이 끊기고 두 번째가 멀쩡할 때');
  queue = [reply([TH, T(cut)], 'max_tokens', 12000), reply([TH, T(full)], 'end_turn', 7100)];
  bodies = [];
  const res = { locals: {}, headers: {}, statusCode: 200, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; }, setHeader() {}, getHeader() {}, end() { return this; } };
  await wn({ method: 'GET', headers: { authorization: 'Bearer test-secret' }, query: {}, url: '/api/cron/weekly-news' }, res);
  const note = String(res.body && res.body.note);
  ok(res.statusCode === 201 && inserted && inserted.payload.newsItems.length === 10, '10건짜리 호가 만들어진다', JSON.stringify(res.body));
  ok(/2번째 시도에 성공/.test(note), '몇 번째에 됐는지 남는다', note);
  ok(/큐레이션 \[stop=end_turn · 칸=thinking,text · 토큰=7100\/12000/.test(note), '성공해도 쓴 토큰이 남는다 (6000 을 넘는지 볼 수 있다)', note);
  ok(inserted && Object.keys(inserted.payload.i18n).length === 9, '9개 언어가 다 있다');
  ok(bodies.length === 10 && bodies.every((b) => b.max_tokens === wn.MAX_OUT), '큐레이션 2번 + 번역 8번이 전부 새 상한을 쓴다', bodies.map((b) => b.max_tokens));
  ok(inserted.status === 'scheduled' && inserted.type === 'news-weekly', '발송 예약 방식은 종전 그대로');

  global.fetch = realFetch;
  console.log(`\npassed: ${pass}   failed: ${fail}`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
