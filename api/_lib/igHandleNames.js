/**
 * 인스타 아이디 → 표시 이름(실명 후보) 조회 헬퍼 (2026-12-14)
 *
 * 왜 있나: 2025년 6월 이전 화보의 크레딧 이름은 인스타 아이디를 붙여 쓴 것이라
 * (@leowhicher → "Leowhicher") models.com 이름 검색에 걸리지 않는다.
 * 아이디의 공개 '표시 이름'을 받아 ig_handle_names 표(마이그레이션 199)에 적어 둔다.
 * 부르는 쪽: api/cron/ig-handle-names.js
 *
 * ■ 호출 한도가 이 파일의 제1 관심사다
 *   business_discovery 는 PAP 앱의 호출 한도를 셀럽 속보·인스타 동기화와 나눠 쓴다.
 *   2026-10-20 에는 하루에 code 4(앱 한도)가 8번 걸렸다. 이 작업은 급하지 않으므로
 *   한도 근처면 즉시 물러난다: 응답의 X-App-Usage 가 문턱을 넘거나 한도 오류가 오면
 *   그 회차를 멈추고, 아이디는 실패로 치지 않는다(다음 회차가 다시 묻는다).
 *
 * ■ 못 찾음과 고장을 가른다
 *   개인 계정·없는 계정은 business_discovery 가 code 110 으로 거절한다. 이건 고장이
 *   아니라 '답이 없음'이라 not_found 로 닫는다. 그 밖의 오류만 재시도한다.
 *
 * 주의: 이 파일의 문자열은 영어로 둔다(tests/ui-i18n-coverage 가 _lib 의 한글 리터럴을
 * 사전에서 찾는다). 설명은 주석에만 쓴다.
 */

'use strict';

const IG_API = 'https://graph.facebook.com/v25.0';

/* 인스타 아이디 규칙: 영문 소문자·숫자·점·밑줄, 30자 이하.
   fields 문자열에 그대로 끼워 넣으므로 이 검사를 통과한 값만 쓴다. */
const USERNAME_RE = /^[a-z0-9._]{1,30}$/;

/* 한도 계열 오류 코드: 4(앱) · 17(사용자) · 32(페이지) · 613(사용자 지정) · 80001/80002(BUC) */
const RATE_LIMIT_CODES = [4, 17, 32, 613, 80001, 80002];

/* 표시 이름에 섞여 있으면 사람 이름으로 보지 않는 말 */
const ROLE_WORD_RE = /\b(photograph(er|y)?|photo|foto|studio|studios|official|makeup|make up|mua|stylist|styling|model|models|agency|management|mgmt|magazine|creative|director|artist|hair|beauty|film|films|video|design|designer|production|productions|archive|world|club|shop|store|brand|atelier|team|page|account)\b/i;

function normalizeHandle(raw) {
  const h = String(raw == null ? '' : raw).trim().replace(/^@+/, '').toLowerCase();
  return USERNAME_RE.test(h) ? h : '';
}

function isValidIgUsername(h) {
  return typeof h === 'string' && USERNAME_RE.test(h);
}

/**
 * Graph API 오류를 네 갈래로 나눈다.
 * @returns {'rate_limit'|'auth'|'not_found'|'error'}
 */
function classifyDiscoveryError(err, httpStatus) {
  const e = err || {};
  const code = Number(e.code);
  const sub = Number(e.error_subcode);
  const msg = String(e.message || '');
  if (RATE_LIMIT_CODES.includes(code) || /request limit|rate limit|too many calls/i.test(msg)) return 'rate_limit';
  if (code === 190 || code === 102 || httpStatus === 401) return 'auth';
  if (code === 110 || sub === 2207013 || /cannot be found|invalid user id/i.test(msg)) return 'not_found';
  return 'error';
}

/**
 * X-App-Usage / X-Business-Use-Case-Usage 머리글이 문턱(%)을 넘었는가.
 * 머리글이 없거나 못 읽으면 false (모르는 걸 아는 척하지 않는다. 한도 오류가 따로 막는다).
 */
