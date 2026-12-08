/**
 * GET /api/cron/insta-studio-purge — 인스타 스튜디오 임시 파일 정리 (2026-12-08 신설)
 *
 * 도메니코 2026-12-08: 점검 보고의 "임시 파일 청소가 없어" 에 "고쳐줘".
 *
 * 올린 원본(7일)과 구운 결과물(30일)을 지운다. 무엇을 왜 그 기간으로 잡았는지,
 * 잘못 지우지 않으려고 무엇을 확인하는지는 _lib/studioPurge.js 머리말에 있다.
 *
 * ■ 못 지운 몫은 다음 회차가 맡는다
 * 한 회차 상한(MAX_PER_RUN)을 둔다. 매일 도므로 이번에 무리하는 것보다 내일
 * 온전히 도는 쪽이 싸다(purge-news-tips 와 같은 생각).
 *
 * ■ 목록을 못 읽으면 실패로 끝낸다
 * 조용히 0건으로 끝내면 "지울 게 없었다"와 구별이 안 된다. 500 을 내면
 * cronGuard 가 텔레그램으로 알린다.
 *
 * 보안: Vercel 크론이 Bearer <CRON_SECRET> 로 서명한다. 비교는 timing-safe.
 * 사람이 누르는 버튼(게시·굽기)은 이 파일이 부르지 않는다 — 파일만 지운다.
 */
'use strict';

const { safeEqual } = require('../_lib/secretCompare');
const { supabaseAdmin } = require('../_lib/supabase');
const { handleCors } = require('../_lib/cors');
const { withCronGuard } = require('../_lib/cronGuard');
const P = require('../_lib/studioPurge');

const MAX_PER_RUN = 500;
const LIST_LIMIT = 1000;
const CHUNK = 100;

async function listDir(bucket, dir) {
  const { data, error } = await supabaseAdmin.storage.from(bucket)
    .list(dir, { limit: LIST_LIMIT, sortBy: { column: 'name', order: 'asc' } });
  if (error) throw new Error(bucket + '/' + dir + ' 목록 실패: ' + error.message);
  return Array.isArray(data) ? data : [];
}

/* 한 폴더에서 기한 지난 것을 지운다. 지운 수와 실패 수를 돌려준다. */
async function purgeDir(bucket, dir, days, now, budget) {
  const entries = await listDir(bucket, dir);
  const names = P.pickExpired(entries, days, now, budget);
  let removed = 0, failures = 0;
  for (let i = 0; i < names.length; i += CHUNK) {
    const paths = names.slice(i, i + CHUNK).map((n) => dir + '/' + n);
    const { error } = await supabaseAdmin.storage.from(bucket).remove(paths);
    if (error) {
      console.error('[cron/insta-studio-purge] remove failed', bucket, dir, error.message);
      failures += paths.length;
      continue;
    }
    removed += paths.length;
  }
  return { removed, failures, seen: entries.filter((e) => e && e.id).length };
}

module.exports = withCronGuard('insta-studio-purge', async function handler(req, res) {
  if (handleCors(req, res)) return;
  /* 공책을 먼저 만든다 — 없으면 일을 다 끝낸 마지막 줄에서 500 이 난다
     (tests/cron-contract.test.js 가 지키는 규칙). */
  res.locals = res.locals || {};

  const expected = process.env.CRON_SECRET;
  const got = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!expected) {
    console.error('[cron/insta-studio-purge] CRON_SECRET env not set');
    return res.status(500).json({ message: 'CRON_SECRET not configured' });
  }
  if (!safeEqual(got, expected)) {
    return res.status(401).json({ message: 'Unauthorized' });
  }

  const now = Date.now();
  let budget = MAX_PER_RUN;
  const stat = { raw: 0, out: 0, seen: 0, failures: 0 };

  try {
    /* ① 올린 원본 — 관리자별 폴더를 하나씩 */
    const R = P.TARGETS.raw;
    const owners = (await listDir(R.bucket, R.prefix)).filter(P.isOwnerFolder);
    for (const o of owners) {
      if (budget <= 0) break;
      const r = await purgeDir(R.bucket, R.prefix + '/' + o.name, R.days, now, budget);
      stat.raw += r.removed; stat.failures += r.failures; stat.seen += r.seen;
      budget -= r.removed + r.failures;
    }

    /* ② 구운 결과물 — 한 폴더 */
    const O = P.TARGETS.out;
    if (budget > 0) {
      const r = await purgeDir(O.bucket, O.prefix, O.days, now, budget);
      stat.out += r.removed; stat.failures += r.failures; stat.seen += r.seen;
    }
  } catch (err) {
    console.error('[cron/insta-studio-purge] list failed:', err.message);
    return res.status(500).json({ message: 'list failed', code: 'list_failed' });
  }

  const note = 'raw=' + stat.raw + ' out=' + stat.out + ' seen=' + stat.seen + ' failures=' + stat.failures
    + ' keep=' + P.TARGETS.raw.days + 'd/' + P.TARGETS.out.days + 'd';
  console.log('[cron/insta-studio-purge]', note);
  res.locals.cronNote = note;   // cron_runs 에 남는 한 줄 요약
  return res.status(200).json({ ok: true, ...stat, note });
});
