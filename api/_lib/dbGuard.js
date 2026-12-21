/**
 * PAP Magazine — 페이지 그리기(SSR)용 DB 안전장치: 짧은 시간 제한 + 회로 차단기 (2026-12-21)
 *
 * 왜: 12/19 10:35 KST, 주소를 계속 바꾸는 긁어가기 로봇이 기사·화보 페이지를 평소의 약 20배로 열었다.
 * 페이지마다 DB 를 여러 번 읽는데, DB 가 느려지자 요청이 줄줄이 쌓였다(statement timeout 615건).
 * 결국 DB 가 굳어 10:39~15:09 KST 4시간 30분 동안 사이트·크론 전체가 멈췄다.
 * 11/03 에도 같은 모양으로 멈췄다(볼트 45_Business 2026-11-03, 2026-12-19 기록).
 * 봇 차단(Bot Protection Challenge)은 9월에 해 봤지만 네이버·Claude 만 막고 가정용 IP 로봇은 못 잡았다.
 *
 * 그래서 막는 쪽을 '로봇'이 아니라 'DB 앞'에 둔다:
 *  ① 시간 제한: 페이지용 DB 요청은 SSR_DB_TIMEOUT_MS(기본 8초) 안에 답이 없으면 끊는다.
 *     평소 이 조회들은 0.02~0.03초다. 8초를 넘으면 이미 DB 가 아픈 것이다.
 *  ② 회로 차단기: 짧은 시간(20초)에 실패가 5번 쌓이면 30초 동안 DB 로 아예 보내지 않고
 *     바로 '503 장애' 로 답한다. 쌓이는 요청이 DB 를 마저 눌러 죽이는 것을 끊는다.
 *     30초 뒤 한 번만 시험 삼아 보내 보고, 되면 다시 연다.
 *  페이지 쪽은 이미 장애를 503 + Retry-After 로 답한다(_lib/dbOutage.js). 구글은 503 을 '잠깐 고장'으로
 *  읽어 색인에서 빼지 않는다. 사람에게는 '잠시 후 다시' 화면이 잠깐 보인다 — 4시간 멈춤보다 낫다.
 *
 * 범위: 페이지 그리기(기사·화보·브랜드)만. 크론·관리자·쓰기는 기존 supabaseAdmin 그대로(긴 작업이 있다).
 * 한계: 차단기는 인스턴스(서버 한 대)마다 따로 돈다. 그래도 한 대가 동시에 여러 요청을 받으므로 빨리 걸린다.
 */
'use strict';

const num = (v, d) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : d; };
const DEFAULTS = Object.freeze({
  timeoutMs: num(process.env.SSR_DB_TIMEOUT_MS, 8000),
  failThreshold: num(process.env.SSR_DB_FAIL_THRESHOLD, 5),
  windowMs: num(process.env.SSR_DB_FAIL_WINDOW_MS, 20000),
  openMs: num(process.env.SSR_DB_OPEN_MS, 30000),
});

/** 회로 차단기 상태 (테스트에서 now 를 주입한다) */
function createBreaker(opts) {
  const o = Object.assign({}, DEFAULTS, opts || {});
  const now = o.now || (() => Date.now());
  let fails = [];          // 실패 시각들 (windowMs 안의 것만 유지)
  let openUntil = 0;       // 이 시각까지 차단
  let probing = false;     // 차단 뒤 시험 요청이 나가 있는가
  return {
    opts: o,
    /** 지금 보내도 되는가. 차단 중이면 false. 차단이 끝났으면 시험 1건만 허용. */
    allow() {
      const t = now();
      if (t < openUntil) return false;
      if (openUntil && !probing) { probing = true; return true; }   // 반쯤 열림: 시험 1건
      if (openUntil && probing) return false;                        // 시험 결과 기다리는 중
      return true;
    },
    success() { fails = []; openUntil = 0; probing = false; },
    failure() {
      const t = now();
      if (probing) { probing = false; openUntil = t + o.openMs; return; }   // 시험 실패 → 다시 차단
      fails = fails.filter((x) => t - x < o.windowMs);
      fails.push(t);
      if (fails.length >= o.failThreshold) {
        openUntil = t + o.openMs; fails = [];
        try { console.warn('[dbGuard] 회로 차단 ' + Math.round(o.openMs / 1000) + '초 — DB 실패 ' + o.failThreshold + '회/' + Math.round(o.windowMs / 1000) + '초'); } catch (_) {}
      }
    },
    state() { const t = now(); return t < openUntil ? 'open' : (openUntil ? 'half-open' : 'closed'); },
  };
}

/** DB 가 아프다는 응답인가: 5xx(522·520·503·504 등), 408. 4xx(없음·권한)는 DB 탓이 아니다. */
function isBadStatus(status) { return status >= 500 || status === 408; }

/** 차단 중일 때 돌려줄 가짜 응답 — supabase-js 가 error 로 읽고, 페이지는 503 장애 화면을 낸다. */
function circuitOpenResponse() {
  return new Response(JSON.stringify({ message: 'DB circuit open (dbGuard)', code: 'CIRCUIT_OPEN', details: null, hint: null }),
    { status: 503, headers: { 'content-type': 'application/json' } });
}

/**
 * supabase-js 의 global.fetch 로 넣을 fetch.
 * @param {object} [opts] { timeoutMs, failThreshold, windowMs, openMs, now, baseFetch }
 */
function createGuardedFetch(opts) {
  const breaker = createBreaker(opts);
  const baseFetch = (opts && opts.baseFetch) || ((...a) => fetch(...a));
  const guarded = async function guardedFetch(input, init) {
    if (!breaker.allow()) return circuitOpenResponse();
    const signals = [AbortSignal.timeout(breaker.opts.timeoutMs)];
    if (init && init.signal) signals.push(init.signal);
    const signal = signals.length > 1 && AbortSignal.any ? AbortSignal.any(signals) : signals[0];
    try {
      const res = await baseFetch(input, Object.assign({}, init, { signal }));
      if (isBadStatus(res.status)) breaker.failure(); else breaker.success();
      return res;
    } catch (e) {
      breaker.failure();
      throw e;
    }
  };
  guarded.breaker = breaker;
  return guarded;
}

module.exports = { createBreaker, createGuardedFetch, isBadStatus, circuitOpenResponse, DEFAULTS };
