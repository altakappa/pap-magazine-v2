/**
 * 계정 조회(business_discovery) 실패를 '게시물 없음' 과 갈라 센다.
 * (2026-12-15 화요일 견고화)
 *
 * 사고: 메타 토큰이 12/10 06:16 UTC 부터 12/14 03:20 UTC 까지 죽어 있는 동안
 * competitor-watch 는 계정 7곳 조회가 전부 실패했는데도 `if (acc.error) continue`
 * 로 조용히 건너뛰고 '24시간 내 경쟁사 게시물 없음' · ok=true 를 적었다.
 * 12/07 주 '게시물 없음' 44회 (평소 주 0~14회). 같은 토큰을 쓰는 sync-pepperit 은
 * 시끄럽게 죽었는데 이 크론만 '성공' 이었다 — 교훈 1(돌았다 ≠ 했다).
 *
 * 규칙: 실패한 계정은 사유와 함께 센다. 전부 실패면 호출부가 5xx 로 끝내
 * cron_runs.ok=false 가 되게 한다(크론 연속실패 감시가 볼 수 있게).
 * 일부만 실패하면 종전처럼 계속 돌고 note 에 개수와 첫 사유만 남긴다.
 */
'use strict';

// 사유는 Graph API 응답 본문에서 온다 — 토큰류는 기록 전에 가린다 (sync-instagram scrubSecret 과 같은 규칙)
function scrub(s) {
  return String(s || '')
    .replace(/(access_token|token|bearer|api[_-]?key|secret|password)([=:"'\s]+)[A-Za-z0-9._\-]{8,}/gi, '$1$2[가림]');
}

function createTally() { return { total: 0, failed: [] }; }

/** discover(handle, limit) 를 부르고 결과를 센다. 실패면 null, 성공이면 acc. 던지지 않는다. */
async function discoverTracked(discover, tally, handle, limit) {
  tally.total += 1;
  try {
    const acc = await discover(handle, limit);
    if (!acc || acc.error) {
      tally.failed.push({ handle, reason: scrub((acc && acc.error) || '빈 응답').slice(0, 120) });
      return null;
    }
    return acc;
  } catch (e) {
    tally.failed.push({ handle, reason: scrub((e && e.message) || e).slice(0, 120) || '예외' });
    return null;
  }
}

function allFailed(tally) { return !!tally && tally.total > 0 && tally.failed.length === tally.total; }

/** note 조각. 실패 0 이면 빈 문자열(종전 note 그대로). */
function tallyNote(tally) {
  if (!tally || !tally.failed.length) return '';
  const f = tally.failed[0];
  return ' · 계정조회 실패 ' + tally.failed.length + '/' + tally.total
    + ' [' + f.handle + ': ' + String(f.reason).slice(0, 80) + ']';
}

module.exports = { createTally, discoverTracked, allFailed, tallyNote, _scrub: scrub };
