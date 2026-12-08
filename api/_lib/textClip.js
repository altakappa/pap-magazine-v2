/**
 * 글자 수 자르기 — 이모지를 반으로 가르지 않는다 (2026-12-08 화요일 견고화).
 *
 * JS 의 .slice(0, n) 은 UTF-16 칸 단위라 이모지(두 칸짜리)의 가운데를 자를 수 있다.
 * 반쪽 이모지(짝 없는 서러게이트)는 JSON.stringify 가 "\ud83d" 로 내보내고,
 * Postgres 는 그 json 을 통째로 거절한다:
 *   invalid input syntax for type json · Unicode low surrogate must follow a high surrogate.
 * 실측: competitor_watch_ig · pepperit_watch_ig 저장이 12/07 04:07 UTC 이후 0건,
 * 경쟁사 광고 알림 09시 회차가 이것 때문에 빠졌다(cron note 'store_failed').
 *
 * clipText(s, n): n 칸 안에서 자르고, 결과에 남은 짝 없는 서러게이트를 모두 지운다.
 */
'use strict';

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

function dropLoneSurrogates(s) {
  return String(s == null ? '' : s).replace(LONE_SURROGATE, '');
}

function clipText(s, n) {
  const str = String(s == null ? '' : s);
  return dropLoneSurrogates(n == null ? str : str.slice(0, Math.max(0, n)));
}

module.exports = { clipText, dropLoneSurrogates };
