'use strict';
/**
 * PAP · 페퍼릿 레이아웃 브랜드 레지스트리 — 인스타 스튜디오 (2026-12-07 신설)
 *
 * 도메니코: "PAP와 페퍼릿의 레이아웃을 이미지나 영상위에 얹어서 인스타그램에
 * 올리는 어플리케이션이야."
 *
 * 합성 엔진은 이미 다 있었다 — 이미지는 instaComposite(sharp), 영상은
 * videoOverlay(ffmpeg). 빠져 있던 건 "어느 브랜드로 얹느냐" 였다:
 * instaComposite 가 pap-logo-white.png 를 기본값으로 박아 두고 있었고,
 * 선택지가 아예 없었다. 이 파일이 그 하나뿐인 길을 표로 바꾼다.
 *
 * ── 게시 권한은 브랜드마다 다르다 ─────────────────────────────
 * 인스타 자격증명(IG_USER_ID / IG_ACCESS_TOKEN)은 @pap_magazine 한 쌍뿐이다.
 * 페퍼릿 계정 토큰은 없다 — 도메니코 2026-12-07: "게시는 에디터가 직접".
 * 그래서 페퍼릿은 canPublish=false 이고 결과물을 다운로드로만 내준다.
 * 나중에 페퍼릿 토큰이 생기면 이 표에 두 줄 더하는 일이 된다(아래 주석 참고).
 *
 * ⚠️ 자동 발행 경로는 여기에도, 스튜디오 어디에도 없다. 게시는 사람이 화면에서
 *    버튼을 눌렀을 때만 일어난다(api/studio/publish.js). CLAUDE.md 절대 규칙.
 */

const { NUM_RANGES } = require('./instaLogoSettings');

/* 캔버스 기준 폭. instaComposite 의 CANVAS_W 와 같은 값이어야 한다 —
   2026-11-02 도메니코 "이미지 전부 2160x2700 으로". */
const BASE_W = 2160;

/* 판형. videoW/videoH 는 영상용으로 따로 둔다: 영상을 2160 폭으로 재인코딩하면
   함수 시간이 몇 배로 뛰는데, 인스타는 어차피 자기가 다시 줄인다. 이미지는
   크게 주는 쪽이 이득이고(원본 화질 보존) 영상은 1080 이 실용적이다. */
const ASPECTS = {
  '4:5':  { label: '4:5 피드',      W: BASE_W, H: 2700, videoW: 1080, videoH: 1350 },
  '1:1':  { label: '1:1 정방형',    W: BASE_W, H: 2160, videoW: 1080, videoH: 1080 },
  '9:16': { label: '9:16 릴스',     W: BASE_W, H: 3840, videoW: 1080, videoH: 1920 },
};
const DEFAULT_ASPECT = '4:5';

/* 로고 파일은 frontend/ 에 이미 있다(배포되면 사이트 루트에서 받는다).
   SITE_ORIGIN 으로 뽑는 이유: 프리뷰 배포에서도 같은 코드가 돌아야 한다. */
function origin() {
  const raw = String(process.env.SITE_ORIGIN || process.env.NEXT_PUBLIC_SITE_URL || '').trim();
  const cleaned = raw.replace(/\/+$/, '');
  return /^https:\/\/[a-z0-9.-]+$/i.test(cleaned) ? cleaned : 'https://www.pap-magazine.com';
}

/* 브랜드 기본값.
   PAP 의 숫자는 관리자 인스타 모달의 기본값과 같다(instaComposite.DEFAULTS) —
   그 값으로 몇 달간 화보가 나갔으니 검증된 구도다.
   페퍼릿은 로고 글자폭이 PAP 보다 넓어 같은 15% 면 커 보인다. 12% 로 둔다.
   실제 운영하며 도메니코가 조정하면 그 값이 여기로 온다. */
