/**
 * GET /api/ig-out?to=(profile|post)&url=(인스타그램 URL)&src=(article|editorial|ssr|ssr_niche|naverblog|footer|nav|funnel|spa_fallback)
 *
 * 웹 → 인스타그램 유입 계측 리다이렉트 (B-2, 2026-07).
 * 지금까지 IG 버튼이 전부 직링크라 "몇 명이 인스타로 넘어갔는지"를 알 수
 * 없었다. 모든 IG 아웃링크가 여기를 경유하며 ig_outclicks 에 1행 기록 후
 * 302 리다이렉트한다. 측정이 되어야 진성 팔로워 전환을 최적화할 수 있다.
 *
 * 안전 규칙:
 *  - instagram.com / www.instagram.com HTTPS URL만 허용 (오픈 리다이렉터 방지)
 *    → 그 외에는 홈(/)으로 리다이렉트
 *  - 로그 실패는 삼킨다 — 방문자 리다이렉트는 항상 완료 (affiliate /go 와 동일)
 *  - ip_hash = SHA256(ip + PAP_IP_HASH_SALT), salt 미설정이면 null로 기록
 *  - rl_hit(DB 영속) 레이트리밋 — 봇의 로그 오염 방지
 */

const { supabaseAdmin } = require('./_lib/supabase');
const { rateLimitStrict } = require('./_lib/rateLimit');
const { extractClientIp, hashIp, detectDeviceType, sanitizeReferrer, isLikelyBot } = require('./_lib/clickGuard');
// 2026-07-29 — 조회수 쪽에서 쓰는 강화 판별기를 아웃클릭에도 적용한다.
// clickGuard.isLikelyBot 은 2026-07-20 판본이라 그 뒤에 정리된 크롤러 목록
// (gptbot·claudebot·applebot·yeti·ahrefsbot·semrush 등)을 모른다. 두 판별기를
// OR 로 묶어 한쪽만 아는 봇도 걸러낸다.
const { isBot } = require('./_lib/botDetect');

