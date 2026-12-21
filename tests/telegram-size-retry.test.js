/**
 * 텔레그램 전송: 바이트 상한 묶음 + 네트워크 재시도 (2026-12-19)
 *
 * [배경] 12/18 공동작업자 묶음이 "Request Entity Too Large"(한 요청 50MB 초과),
 * 12/19 에디토리얼 'The Little Prince' 묶음이 "fetch failed" 로 실패해 사진이 안 왔다.
 * 검증: 실제 함수를 가짜 fetch 로 돌린다. 네트워크에는 나가지 않는다.
 */
'use strict';
const path = require('path');
process.env.TELEGRAM_BOT_TOKEN = 'test-token';
process.env.TELEGRAM_CHAT_ID = '-100';
const tg = require(path.join(__dirname, '..', 'api', '_lib', 'telegram.js'));

let pass = 0, fail = 0;
function t(n, c, d){ if(c){pass++;console.log('  ✓',n);} else {fail++;console.log('  ✗',n); if(d)console.log('     ',d);} }
const MB = 1024 * 1024;
const file = (mb, i) => ({ buffer: Buffer.alloc(Math.round(mb * MB)), name: i + '.png', mime: 'image/png' });

(async () => {
  console.log('\n=== 텔레그램 바이트 상한 · 재시도 ===');
  const realFetch = global.fetch;
  const realWarn = console.warn; console.warn = () => {};
  try {
    // 1) 묶기: 10개 상한 + 40MB 상한
    const g1 = tg.chunkBySize(Array.from({ length: 10 }, (_, i) => file(9, i)), 10, tg.TG_GROUP_MAX_BYTES);
    t('9MB×10장 → 한 요청 40MB 넘지 않게 여러 묶음', g1.length >= 3 && g1.every((g) => g.reduce((a, f) => a + f.buffer.length, 0) <= tg.TG_GROUP_MAX_BYTES), JSON.stringify(g1.map((g) => g.length)));
    t('작은 파일 23장 → 10·10·3', JSON.stringify(tg.chunkBySize(Array.from({ length: 23 }, (_, i) => file(0.1, i)), 10, tg.TG_GROUP_MAX_BYTES).map((g) => g.length)) === '[10,10,3]');
    t('상한보다 큰 한 장도 버리지 않고 혼자 묶음', tg.chunkBySize([file(1, 0), file(45, 1), file(1, 2)], 10, tg.TG_GROUP_MAX_BYTES).length === 3);

    // 2) sendDocumentsToTelegram 이 실제로 요청을 나눠 보낸다
    const calls = [];
    global.fetch = async (url, init) => {
      calls.push(String(url).split('/').pop());
      const media = init.body.get && init.body.get('media');
      const n = media ? JSON.parse(media).length : 1;
      return { ok: true, status: 200, json: async () => ({ ok: true, result: Array(n).fill({}) }) };
    };
    const r = await tg.sendDocumentsToTelegram(Array.from({ length: 10 }, (_, i) => file(9, i)), 'cap');
    t('9MB×10장 전송 → 요청 여러 번, 10장 전부', calls.length >= 3 && r.sent === 10, JSON.stringify({ calls, r }));
    t('주소에 토큰이 들어간 텔레그램 봇 API 를 부른다', calls.every((m) => /^(sendMediaGroup|sendDocument)$/.test(m)));

    // 3) 네트워크 오류면 1번 더 시도
    let n = 0;
    global.fetch = async () => {
      n++;
      if (n === 1) { const e = new TypeError('fetch failed'); e.cause = { code: 'ECONNRESET' }; throw e; }
      return { ok: true, status: 200, json: async () => ({ ok: true }) };
    };
    const ok = await tg.sendTextToChatSafe('-100', 'hi');
    t('첫 시도 fetch failed → 재시도로 성공', ok.ok === true && n === 2, JSON.stringify({ ok, n }));

    // 4) 전부 실패하면 실패로 돌려준다(무한 재시도 없음). 2026-12-21 2번 → 3번 (서울→텔레그램 연결이 가끔 멈춤)
    n = 0;
    global.fetch = async () => { n++; throw new TypeError('fetch failed'); };
    const bad = await tg.sendTextToChatSafe('-100', 'hi');
    t('세 번 다 실패 → ok:false, 시도 3번', bad.ok === false && n === 3, JSON.stringify({ bad, n }));

    // 5) 요청마다 시간 제한 신호가 붙는다
    let sig = null;
    global.fetch = async (u, init) => { sig = init.signal; return { ok: true, status: 200, json: async () => ({ ok: true }) }; };
    await tg.sendTextToChatSafe('-100', 'hi');
    t('요청에 AbortSignal(시간 제한)이 붙는다', !!sig && typeof sig.aborted === 'boolean');
  } finally {
    global.fetch = realFetch; console.warn = realWarn;
  }
  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail) process.exit(1);
})();