const BRANDS = {
  pap: {
    key: 'pap',
    label: 'PAP',
    logoFile: '/pap-logo-white.png',
    /* 밝은 사진 위에서 흰 로고가 묻힐 때 쓰는 대안. UI 가 고를 수 있게 둔다. */
    logoVariants: { white: '/pap-logo-white.png', dark: '/pap-logo.png' },
    defaults: { logoPct: 15, padPct: 1, imgScale: 100, offsetX: 0, offsetY: 0, logoAlpha: 85, logoEnabled: true },
    /* 게시 가능 — IG_USER_ID / IG_ACCESS_TOKEN 이 이 계정(@pap_magazine)이다. */
    canPublish: true,
    igAccount: '@pap_magazine',
  },
  pepperit: {
    key: 'pepperit',
    label: 'Pepperit',
    logoFile: '/pepperit-logo-white.png',
    logoVariants: { white: '/pepperit-logo-white.png', pink: '/pepperit-logo-pink.png' },
    defaults: { logoPct: 12, padPct: 1, imgScale: 100, offsetX: 0, offsetY: 0, logoAlpha: 90, logoEnabled: true },
    /* 게시 불가 — 이 계정의 토큰이 없다. 결과물은 다운로드로 받아 에디터가
       인스타 앱에서 직접 올린다(도메니코 2026-12-07). 토큰이 생기면
       canPublish: true + tokenEnv: 'PEPPERIT_IG_...' 를 더하고, publish.js 가
       브랜드별 자격증명을 고르게 하면 된다. */
    canPublish: false,
    igAccount: '@pepperit.magazine',
  },
};
const DEFAULT_BRAND = 'pap';

function listBrands() {
  return Object.keys(BRANDS).map((k) => ({
    key: k,
    label: BRANDS[k].label,
    canPublish: BRANDS[k].canPublish,
    igAccount: BRANDS[k].igAccount,
    logoVariants: Object.keys(BRANDS[k].logoVariants),
    defaults: { ...BRANDS[k].defaults },
  }));
}

function getBrand(key) {
  const k = String(key || '').toLowerCase();
  return BRANDS[k] || null;
}

/** 이 브랜드로 우리가 직접 게시할 수 있나. 모르는 브랜드는 당연히 false. */
function canPublish(key) {
  const b = getBrand(key);
  return !!(b && b.canPublish);
}

function listAspects() {
  return Object.keys(ASPECTS).map((k) => ({ key: k, label: ASPECTS[k].label }));
}

/** 브랜드 + 변형 → 로고 절대 URL. 모르는 변형은 브랜드 기본 로고. */
function logoUrl(brandKey, variant) {
  const b = getBrand(brandKey) || BRANDS[DEFAULT_BRAND];
  const file = (variant && b.logoVariants[String(variant)]) || b.logoFile;
  return origin() + file;
}

function clamp(v, range, fallback) {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.max(range.min, Math.min(range.max, v));
}

/**
 * 화면에서 온 조절값 → 합성 엔진이 받는 opts.
 *
 * 클램프 범위는 instaLogoSettings.NUM_RANGES 를 그대로 쓴다 — 관리자 모달과
 * 같은 한계를 쓰지 않으면 한쪽에서 통과한 값이 다른 쪽에서 잘린다.
 *
 * @param {object} input { brand, aspect, media:'image'|'video', logoPct, padPct,
 *                         imgScale, offsetX, offsetY, logoAlpha, logoEnabled, logoVariant }
 * @returns {{brand:string, aspect:string, media:string, logoUrl:string, W:number, H:number,
 *            logoPct:number, padPct:number, imgScale:number, offsetX:number, offsetY:number,
 *            logoAlpha:number, logoEnabled:boolean}}
 */
function resolveStudioOpts(input) {
  const i = (input && typeof input === 'object') ? input : {};
  const brandKey = getBrand(i.brand) ? String(i.brand).toLowerCase() : DEFAULT_BRAND;
  const b = BRANDS[brandKey];
  const aspect = ASPECTS[i.aspect] ? i.aspect : DEFAULT_ASPECT;
  const media = i.media === 'video' ? 'video' : 'image';
  const A = ASPECTS[aspect];
  const d = b.defaults;

  return {
    brand: brandKey,
    aspect,
    media,
    logoUrl: logoUrl(brandKey, i.logoVariant),
    W: media === 'video' ? A.videoW : A.W,
    H: media === 'video' ? A.videoH : A.H,
    logoPct:   clamp(i.logoPct,   NUM_RANGES.logoPct,   d.logoPct),
    padPct:    clamp(i.padPct,    NUM_RANGES.padPct,    d.padPct),
    imgScale:  clamp(i.imgScale,  NUM_RANGES.imgScale,  d.imgScale),
    offsetX:   clamp(i.offsetX,   NUM_RANGES.offsetX,   d.offsetX),
    offsetY:   clamp(i.offsetY,   NUM_RANGES.offsetY,   d.offsetY),
    logoAlpha: clamp(i.logoAlpha, NUM_RANGES.logoAlpha, d.logoAlpha),
    logoEnabled: i.logoEnabled === false ? false : true,
  };
}

module.exports = {
  BRANDS, ASPECTS, BASE_W, DEFAULT_BRAND, DEFAULT_ASPECT,
  listBrands, listAspects, getBrand, canPublish, logoUrl, resolveStudioOpts,
};