const HOME_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://www.pap-magazine.com';
// spa_fallback (2026-07-16): 원본 IG 게시물이 없는 에디토리얼(구계정 게시분 등)의
// SPA 폴백 CTA — 프로필 전환도 아웃클릭 지표에 잡히게 한다.
// pepperit-* (2026-07-17): 페퍼릿 기사 상세 CTA(pepperit-article)·랜딩 CTA(pepperit-spa)·
// 페퍼릿 footer CTA(pepperit-footer) 아웃클릭을 PAP와 분리 집계하기 위한 소스 태그.
// 화이트리스트 밖이면 'other'로 뭉뚱그려져 주간 리포트에서 매체 분리가 안 되므로 반드시 등록.
// editorial_mid (2026-07-29): 화보 갤러리 '중간'에 삽입한 CTA. 기존 'editorial'
// 은 갤러리 맨 아래에만 있어 중간 이탈 독자에게 노출되지 않았다. 두 위치를
// 분리 집계해야 "위치를 올린 것이 실제로 전환을 늘렸는가" 를 판정할 수 있다.
// youtube (2026-07-30): 유튜브 영상 설명란의 IG 링크. 사이트 밖(외부 플랫폼)에서
// 들어오는 첫 소스라 웹 내부 유입과 반드시 분리 집계해야 한다 — "유튜브가 인스타
// 팔로워를 실제로 만들어 주는가" 는 지금까지 측정한 적이 없는 값이다.
// 2026-07-30 3종 추가 — 각각 지금까지 계측 자체가 없던 표면이다.
//   brand           브랜드 허브 1,669페이지. 화보를 보러 온 팬과 브랜드 담당자가
//                   함께 보는 표면인데 IG 경로가 푸터 직링크뿐이라 기여도 0으로 보였다.
//   ssr_article     기사 SSR. 그동안 에디토리얼과 함께 'ssr' 로 뭉뚱그려져
//                   주간 73편이 나가는 채널의 기여도가 보이지 않았다.
//   submission_done 투고 완료 화면. 사이트에서 가장 고관여한 순간(심사 대기 중)인데
//                   인스타로 가는 길이 없었다.
// ssr_film 은 같은 분리 작업의 나머지 한 조각(필름 SSR).
// 2026-08-08 — 'newsletter' 추가: 이메일의 FOLLOW @PAP_MAGAZINE 버튼이 ig-out 을
// 경유하게 바꿨다 (이메일→IG 도 플라이휠 흐름이므로 계측한다 — email.js).
const SRC_WHITELIST = new Set(['article', 'editorial', 'editorial_mid', 'ssr', 'ssr_article', 'ssr_film', 'ssr_niche', 'naverblog', 'footer', 'nav', 'funnel', 'spa_fallback', 'pepperit-article', 'pepperit-spa', 'pepperit-footer', 'youtube', 'brand', 'locale_home', 'submission_done', 'newsletter', 'boost', 'push',
  /* 2026-08-22 — 상단 진입점 (도메니코: "인스타그램 유입 최우선").
     기존 진입점은 전부 페이지 맨 아래다. 위로 올리면 어떻게 되는지 모르니
     라벨을 따로 둬서 **아래(ssr_article·article·editorial)와 직접 비교**한다.
     이게 없으면 위아래가 한 통에 섞여 판정 자체가 불가능하다. */
  'ssr_top', 'spa_top',
  /* 2026-12-14 — 웹 전용 기사의 인스타 프로필 카드 (frontend/pap-ig-card.js). 원본 게시물이 없어
     프로필로만 보낸다. 다른 진입점과 섞이지 않게 라벨을 따로 둔다. */
  'igcard', 'ssr_igcard',
  /* 2026-08-22 — 발신 채널이 IG 로 보낸 클릭 (api/_lib/igFirstLink.js).
     실측: 외부→웹 유입 30일 1,367 중 threads 560 · x 214 = 57%.
     그런데 성장 가이드라인은 이 둘을 "IG 로 보내는 파이프"로 정의한다.
     이제 같은 채널의 두 방향을 나란히 볼 수 있다 —
       threads → 웹  social_inclicks(utm_source=threads)
       threads → IG  ig_outclicks_human(src=threads) */
  'threads', 'x', 'threads_body' /* 2026-10-20 스레드 본문 인스타 링크 */,
  /* 2026-10-05 — X 본문 링크 A/B (api/_lib/xBodyLinkAb.js). 답글 링크(x)와 본문 링크(x_body)를 나란히 센다. */
  'x_body',
  /* 2026-10-15 — CTA 한 줄 A/B. 기사 트윗 'x_body'(링크만) vs 'x_body_cta'(안내 줄+링크),
     에디토리얼 부스트 트윗 'boost_x'(지금 문구) vs 'boost_x_cta'(전체 화보는 아래 링크에서). */
  'x_body_cta', 'boost_x', 'boost_x_cta',
  /* 2026-10-18 — X 다이제스트(social-digest) 프로필 링크. 이전엔 instagram.com 직링크라 0 계측. */
  'x_digest',
  /* 2026-11-26 — /archive 푸터 링크(api/seo/archive.js, 8/12 신설). 링크는 src=archive 를
     달고 나갔는데 여기 등록이 빠져 있어서 석 달 동안 'other' 로 뭉개졌다. */
  'archive',
  /* 2026-12-22 — 정적 SEO 정리 페이지 CTA (frontend/instagram-magazine.html,
     digital-magazine.html, about.html). 링크는 src=instamag·digitalmag 를 달고
     나갔는데 등록이 빠져 'other' 로 뭉개졌다. about 직링크도 ig-out 경유로 전환. */
  'instamag', 'digitalmag', 'about']);
const IG_HOSTS = new Set(['instagram.com', 'www.instagram.com']);

/* 경로형 단축 링크 /ig/:src (2026-07-30 신설).
 *
 * 왜 쿼리형(?to=&url=&src=) 을 그대로 쓰지 않나:
 *  ① 유튜브 설명란·DM 처럼 사람이 눈으로 보는 자리에 들어갈 링크라 짧아야 한다.
 *  ② 미디어킷에서 실측한 교훈 — 링크가 외부 앱을 거치면 추적성 쿼리 파라미터가
 *     지워지거나 재작성되는 일이 흔하다(2026-07-29). 경로 세그먼트는 중간
 *     매개체가 건드리지 않으므로 귀속이 살아남는다.
 * url 이 없으면 PAP 공식 프로필로 보낸다 — 오픈 리다이렉터가 되지 않도록
 * 목적지는 여기 코드에 박아 둔 값만 쓴다(쿼리로 받은 URL 은 종전대로 검증). */
