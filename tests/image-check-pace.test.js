/**
 * 이미지 점검 속도·재확인 (2026-12-29)
 *
 * 사고: image-link-check 가 12/21 919건 · 12/28 1,317건을 '깨짐' 으로 셌다(그 전엔 거의 0).
 * 표본 30개를 천천히 열자 30개 전부 정상. 답이 빨라지자 두드리는 속도도 빨라져 거절당한 것이다.
 * note 에는 숫자만 있고 사유가 없어 2주 동안 진짜 분실인지 헛경보인지 못 갈랐다.
 *
 * 핸들러를 가짜 저장소(1초에 70건까지만 받는다)로 실제로 돌린다. 네트워크·DB·텔레그램은 전부 가짜다.
 */
'use strict';
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
let pass = 0, fail = 0;
function t(n, c, d) { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n, d === undefined ? '' : JSON.stringify(d).slice(0, 300)); } }

function stub(rel, exportsObj) {
  const p = require.resolve(path.join(ROOT, rel));
  require.cache[p] = { id: p, filename: p, loaded: true, exports: exportsObj };
}
let rows = [], upserts = [], sent = [];
stub('api/_lib/supabase.js', { supabaseAdmin: { from: (tb) => tb === 'editorials'
  ? { select: () => ({ eq: async () => ({ data: rows, error: null }) }) }
  : { upsert: async (p) => { upserts.push(...p); return { error: null }; } } } });
stub('api/_lib/auth.js', { requireAdmin: async () => null });
stub('api/_lib/cronGuard.js', { withCronGuard: (_n, h) => h });
stub('api/_lib/telegram.js', { sendTextToTelegramSafe: async (m) => { sent.push(m); } });
process.env.CRON_SECRET = 'test-cron-secret';

const reply = (status, ct) => ({ ok: status >= 200 && status < 300, status, headers: { get: () => ct || 'image/jpeg' }, body: { cancel: async () => {} } });
async function run(list, fetchImpl) {
  rows = list.map((u, i) => ({ id: i, slug: 's' + i, cover_image: u, thumbnail: null }));
  upserts = []; sent = [];
  global.fetch = fetchImpl;
  const res = { locals: {}, status() { return res; }, json(b) { res.body = b; return res; } };
  await require(path.join(ROOT, 'api/cron/image-link-check.js'))({ headers: { authorization: 'Bearer test-cron-secret' } }, res);
  return { body: res.body, note: String(res.locals.cronNote || ''), msg: sent[0] || '' };
}
const urls = (n) => Array.from({ length: n }, (_, i) => 'https://store.example/' + i + '.jpg');

(async () => {
  console.log('\n=== ① 저장소가 초당 70건만 받아도 멀쩡한 그림을 깨졌다고 하지 않는다 ===');
  let hits = [];
  let r = await run(urls(150), async () => {
    const now = Date.now(); hits = hits.filter((x) => now - x < 1000);
    if (hits.length >= 70) return reply(429, 'application/json');
    hits.push(now); return reply(206);
  });
  t('150개 전부 점검', r.body.checked === 150, r.body);
  t('깨짐 0 (옛 코드는 여기서 절반을 깨짐으로 셌다)', r.body.broken === 0, r.body);
  t('재확인 없이도 거절이 없다 = 속도가 실제로 묶였다', r.body.recovered === 0, r.body);
  t('텔레그램은 전부 정상', /150건 전부 정상/.test(r.msg), r.msg);

  console.log('\n=== ② 애매한 실패는 한 번 더 보고, 진짜 분실은 그대로 잡는다 ===');
  const seen = new Map();
  r = await run(urls(12), async (u) => {
    const n = (seen.get(u) || 0) + 1; seen.set(u, n);
    if (/\/0\.jpg$/.test(u)) return reply(404);
    if (/\/1\.jpg$/.test(u)) return reply(200, 'text/html');
    if (/\/2\.jpg$/.test(u)) return n === 1 ? reply(429) : reply(206);
    if (/\/3\.jpg$/.test(u)) return reply(503);
    return reply(206);
  });
  t('404·html 은 확정 2건', r.body.definite === 2, r.body);
  t('확정은 다시 두드리지 않는다', seen.get('https://store.example/0.jpg') === 1 && seen.get('https://store.example/1.jpg') === 1);
  t('잠깐 거절된 것은 재확인으로 풀린다', r.body.recovered === 1, r.body);
  t('두 번 다 실패하면 보류로 남고 두 번만 본다', r.body.suspect === 1 && seen.get('https://store.example/3.jpg') === 2, r.body);
  t('영구 명단에는 확정 2건만', upserts.length === 2 && upserts.every((x) => /404|html/.test(x.reason)), upserts);
  t('note 에 사유가 실린다', /확정 깨짐 2 · 판정보류 1 \[.*HTTP 503 1/.test(r.note), r.note);

  console.log('\n=== ③ 판정을 못 했으면 못 했다고 적는다 (경계: 10% 는 보통, 넘으면 불완전) ===');
  const failFirst = (k) => async (u) => (Number(/(\d+)\.jpg$/.exec(u)[1]) < k ? reply(429) : reply(206));
  r = await run(urls(10), failFirst(1));
  t('딱 10% 는 불완전이 아니다', !/점검 불완전/.test(r.note), r.note);
  r = await run(urls(10), failFirst(2));
  t('20% 는 점검 불완전', /^⚠️ 점검 불완전/.test(r.note) && /HTTP 429 2/.test(r.note), r.note);
  t('텔레그램도 그림이 아니라 점검 문제라고 말한다', /2건을 판정하지 못했다/.test(r.msg), r.msg);
  t('보류는 영구 명단에 안 오른다', upserts.length === 0, upserts);
  r = await run([], async () => reply(206));
  t('대상 0개여도 죽지 않는다', r.body.checked === 0 && !/불완전/.test(r.note), r.note);

  console.log('\n=== ④ 시간이 모자라면 못 본 것을 정상으로 세지 않는다 ===');
  const { pacedCheck } = require(path.join(ROOT, 'api/_lib/pacedCheck.js'));
  const base = { isDefinite: () => false, concurrency: 5, ratePerSec: 100, retryConcurrency: 1, retryRatePerSec: 100, retryPauseMs: 0 };
  let p = await pacedCheck(urls(100), async () => null, Object.assign({}, base, { deadline: Date.now() + 200, retryDeadline: Date.now() + 200 }));
  t('점검 + 못 본 것 = 전체, 못 본 것 > 0', p.checked + p.unchecked === 100 && p.unchecked > 0, p);
  p = await pacedCheck(urls(3), async () => null, Object.assign({}, base, { deadline: Date.now() - 1, retryDeadline: Date.now() - 1 }));
  t('시간이 이미 지났으면 0건 점검 · 3건 못 봄', p.checked === 0 && p.unchecked === 3, p);

  console.log('\npassed: ' + pass + '   failed: ' + fail);
  if (fail) process.exit(1);
  console.log('✓ image-check-pace tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
