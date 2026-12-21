/**
 * 텔레그램 에디토리얼 — 못 간 사진 이어 보내기 (2026-12-21)
 *
 * [배경] 12/21 'HER THOUSAND FACES'(25장) 발행 → 캡션만 가고 사진 0장.
 *   서울→텔레그램 연결이 멈춰 TimeoutError(90초) → UND_ERR_SOCKET. 전송은 발행 순간 한 번뿐이라 묻혔다.
 * 지키는 것:
 *   1. 재시도 설정: 파일 45초·글 15초 제한, 3번 시도, 묶음 20MB
 *   2. 묶음 중간 실패 시 앞에서 몇 장 갔는지(e.sentFiles)를 알려 준다 (실행, 가짜 fetch)
 *   3. sendEditorialToTelegram 이 이미 간 사진(skip)을 건너뛰고, 간 사진 키를 돌려준다
 *   4. 기록 합치기(mergeResult)·재시도 판정(isRetryable)·trackedSend (실행, 가짜 DB)
 *   5. 크론 telegram-retry 가 예약돼 있고, 워커를 resume=1 로 깨운다
 */
'use strict';
const fs = require('fs');
const path = require('path');
const Module = require('module');
const ROOT = path.join(__dirname, '..');
const R = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
process.env.TELEGRAM_BOT_TOKEN = 'test-token';
process.env.TELEGRAM_CHAT_ID = '-100';

let pass = 0, fail = 0;
function t(n, c, d) { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n); if (d) console.log('     ', d); } }
const MB = 1024 * 1024;