const PROFILE_URL = 'https://www.instagram.com/pap_magazine';
function readPathSrc(req) {
  let pathname = '';
  try { pathname = new URL(req.url, 'https://x').pathname; } catch (_) { pathname = String(req.url || ''); }
  const seg = pathname.split('/').filter(Boolean);      // ['ig', '<src>']
  if (seg[0] !== 'ig' || !seg[1]) return '';
  return String(seg[1]).toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40);
}

/* src 판정 (2026-11-26 목요일 확장).
 * 종전엔 '등록 안 된 src' 와 'src 가 아예 없음' 이 둘 다 'other' 한 통이었다.
 * 그런데 사이트의 ig-out 링크는 **전부 src 를 달고 나간다**(api·frontend 전수 grep).
 * 즉 src 가 아예 없는 클릭은 우리 화면에서 나온 게 아니다 — 외부 옛 링크이거나
 * ig-out 을 직접 두드리는 스크립트다. 11/19~11/26 실측: 'other'·referrer '/' 가
 * 하루 18~79건, 건마다 IP 가 전부 다르고 데스크톱 100%, 3분 안에 50건씩 몰린다
 * (교훈 7 의 봇 함대 모양). 이 둘을 갈라 놓아야 다음 주에 '없음' 이 정말 그 함대인지
 * 데이터로 판정하고 걸러낼 수 있다. 기록 동작은 그대로(지우지도 막지도 않는다).
 *   ''       → 'nosrc'  (src 파라미터·경로 세그먼트 둘 다 없음)
 *   등록됨   → 그대로
 *   그 외    → 'other'  (모르는 이름 — 화이트리스트 등록 누락 신호) */
function classifySrc(srcRaw) {
  const s = String(srcRaw == null ? '' : srcRaw).trim().toLowerCase();
  if (!s) return 'nosrc';
  return SRC_WHITELIST.has(s) ? s : 'other';
}

/* 소문자로 뭉개진 요청 = 사람이 아니다 (2026-12-03 목요일 확장).
 *
 * [근거] 우리 페이지는 ig-out 링크를 encodeURIComponent 로 만든다 → 이스케이프는
 * 언제나 대문자(%3A%2F)이고 숏코드는 원래 대소문자 그대로(DgJ8cj5GZqI)다.
 * 그런데 11/10 부터 'url 전체가 소문자' 인 클릭이 들어온다 — 숏코드 dgj8cj5gzqi.
 * 인스타 숏코드는 대소문자를 가리므로 이 주소는 깨진 게시물이고, 사람의 브라우저는
 * 링크를 소문자로 바꾸지 않는다. 실측(10일): 이런 목적지 3,348개 전부 대소문자 섞인
 * 진짜 짝이 있었고, 6주간 0건이던 것이 11/23 주에 인간필터 뷰 /p/ 클릭 2,261 중
 * 1,101(49%)을 차지했다. 11/28 12~14시(KST) 에는 클릭마다 IP·목적지가 전부 다른
 * 842건이 몰렸다. UA 는 평범한 브라우저 문자열이라 UA 목록으로는 못 잡는다.
 *
 * 판정(둘 다여야 봇):
 *  ① 목적지가 게시물(/p|reel|tv/)이고 숏코드에 영문자가 있는데 대문자가 하나도 없다
 *  ② 원래 요청의 url 값에 '대문자 이스케이프'가 없다 (우리 링크 모양이 아니다)
 * ② 덕분에, 진짜로 소문자뿐인 숏코드(드물다)를 사람이 우리 링크로 누르면 %3A 가
 * 대문자로 남아 있으니 그대로 기록된다. 봇이면 크롤러와 같이 리다이렉트만 하고
 * 기록하지 않는다(지우는 게 아니라 안 적는 것 — 2026-07-20 크롤러 규칙과 같은 자리). */
function isLowercasedReplay(req, dest) {
  const m = /\/(?:p|reel|tv)\/([^/]+)/.exec(String(dest || ''));
  if (!m) return false;
  const code = m[1];
  if (!/[a-z]/.test(code) || /[A-Z]/.test(code)) return false;   // ①
  const raw = String(req.url || '');
  const qi = raw.indexOf('?');
  const qs = qi >= 0 ? raw.slice(qi + 1) : '';
  const um = /(?:^|&)url=([^&]*)/.exec(qs);
  const enc = um ? um[1] : '';
  if (/%(?:[0-9A-F][A-F]|[A-F][0-9A-F])/.test(enc)) return false; // ② 우리 링크 모양
  return true;
}

