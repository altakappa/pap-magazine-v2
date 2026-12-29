/**
 * PAP Magazine — 많은 주소를 '정해진 속도로' 두드리고, 애매한 실패는 천천히 한 번 더 본다 (2026-12-29)
 *
 * 왜: image-link-check 가 12/21 919건 · 12/28 1,317건(52%)을 '깨짐' 으로 셌다. 그 전 석 달은 거의 0건.
 * 12/28 분을 저장소 로그와 맞춰 보니 통과한 1,229건은 초당 약 55건으로 일정했고, 나머지는 로그에
 * 도착하지도 않았다. 그 주소 30개를 천천히 열자 30개 전부 206 image/jpeg 였다.
 * 동시 20 만 정하고 초당 몇 건인지는 정하지 않아서, 답이 빨라지면 두드리는 속도도 같이 빨라졌다.
 *
 * 규칙: ① 시작 간격을 ratePerSec 로 묶는다(동시 개수와 별개) ② 확정이 아닌 실패만 모아
 * 잠깐 쉬고 retryRatePerSec 로 한 번 더 본다 ③ 시간이 모자라 못 본 것은 '정상' 이 아니라 unchecked 다.
 */
'use strict';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** 한 바퀴. deadline(ms 시각)이 지나면 새로 시작하지 않는다. 반환: 못 본 주소 목록. */
async function runPass(items, visit, { concurrency, ratePerSec, deadline }) {
  const gap = 1000 / ratePerSec;
  let cursor = 0;
  let nextAt = Date.now();
  async function worker() {
    while (cursor < items.length) {
      const at = Math.max(Date.now(), nextAt);
      if (at >= deadline) return;
      const item = items[cursor++];
      nextAt = at + gap;
      const ms = at - Date.now();
      if (ms > 0) await wait(ms);
      await visit(item);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
  return items.slice(cursor);
}

/**
 * @param {string[]} urls
 * @param {(url:string)=>Promise<string|null>} probe  null=정상, 문자열=실패 사유
 * @param {object} o { isDefinite, concurrency, ratePerSec, deadline, retryConcurrency, retryRatePerSec, retryPauseMs, retryDeadline }
 * @returns {{failures: Map<string,string>, checked:number, unchecked:number, recovered:number}}
 */
async function pacedCheck(urls, probe, o) {
  const failures = new Map();
  const left = await runPass(urls, async (u) => {
    const reason = await probe(u);
    if (reason) failures.set(u, reason);
  }, { concurrency: o.concurrency, ratePerSec: o.ratePerSec, deadline: o.deadline });

  let recovered = 0;
  const again = Array.from(failures.keys()).filter((u) => !o.isDefinite(failures.get(u)));
  if (again.length && Date.now() + o.retryPauseMs < o.retryDeadline) {
    await wait(o.retryPauseMs);
    await runPass(again, async (u) => {
      const reason = await probe(u);
      if (reason) failures.set(u, reason);
      else { failures.delete(u); recovered++; }
    }, { concurrency: o.retryConcurrency, ratePerSec: o.retryRatePerSec, deadline: o.retryDeadline });
  }
  return { failures, checked: urls.length - left.length, unchecked: left.length, recovered };
}

/** 사유별 개수 — 'HTTP 429 1307 · timeout 3' (많은 순, 최대 4종) */
function countReasons(reasons) {
  const n = new Map();
  for (const r of reasons) n.set(r, (n.get(r) || 0) + 1);
  return Array.from(n.entries()).sort((a, b) => b[1] - a[1]).slice(0, 4)
    .map(([r, c]) => r + ' ' + c).join(' · ');
}

module.exports = { pacedCheck, runPass, countReasons };
