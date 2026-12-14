/**
 * GET /api/cron/ig-handle-names — 옛 화보 크레딧의 인스타 아이디에 실명을 채운다 (2026-12-14)
 *
 * 도메니코: "근데 왜 이렇게 적게 올리고 있어?" → "전부진행"
 *   models.com 에 올릴 수 있는 화보가 적은 가장 큰 이유가 이름이었다. 옛 화보는 크레딧이
 *   인스타 아이디를 붙여 쓴 표기라(Leowhicher) 실명 검색에 걸리지 않는다. 대상 4,246개.
 *
 * ■ 하는 일
 *   ig_handle_names 에서 아직 안 물어본(pending) 아이디를 최신 화보 것부터 PER_RUN 개 꺼내
 *   business_discovery 로 표시 이름을 받아 적는다. 30분마다 12개 = 하루 576개, 약 8일이면 한 바퀴.
 *
 * ■ 급하지 않은 작업이므로 언제나 양보한다
 *   호출 한도는 셀럽 속보·인스타 동기화와 나눠 쓴다. 한도 오류(code 4 등)나 사용량 머리글이
 *   문턱을 넘으면 그 자리에서 멈춘다. 그때 아이디는 실패로 치지 않는다. 다음 회차가 다시 묻는다.
 *   토큰이 죽었을 때(code 190)도 같다. 토큰 고장을 4,246번 확인할 이유가 없다.
 *
 * ■ 못 찾은 것은 닫는다
 *   개인 계정·없는 계정은 not_found 로 닫고 다시 묻지 않는다. 그 밖의 오류는 3번까지만.
 *
 * ■ 남은 양(remaining)은 숫자로 신고하지 않는다
 *   신고하면 pipeline-watch 가 '남았는데 안 줄어든다'고 조른다. 이 크론은 양보가 정상 동작이라
 *   그 경보는 거짓이 된다. 남은 수는 사람이 읽는 note 에만 적는다.
 *
 * 보안: Vercel 크론이 Bearer <CRON_SECRET> 로 서명한다. 비교는 timing-safe.
 */

'use strict';

const { safeEqual } = require('../_lib/secretCompare');
const { supabaseAdmin } = require('../_lib/supabase');
const { handleCors } = require('../_lib/cors');
const { withCronGuard, reportProduction } = require('../_lib/cronGuard');
const N = require('../_lib/igHandleNames');

const PER_RUN = 12;        // 한 회차에 묻는 아이디 수
const GAP_MS = 400;        // 호출 사이 쉼
const USAGE_STOP = 50;     // 사용량 머리글이 이 % 를 넘으면 멈춘다
const MAX_ATTEMPTS = 3;    // 일반 오류 재시도 상한

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

module.exports = withCronGuard('ig-handle-names', async function handler(req, res) {
  if (handleCors(req, res)) return;
  res.locals = res.locals || {};

  const expected = process.env.CRON_SECRET;
  const got = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!expected) {
    console.error('[cron/ig-handle-names] CRON_SECRET env not set');
    return res.status(500).json({ message: 'CRON_SECRET not configured' });
  }
  if (!safeEqual(got, expected)) {
    return res.status(401).json({ message: 'Unauthorized' });
  }

  const { data: rows, error } = await supabaseAdmin
    .from('ig_handle_names')
    .select('handle, attempts')
    .eq('status', 'pending')
    .order('attempts', { ascending: true })
    .order('source_latest', { ascending: false, nullsFirst: false })
    .order('handle', { ascending: true })
    .limit(PER_RUN);
  if (error) {
    console.error('[cron/ig-handle-names] select failed:', error.message);
    return res.status(500).json({ message: 'select failed', code: 'select_failed' });
  }

  let named = 0, noName = 0, notFound = 0, failed = 0, asked = 0;
  let stopped = '';
  for (const row of rows || []) {
    const handle = N.normalizeHandle(row.handle);
    const now = new Date().toISOString();
    const attempts = (Number(row.attempts) || 0) + 1;
    if (!handle) {
      await supabaseAdmin.from('ig_handle_names')
        .update({ status: 'not_found', last_error: 'invalid username', checked_at: now, attempts })
        .eq('handle', row.handle);
      notFound += 1;
      continue;
    }
    const r = await N.fetchIgDisplayName(handle, { usageThreshold: USAGE_STOP });
    asked += 1;
    if (r.kind === 'rate_limit' || r.kind === 'auth') { stopped = r.kind; break; }

    let patch;
    if (r.kind === 'ok') {
      const clean = N.cleanDisplayName(r.name);
      patch = {
        name: r.name || null, name_clean: clean || null, name_ok: N.looksLikeRealName(clean),
        status: r.name ? 'ok' : 'no_name', last_error: null, checked_at: now, attempts,
      };
      if (r.name) named += 1; else noName += 1;
    } else if (r.kind === 'not_found') {
      patch = { status: 'not_found', last_error: String(r.error || '').slice(0, 160), checked_at: now, attempts };
      notFound += 1;
    } else {
      patch = {
        status: attempts >= MAX_ATTEMPTS ? 'error' : 'pending',
        last_error: String(r.error || '').slice(0, 160), checked_at: now, attempts,
      };
      failed += 1;
    }
    const { error: upErr } = await supabaseAdmin.from('ig_handle_names').update(patch).eq('handle', row.handle);
    if (upErr) console.error('[cron/ig-handle-names] update failed:', upErr.message);

    if (r.usageHigh) { stopped = 'usage'; break; }
    await sleep(GAP_MS);
  }

  const { count: left } = await supabaseAdmin
    .from('ig_handle_names')
    .select('handle', { count: 'exact', head: true })
    .eq('status', 'pending');

  const stopText = stopped === 'rate_limit' ? ' · 호출 한도라 멈춤'
    : stopped === 'auth' ? ' · 인스타 토큰 문제로 멈춤'
    : stopped === 'usage' ? ' · 사용량 ' + USAGE_STOP + '% 넘어 멈춤' : '';
  const note = '이름 ' + named + ' · 이름없음 ' + noName + ' · 못찾음 ' + notFound + ' · 오류 ' + failed
    + ' · 남은 ' + (typeof left === 'number' ? left : '?') + stopText;
  reportProduction(res, { produced: named + noName + notFound, note });

  return res.status(200).json({
    ok: true, asked, named, no_name: noName, not_found: notFound, failed,
    stopped: stopped || null, pending: typeof left === 'number' ? left : null,
  });
});