(async () => {
  const tgSrc = R('api/_lib/telegram.js');
  console.log('\n=== 1. 재시도 설정 ===');
  t('3번 시도, 쉬는 간격 1.5초·4초', /const TG_TRIES = 3;/.test(tgSrc) && /TG_BACKOFF_MS = \[1500, 4000\]/.test(tgSrc));
  t('파일 45초 · 글 15초에서 끊고 다시', /isForm \? 45000 : 15000/.test(tgSrc));
  t('묶음 상한 20MB', /TG_GROUP_MAX_BYTES = 20 \* 1024 \* 1024/.test(tgSrc));
  /* 2026-12-21 2차 — The Little Prince 이어 보내기가 217초에 묶음 3을 시작했다가 300초 상한에 죽었다 */
  t('새 묶음은 130초 안에서만 시작한다 (재시도 최악 140초 + 합성 여유 → 300초 안)', /const TG_BUDGET_MS = 130000;/.test(tgSrc));

  console.log('\n=== 2. 묶음 중간 실패 → 앞에서 간 장수 ===');
  {
    const tg = require(path.join(ROOT, 'api', '_lib', 'telegram.js'));
    const realFetch = global.fetch; const realWarn = console.warn; console.warn = () => {};
    let n = 0;
    global.fetch = async () => { n++; return { ok: true, status: 200, json: async () => (n === 2 ? { ok: false, description: 'Bad Request' } : { ok: true, result: [{}] }) }; };
    let err = null;
    try { await tg.sendDocumentsToTelegram([0, 1, 2].map((i) => ({ buffer: Buffer.alloc(12 * MB), name: i + '.jpg', mime: 'image/jpeg' })), ''); }
    catch (e) { err = e; }
    global.fetch = realFetch; console.warn = realWarn;
    t('12MB×3장, 두 번째 요청 실패 → 예외에 sentFiles=1', err && err.sentFiles === 1, JSON.stringify({ msg: err && err.message, sf: err && err.sentFiles, n }));
  }

  console.log('\n=== 3. 이미 간 사진 건너뛰기 (원문 확인) ===');
  const body = tgSrc.slice(tgSrc.indexOf('async function sendEditorialToTelegram(ed)'), tgSrc.indexOf('async function sendEditorialToTelegramSafe'));
  t('두 번째 인자 opts.skip 을 받는다 (함수 모양 (ed) 유지)', /const opts = arguments\[1\] \|\| \{\};/.test(body) && /const skip = opts\.skip instanceof Set/.test(body));
  t('커버는 skip 에 cover 가 있으면 안 보낸다', /if \(coverUrl && !skip\.has\('cover'\)\)/.test(body));
  t('갤러리는 skip 에 있는 주소를 뺀다', /gallery\.forEach\(\(u, i\) => \{ if \(!skip\.has\(u\)\) jobs\.push/.test(body));
  t('보낸 묶음의 키를 모아 돌려준다 (실패 묶음은 앞쪽 sentFiles 만큼)', /batchFiles\.forEach\(\(f\) => \{ if \(f\.key\) sentKeys\.push\(f\.key\); \}\);/.test(body) && /batchFiles\.slice\(0, n\)/.test(body) && /\{ sent: sentTotal, groups: groupTotal, sentKeys, totalKeys \}/.test(body));
  t('Safe 래퍼가 두 번째 인자를 넘긴다', /sendEditorialToTelegram\(ed, arguments\[1\]\)/.test(tgSrc));
  t('묶음이 갈 때마다(일부만 가도) onProgress 로 바로 알린다', (body.match(/await opts\.onProgress\(sentKeys\.slice\(\)\)/g) || []).length === 2);

  console.log('\n=== 4. 기록 · 판정 · trackedSend (가짜 DB) ===');
  const db = new Map();
  const fakeSupabase = {
    supabaseAdmin: {
      from: () => {
        const q = { _key: null };
        q.select = () => q;
        q.eq = (_c, v) => { q._key = v; return q; };
        q.maybeSingle = async () => ({ data: db.has(q._key) ? { last_payload: db.get(q._key) } : null });
        q.upsert = async (row) => { db.set(row.key, row.last_payload); return { error: null }; };
        return q;
      },
    },
  };
  const orig = Module.prototype.require;
  Module.prototype.require = function (n) { if (n === './supabase') return fakeSupabase; return orig.apply(this, arguments); };
  delete require.cache[require.resolve('../api/_lib/editorialTelegramState.js')];
  const S = require('../api/_lib/editorialTelegramState.js');
  Module.prototype.require = orig;
  const realLog = console.log;

  const m1 = S.mergeResult(null, { sent: 0, sentKeys: [], totalKeys: 26, captionSent: true, error: 'x' }, { resume: false, title: 'H' });
  t('처음 실패: done=false, attempts 1, 캡션 감', !m1.done && m1.attempts === 1 && m1.captionSent && m1.last_error === 'x');
  const m2 = S.mergeResult(m1, { sentKeys: ['cover', 'a', 'b'], totalKeys: 26, captionSent: false }, { resume: true });
  t('이어 보내기: 키 누적, 캡션 기억, attempts 2, partial 표시', m2.sentKeys.length === 3 && m2.captionSent && m2.attempts === 2 && /partial 3\/26/.test(m2.last_error));
  const m3 = S.mergeResult({ sentKeys: ['a'], totalKeys: 2, attempts: 1 }, { sentKeys: ['b'], totalKeys: 2 }, { resume: true });
  t('이어 보내기로 남은 1장이 가면 2/2 완료', m3.done === true && m3.sentKeys.length === 2, JSON.stringify(m3));
  t('telegram.js 의 totalKeys 는 건너뛴 것까지 포함한 전체 장수', /const totalKeys = \(coverUrl \? 1 : 0\) \+ gallery\.length;/.test(body));
  const m4 = S.mergeResult({ sentKeys: ['a', 'b', 'c'], attempts: 3 }, { sentKeys: ['a'], totalKeys: 3 }, { resume: false });
  t('처음부터 다시(관리자): 이전 키·횟수를 버린다', m4.sentKeys.length === 1 && m4.attempts === 1 && !m4.done);
  t('사진이 원래 없으면 완료로 친다', S.mergeResult(null, { sent: 0, skipped: 'no_images' }, {}).done === true);

  const now = Date.parse('2026-12-21T12:00:00Z');
  const row = (p) => ({ key: 'tg_send:x', updated_at: '2026-12-21T11:00:00Z', last_payload: p });
  t('덜 간 것 → 다시 보낸다', S.isRetryable(row({ done: false, attempts: 1, first_at: '2026-12-21T10:00:00Z' }), now));
  t('끝난 것 → 안 보낸다', !S.isRetryable(row({ done: true }), now));
  t('5번 했으면 포기', !S.isRetryable(row({ done: false, attempts: 5, first_at: '2026-12-21T10:00:00Z' }), now));
  t('48시간 지나면 포기', !S.isRetryable(row({ done: false, attempts: 1, first_at: '2026-12-19T10:00:00Z' }), now));
  t('6분 안에 시작한 전송이 돌고 있으면 건드리지 않는다', !S.isRetryable(row({ done: false, attempts: 1, first_at: '2026-12-21T10:00:00Z', running_since: '2026-12-21T11:57:00Z' }), now));

  // trackedSend: 처음 보내기 → 일부 실패 → 이어 보내기
  console.log = () => {};
  const seen = [];
  const ed = { id: 'e1', title: 'HER', instagram_caption: 'credits' };
  let rr = await S.trackedSend(ed, { sendFn: async (e, o) => { seen.push({ cap: e.instagram_caption, skip: o.skip.slice() }); return { sent: 2, sentKeys: ['cover', 'u1'], totalKeys: 4, captionSent: true }; } });
  rr = await S.trackedSend(ed, { resume: true, sendFn: async (e, o) => { seen.push({ cap: e.instagram_caption, skip: o.skip.slice() }); return { sent: 2, sentKeys: ['u2', 'u3'], totalKeys: 2, captionSent: false }; } });
  console.log = realLog;
  t('처음: skip 없음, 캡션 그대로', seen[0].skip.length === 0 && seen[0].cap === 'credits');
  t('이어 보내기: 간 것(cover,u1) 건너뜀, 캡션은 비워서 다시 안 보냄', JSON.stringify(seen[1].skip) === '["cover","u1"]' && seen[1].cap === '');
  t('원본 에디토리얼 객체는 건드리지 않는다', ed.instagram_caption === 'credits');
  const st = db.get('tg_send:e1');
  t('기록: 4/4 완료, 시도 2', st && st.done === true && st.sentKeys.length === 4 && st.attempts === 2 && st.running_since === null, JSON.stringify(st));

  // 함수가 중간에 죽는 경우: 묶음 1 이 간 뒤 멈춘다(끝 기록 없음) → 기록에 간 사진과 시도 횟수가 남아 있어야 한다
  console.log = () => {};
  const ed2 = { id: 'e2', title: 'LP', instagram_caption: '' };
  const hang = S.trackedSend(ed2, { sendFn: async (e, o) => { await o.onProgress(['cover', 'p1']); return new Promise(() => {}); } });
  await new Promise((r) => setTimeout(r, 30));
  console.log = realLog;
  const mid = db.get('tg_send:e2');
  t('중간에 죽어도: 간 사진(2장)이 이미 기록돼 있다', mid && JSON.stringify(mid.sentKeys) === '["cover","p1"]' && mid.done === false, JSON.stringify(mid));
  t('중간에 죽어도: 시도 횟수는 시작할 때 올라가 있다 (5회 포기 규칙이 듣는다)', mid && mid.attempts === 1 && !!mid.running_since);
  void hang;

  console.log('\n=== 5. 크론 · 워커 연결 ===');
  const vj = JSON.parse(R('vercel.json'));
  const cron = (vj.crons || []).find((c) => c.path === '/api/cron/telegram-retry');
  t('크론 예약 (매시 11분 — 하루 24회, 크론 예산 2610 안쪽)', cron && cron.schedule === '11 * * * *');
  t('크론 함수 300초 (워커 응답을 기다린다)', vj.functions['api/cron/telegram-retry.js'] && vj.functions['api/cron/telegram-retry.js'].maxDuration === 300);
  const cr = R('api/cron/telegram-retry.js');
  t('withCronGuard(telegram-retry) + CRON_SECRET + 401', /withCronGuard\('telegram-retry'/.test(cr) && /process\.env\.CRON_SECRET/.test(cr) && /status\(401\)/.test(cr));
  t('한 회차에 하나만, 워커를 resume=1 로 깨운다', /await pickPending\(\)/.test(cr) && /\?resume=1&id=/.test(cr));
  const ws = R('api/editorials/telegram-send.js');
  t('워커: resume=1 이면 이어 보내기, 아니면 처음부터 (기록은 항상)', /req\.query\.resume\) \|\| ''\) === '1'/.test(ws) && /await trackedSend\(ed, \{ resume \}\)/.test(ws));
  const idj = R('api/editorials/[id].js');
  t('발행 PUT 의 직접 전송(안전망)도 기록을 남긴다', (idj.match(/editorialTelegramState'\)\.trackedSend\(ed\)/g) || []).length === 2);

  console.log(`\npassed: ${pass}   failed: ${fail}`);
  if (fail) process.exit(1);
  console.log('✅ telegram-retry-resume passed');
})().catch((e) => { console.error(e); process.exit(1); });