function usageTooHigh(headerValue, threshold) {
  if (!headerValue) return false;
  const limit = Number(threshold) || 50;
  let parsed;
  try { parsed = JSON.parse(headerValue); } catch (_) { return false; }
  const rows = [];
  (function collect(v) {
    if (!v || typeof v !== 'object') return;
    if (Array.isArray(v)) { v.forEach(collect); return; }
    if ('call_count' in v || 'total_time' in v || 'total_cputime' in v) { rows.push(v); return; }
    Object.keys(v).forEach((k) => collect(v[k]));
  })(parsed);
  return rows.some((r) => ['call_count', 'total_time', 'total_cputime']
    .some((k) => Number(r[k]) >= limit));
}

/**
 * 표시 이름에서 이름 후보만 남긴다.
 * "Leo Whicher | Photographer" → "Leo Whicher", 꾸밈 글꼴(수학 기호 알파벳)은 NFKC 로 편다.
 */
function cleanDisplayName(raw) {
  let s = String(raw == null ? '' : raw);
  try { s = s.normalize('NFKC'); } catch (_) { /* 구형 런타임 */ }
  const parts = s
    .split(/\p{Extended_Pictographic}|[|•·\/,(\[{:@~*_#]|\s[-–—]\s/u)
    .map((p) => p.replace(/[^\p{L}\p{M}'.\- ]/gu, ' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  if (!parts.length) return '';
  /* 직함이 앞에 오는 경우("Photographer | Leo Whicher")를 위해 사람 이름처럼 보이는 조각을 먼저 고른다 */
  const person = parts.find((p) => looksLikeRealName(p));
  return (person || parts[0]).slice(0, 80);
}

/** 라틴 문자 2~4 단어이고 직함·가게 말이 없으면 사람 이름으로 본다. */
function looksLikeRealName(clean) {
  const s = String(clean || '').trim();
  if (!/^[A-Za-zÀ-ɏ][A-Za-zÀ-ɏ'.\-]*( [A-Za-zÀ-ɏ][A-Za-zÀ-ɏ'.\-]*){1,3}$/.test(s)) return false;
  if (ROLE_WORD_RE.test(s)) return false;
  return true;
}

/**
 * 아이디 하나의 표시 이름을 묻는다. 던지지 않는다.
 * @returns {Promise<{kind:'ok'|'not_found'|'rate_limit'|'auth'|'error', name?:string, error?:string, usageHigh:boolean}>}
 */
async function fetchIgDisplayName(username, opts) {
  const o = opts || {};
  const doFetch = o.fetchImpl || fetch;
  const threshold = o.usageThreshold || 50;
  if (!isValidIgUsername(username)) return { kind: 'not_found', error: 'invalid username', usageHigh: false };
  if (!process.env.IG_ACCESS_TOKEN || !process.env.IG_USER_ID) {
    return { kind: 'auth', error: 'IG env not set', usageHigh: false };
  }
  const fields = 'business_discovery.username(' + username + '){username,name}';
  const url = IG_API + '/' + process.env.IG_USER_ID
    + '?fields=' + encodeURIComponent(fields) + '&access_token=' + process.env.IG_ACCESS_TOKEN;
  let r;
  try {
    r = await doFetch(url, { signal: AbortSignal.timeout(15000) });
  } catch (e) {
    return { kind: 'error', error: String((e && e.name) || 'fetch failed').slice(0, 80), usageHigh: false };
  }
  const hdr = (name) => (r.headers && typeof r.headers.get === 'function' ? r.headers.get(name) : null);
  const usageHigh = usageTooHigh(hdr('x-app-usage'), threshold)
    || usageTooHigh(hdr('x-business-use-case-usage'), threshold);
  const j = await r.json().catch(() => ({}));
  if (!r.ok || (j && j.error)) {
    const kind = classifyDiscoveryError(j && j.error, r.status);
    const msg = String((j && j.error && j.error.message) || ('HTTP ' + r.status)).slice(0, 160);
    return { kind, error: msg, usageHigh };
  }
  const d = (j && j.business_discovery) || {};
  return { kind: 'ok', name: typeof d.name === 'string' ? d.name : '', usageHigh };
}

module.exports = {
  USERNAME_RE, RATE_LIMIT_CODES,
  normalizeHandle, isValidIgUsername, classifyDiscoveryError, usageTooHigh,
  cleanDisplayName, looksLikeRealName, fetchIgDisplayName,
};
