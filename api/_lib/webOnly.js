/**
 * PAP Magazine — 웹 전용 기사(articles.web_only) 공용 도우미 (2026-12-13)
 *
 * 도메니코: "웹사이트 전용 기사들은 홈화면에는 띄우지 말고 아티클 페이지에서만 볼 수 있게."
 * web_only = true 인 기사는 홈 '최신기사' 캐러셀에서만 빠진다(목록·상세·검색·사이트맵은 그대로).
 *
 * 왜 '열이 없을 때 다시 읽기' 가 필요한가
 * ─────────────────────────────────────────────────────────────
 * 마이그레이션 198 이 DB 에 적용되기 전에 코드가 먼저 배포되면, select 에 web_only 가
 * 들어간 순간 PostgREST 가 42703(없는 열) 으로 거부한다. 그러면 /api/articles 전체가
 * 500 이 되어 홈·목록·상세가 한꺼번에 빈 화면이 된다. 그래서 그 오류일 때만
 * web_only 를 빼고 한 번 더 읽는다(그동안은 모든 기사가 web_only=false 로 취급된다).
 */

const COL = 'web_only';

/* 이 오류가 'web_only 열이 아직 없다' 는 뜻인가 */
function isMissingWebOnly(err) {
  if (!err) return false;
  const msg = String(err.message || '') + ' ' + String(err.details || '') + ' ' + String(err.hint || '');
  return (err.code === '42703' || err.code === 'PGRST204' || /column/i.test(msg)) && msg.indexOf(COL) !== -1;
}

/* select 문자열에서 web_only 만 뺀다 */
function stripWebOnly(cols) {
  return String(cols).split(',').map(function (s) { return s.trim(); })
    .filter(function (s) { return s && s !== COL; }).join(',');
}

/**
 * run(withWebOnly) 는 supabase 쿼리(thenable)를 돌려준다.
 * 먼저 true 로 돌리고, web_only 열이 없다는 오류면 false 로 한 번 더 돌린다.
 */
async function withWebOnlyFallback(run) {
  const first = await run(true);
  if (first && first.error && isMissingWebOnly(first.error)) {
    console.error('[webOnly] articles.web_only 열 없음 — 마이그레이션 198 미적용. web_only 없이 다시 읽음');
    return run(false);
  }
  return first;
}

/* 관리자 입력값 → boolean (체크박스·문자열·숫자 모두 허용). undefined 면 undefined. */
function normalizeWebOnly(v) {
  if (v === undefined) return undefined;
  return v === true || v === 'true' || v === 1 || v === '1' || v === 'on';
}

module.exports = { COL, isMissingWebOnly, stripWebOnly, withWebOnlyFallback, normalizeWebOnly };
