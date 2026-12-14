/**
 * 실패하면 다시 묻는다 — api/_lib/askAgain.js (2026-12-14)
 *
 * [사건] 12/14 월요일 주간 뉴스가 통째로 안 나갔다. 모델이 낸 JSON 이 구조부터 깨져 있었고
 *   (항목 사이 쉼표 누락, 3,047번째 글자), 복구 계단(jsonRepair)은 구조가 깨진 응답을 고치지 않는다.
 *   그런데 주간 크론은 한 번 묻고 끝이었다. 다음 기회는 일주일 뒤다.
 *   최근 13주 중 10주가 "복구해서 겨우 통과"였다. 언젠가 터질 일이었다.
 *
 * [무엇] 같은 질문을 몇 번 더 묻는다. 모델의 흠은 매번 다르게 나오므로 다시 물으면 대개 된다.
 *   - 시간이 모자라면(budgetOk 가 false) 더 묻지 않는다. 함수 상한을 넘기면 아무것도 못 남긴다.
 *   - 다시 물어도 소용없는 오류(shouldRetry 가 false)는 바로 던진다. 예: 열쇠 오류, 잔액 부족.
 *   - 몇 번째에 됐는지 돌려준다. 호출부가 기록에 남긴다(조용히 고치지 않는다).
 */
'use strict';

/**
 * @param {number} times 최대 시도 횟수 (1 이상)
 * @param {() => Promise<any>} fn 시도할 일. (n) 으로 몇 번째인지 받는다
 * @param {{budgetOk?:()=>boolean, shouldRetry?:(e:Error)=>boolean, onFail?:(n:number, e:Error)=>void}} [opts]
 * @returns {Promise<{value:any, attempts:number}>}
 */
async function askAgain(times, fn, opts) {
  const max = Math.max(1, Number(times) || 1);
  const o = opts || {};
  let lastErr = new Error('askAgain: 시도하지 못함');
  for (let n = 1; n <= max; n++) {
    if (n > 1 && typeof o.budgetOk === 'function' && !o.budgetOk()) break;
    try {
      return { value: await fn(n), attempts: n };
    } catch (e) {
      lastErr = e;
      if (typeof o.onFail === 'function') { try { o.onFail(n, e); } catch (_) { /* 기록 실패는 무시 */ } }
      if (typeof o.shouldRetry === 'function' && !o.shouldRetry(e)) break;
    }
  }
  throw lastErr;
}

/** Claude API 가 4xx 로 거절한 것은 다시 물어도 같다(열쇠·잔액·요청 모양). 429 는 잠깐 뒤면 될 수 있어 다시 묻는다. */
function retryableModelError(e) {
  const m = String((e && e.message) || e);
  const hit = m.match(/^Claude (\d{3})\b/);
  if (!hit) return true;                 // 파싱 실패·검증 실패·시간 초과·5xx 밖의 것
  const code = Number(hit[1]);
  return code === 429 || code >= 500;
}

module.exports = { askAgain, retryableModelError };
