'use strict';
/**
 * 경쟁사 브리핑 응답이 끝까지 안 온 날, 온전한 항목만 건진다 (2026-12-07).
 *
 * 사건: competitor-watch 가 12/2 부터 하루 1~8회 500 으로 죽었다
 * (12/6 12회 중 8회, 12/7 11회 중 7회). 오류는 전부 같은 모양이다.
 *   "배열 파싱 실패 ... Expected ',' or '}' after property value ... \"마블 내한 패션\"]…"
 * 깨진 자리가 매번 keywords 배열의 닫는 `]` 바로 뒤이고, 그 뒤에 글자가 없다.
 * 바깥 배열의 닫는 `]` 가 응답에 없다는 뜻이다. parseJsonArray 는 첫 `[` 부터
 * 마지막 `]` 까지 자르므로, 마지막 `]` 가 항목 안쪽 keywords 의 것이면 반드시 깨진다.
 * 12/2 는 Claude 모델을 claude-sonnet-5-5 로 바꾼 날이다(fb434b00). 새 모델의 답이
 * 길어져 max_tokens 1800 에서 잘린 것으로 본다(추정. 그래서 stop_reason 을 note 에 남긴다).
 *
 * 그 회차에는 앞에 온전히 온 항목 1~2건까지 통째로 버려졌고, 뒤에 있는
 * IndexNow 재핑도 같이 빠졌다.
 *
 * 하는 일: 중괄호만 세서 최상위에서 닫힌 `{...}` 만 모은다(jsonRepair.parseJsonLines).
 * 닫는 괄호를 지어내지 않는다. 잘린 마지막 항목은 버린다.
 * 하나도 못 건지면 null 을 돌려주고, 부르는 쪽은 원래 오류를 그대로 던진다(삼키지 않는다).
 */
const { parseJsonLines } = require('./jsonRepair');

/** @returns {Array<object>|null} title 이 있는 온전한 항목들. 없으면 null */
function salvageBriefing(text) {
  let r;
  try { r = parseJsonLines(String(text || ''), 'competitor-watch'); } catch (_) { return null; }
  const items = (r.value || []).filter((it) => it && typeof it === 'object' && !Array.isArray(it)
    && typeof it.title === 'string' && it.title.trim());
  return items.length ? items : null;
}

module.exports = { salvageBriefing };