/** instagram.com URL만 통과. 쿼리스트링(igshid 등 추적 노이즈)은 제거. */
function normalizeIgUrl(raw) {
  if (!raw) return null;
  let u;
  try { u = new URL(String(raw)); } catch (_) { return null; }
  if (u.protocol !== 'https:') return null;
  if (!IG_HOSTS.has(u.hostname.toLowerCase())) return null;
  return 'https://www.instagram.com' + u.pathname;
}

async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).send('Method not allowed');
  }
  // 리다이렉트 목적지가 바뀔 수 있으니 캐시 금지 (/go 와 동일 방침)
  res.setHeader('Cache-Control', 'no-store, max-age=0');

  // 봇/스크립트의 로그 오염 방지 — DB 영속 rl_hit (분당 60회/IP)
  if (await rateLimitStrict(req, res, { limit: 60, windowMs: 60000 }, 'ig_out')) return;

  const pathSrc = readPathSrc(req);
  // 경로형(/ig/:src)은 url 없이 오므로 공식 프로필을 기본 목적지로 쓴다.
  const dest = normalizeIgUrl(req.query.url) || (pathSrc ? PROFILE_URL : null);
  if (!dest) {
    return res.redirect(302, HOME_URL);
  }

  // 크롤러는 리다이렉트만, 로그 제외 (2026-07-20 — 7/16 대량 발행 때 'ssr'
  // 소스 1000회 스파이크가 크롤러발 허수였던 교훈. 사람 지표만 남긴다)
  // 2026-07-29 보강 — 위 필터가 있는데도 7/25~26 에 스파이크가 또 났다
  //   (7/26 1352회 · 고유 IP 978개 · IP당 1.4회 · 데스크톱 92%).
  //   평소 사람 트래픽은 IP 20~60개가 각 2.5~6회, 모바일 우세다. 즉 UA 목록이
  //   낡아 새 크롤러를 놓친 것. botDetect.isBot(조회수 쪽에서 검증된 최신 목록)을
  //   OR 로 함께 태운다.
  const _ua = req.headers['user-agent'];
  if (isLikelyBot(_ua) || isBot(_ua)) {
    return res.redirect(302, dest);
  }
  // 2026-12-03 — 링크를 소문자로 뭉갠 클라이언트(위 isLowercasedReplay 주석)도 기록 제외
  if (isLowercasedReplay(req, dest)) {
    return res.redirect(302, dest);
  }

  // 쿼리 우선, 없으면 경로 세그먼트 (외부 앱이 쿼리를 지워도 귀속이 남는다)
  const srcRaw = String(req.query.src || pathSrc || '').toLowerCase();
  const src = classifySrc(srcRaw);

  const toRaw = String(req.query.to || '').toLowerCase();
  const toType = (toRaw === 'profile' || toRaw === 'post')
    ? toRaw
    : (/\/(p|reel|tv)\//.test(dest) ? 'post' : 'profile'); // 파라미터 누락 시 URL로 추론

  try {
    const { error } = await supabaseAdmin.from('ig_outclicks').insert({
      src: src,
      to_type: toType,
      target_url: dest.slice(0, 500),
      referrer_path: sanitizeReferrer(req.headers['referer'] || req.headers['referrer']),
      device_type: detectDeviceType(req.headers['user-agent']),
      ip_hash: hashIp(extractClientIp(req)), // salt 미설정 시 null
      // 2026-07-29 — UA 를 남긴다. 브라우저 UA 로 위장한 스크래퍼는 목록 기반
      // 필터로는 못 잡으므로, 다음에 스파이크가 나면 실제 UA 를 보고 정확한
      // 규칙을 만들기 위한 근거를 확보한다. 200자 절단.
      user_agent: (typeof _ua === 'string' && _ua) ? _ua.slice(0, 200) : null,
    });
    if (error) console.warn('[ig-out] click insert failed', error.message);
  } catch (e) {
    console.warn('[ig-out] click insert threw', e && e.message);
  }

  return res.redirect(302, dest);
}

module.exports = handler;
module.exports.classifySrc = classifySrc;
module.exports.SRC_WHITELIST = SRC_WHITELIST;
module.exports.isLowercasedReplay = isLowercasedReplay;
