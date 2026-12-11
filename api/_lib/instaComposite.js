/**
 * 인스타 합성본 서버 렌더 — 관리자 "전체 ZIP 다운로드"(pap-admin.js _papInstaCompositeOne) 와 같은 그림을
 * sharp 로 만든다. (2026-09-14 도메니코: "전체 ZIP 다운로드 누르면 받아지는 이미지가 그대로, 커버 포함해서
 * 로고 이미지까지 전체 다 텔레그램으로 전송되면 좋겠어.")
 *
 * ZIP 의 규칙(클라이언트 캔버스)을 글자 그대로 옮겼다:
 *   · 캔버스 1080 × (4:5 → 1350 | 1:1 → 1080), 바탕은 투명.
 *   · 이미지는 cover-fit(가로·세로 중 큰 배율) × imgScale/100, 가운데 정렬 후 offsetX/Y(캔버스 % ) 만큼 이동.
 *   · 로고는 **trim 하지 않은** /pap-logo-white.png 원본 비율 그대로, 폭 = 캔버스 폭 × logoPct/100,
 *     가로 중앙, 아래 여백 = 캔버스 높이 × padPct/100, 투명도 logoAlpha/100. logoEnabled=false 면 안 얹는다.
 *   · 출력 PNG (ZIP 도 PNG).
 * 설정 출처: editorials.insta_logo_settings { global:{aspect,logoPct,padPct}, perImage:{url:{…}} }.
 * 값이 없으면 관리자 기본값(4:5 · 15% · 1% · 85% · 켜짐)과 같다.
 *
 * telegram.js 의 종전 brandImage.js(원본 크기 그대로 + trim 로고 14%) 는 ZIP 과 달랐다 — 그래서 텔레그램에 온
 * 이미지와 ZIP 이미지가 서로 달랐던 것.
 */
'use strict';

let _sharpMod = null;
function sharp(...args) {
  if (!_sharpMod) _sharpMod = require('sharp');
  return _sharpMod(...args);
}

const { scrimCurve } = require('./brandLayout');

const LOGO_URL_DEFAULT = 'https://www.pap-magazine.com/pap-logo-white.png';
const DEFAULTS = { aspect: '4:5', logoPct: 15, padPct: 1, imgScale: 100, offsetX: 0, offsetY: 0, logoAlpha: 85, logoEnabled: true };
/* 2026-11-02 도메니코 "이미지 전부 2160x2700 으로" — 기준 캔버스를 2배로 올린다.
   종전 1080×1350 은 인스타 업로드 규격이었는데, 그 결과물이 텔레그램·ZIP 으로
   그대로 나가면서 원본(수천 px)보다 한참 작은 그림이 배포되고 있었다.
   인스타는 2160 을 올려도 자기가 알아서 줄인다 — 작게 주는 쪽이 손해다.
   구도 값(logoPct·padPct·offset)은 전부 W·H 비율이라 이 변경으로 그림이 달라지지 않는다. */
const CANVAS_W = 2160;
const CANVAS_H_45 = 2700;

function num(v, fallback) { return (typeof v === 'number' && Number.isFinite(v)) ? v : fallback; }

/** insta_logo_settings + 이미지 URL → 그 이미지의 합성 옵션 (pap-admin.js _papInstaOptsForImage 와 동일 규칙). */
/* 2026-11-02 — 출력 배율. 1 이면 종전 그대로(1080×1350).
   왜 필요한가: 텔레그램으로 가는 갤러리 컷이 전부 1080px 로 줄어 있었다.
   원본은 서명 URL 로 바로 올라와 수천 px 인데, 인스타 규격(1080)으로 합성한
   결과물을 그대로 보내고 있었다 — 도메니코 "화질이 떨어진다".
   ZIP(인스타 업로드용)은 1080 이 맞으므로 기본값은 건드리지 않는다. */
const MAX_SCALE = 4;
function _scale(v) {
  const n = (typeof v === 'number' && Number.isFinite(v)) ? v : 1;
  return Math.max(1, Math.min(MAX_SCALE, n));
}

function resolveInstaOpts(settings, url, scale) {
  const g = (settings && typeof settings === 'object' && settings.global && typeof settings.global === 'object') ? settings.global : {};
  const per = (settings && typeof settings === 'object' && settings.perImage && typeof settings.perImage === 'object') ? settings.perImage : {};
  const ov = (url && per[url] && typeof per[url] === 'object') ? per[url] : {};
  const aspect = (g.aspect === '1:1') ? '1:1' : '4:5';
  /* 배율은 W·H 에만 곱한다. 로고 크기(logoPct)·여백(padPct)·사진 위치(offset)는
     전부 W·H 의 비율로 계산되므로, 구도는 배율과 무관하게 똑같이 나온다. */
  const k = _scale(scale);
  return {
    W: CANVAS_W * k,
    H: (aspect === '1:1' ? CANVAS_W : CANVAS_H_45) * k,
    logoPct:   num(ov.logoPct,   num(g.logoPct, DEFAULTS.logoPct)),
    padPct:    num(ov.padPct,    num(g.padPct,  DEFAULTS.padPct)),
    imgScale:  num(ov.imgScale,  DEFAULTS.imgScale),
    offsetX:   num(ov.offsetX,   DEFAULTS.offsetX),
    offsetY:   num(ov.offsetY,   DEFAULTS.offsetY),
    logoAlpha: num(ov.logoAlpha, DEFAULTS.logoAlpha),
    logoEnabled: ov.logoEnabled === false ? false : true,
  };
}

/* trim 하지 않은 로고 원본 — 클라이언트 캔버스가 쓰는 것과 같은 비트맵.
   2026-12-07 — **URL 별로** 캐시한다. 종전에는 _rawLogoPromise 하나에 담아,
   처음 부른 로고가 프로세스 수명 내내 재사용됐다. 브랜드가 PAP 하나일 때는
   맞는 동작이었지만, 페퍼릿 레이아웃이 생기면서 "페퍼릿을 골랐는데 PAP 로고가
   나오는" 버그가 된다(람다 한 개가 여러 요청을 처리하므로 재현도 들쭉날쭉하다). */
const _logoCache = new Map();
function getRawLogo(logoUrl) {
  const url = logoUrl || process.env.TELEGRAM_LOGO_URL || LOGO_URL_DEFAULT;
  let p = _logoCache.get(url);
  if (!p) {
    p = (async () => {
      const r = await fetch(url);
      if (!r.ok) throw new Error('logo fetch failed: HTTP ' + r.status);
      return Buffer.from(await r.arrayBuffer());
    })().catch((e) => { _logoCache.delete(url); throw e; });
    _logoCache.set(url, p);
  }
  return p;
}

/** 클라이언트 캔버스와 같은 좌표 계산 — 순수 함수(테스트용). */
function layout(iw, ih, o) {
  const W = o.W, H = o.H;
  const imgScale = o.imgScale > 0 ? o.imgScale : 100;
  const scale = Math.max(W / iw, H / ih) * (imgScale / 100);
  const dw = Math.max(1, Math.round(iw * scale)), dh = Math.max(1, Math.round(ih * scale));
  const dx = Math.round((W - dw) / 2 + (o.offsetX / 100) * W);
  const dy = Math.round((H - dh) / 2 + (o.offsetY / 100) * H);
  // 캔버스 밖으로 나간 부분은 잘라낸다(sharp composite 는 캔버스보다 큰 레이어를 거부한다).
  const sx = Math.max(0, -dx), sy = Math.max(0, -dy);
  const left = Math.max(0, dx), top = Math.max(0, dy);
  const vw = Math.min(dw - sx, W - left), vh = Math.min(dh - sy, H - top);
  return { W, H, dw, dh, dx, dy, sx, sy, left, top, vw, vh };
}

/**
 * @param {Buffer} raw       원본 이미지 바이트
 * @param {Buffer} logoRaw   trim 안 한 로고 PNG (getRawLogo)
 * @param {object} o         resolveInstaOpts 결과
 * @returns {Promise<Buffer>} PNG
 */
/* 합성 파이프라인을 한 번만 세운다 (2026-11-06).
   종전에는 사진 레이어를 PNG 로 인코딩했다가 다시 디코딩해 붙였다. 1080 때는
   견딜 만했지만 2160×2700 에서는 장당 10MB 짜리 PNG 를 만들고 푸는 일이 되어
   CPU·메모리가 네 배로 뛰었다 — 14장짜리 화보에서 워커가 상한을 넘겨 죽었고,
   캡션만 가고 이미지는 한 장도 못 갔다(도메니코 2026-11-06 제보).
   이제 resize→extract 를 한 파이프라인으로 묶고 **raw 픽셀**로 넘긴다.
   압축을 한 번도 하지 않으므로 중간 인코딩 비용이 통째로 사라진다. */
/* 로고 레이어 하나 — 사진 위에 얹는 것과 **영상에 굽는 것**이 같은 좌표를 쓰게
   하려고 따로 뽑았다 (2026-12-07). 이 파일의 머리말이 적어 둔 사고가 바로 그
   종류다: 텔레그램으로 간 그림과 ZIP 으로 받은 그림이 서로 달랐던 것은 같은
   규칙을 두 군데에 따로 적었기 때문이었다. 영상 오버레이가 세 번째 사본이
   되지 않게, 계산은 여기 한 곳에만 둔다. */
async function _logoLayer(logoRaw, L, o) {
  if (o.logoEnabled === false || !logoRaw || !(o.logoPct > 0)) return null;
  const lm = await sharp(logoRaw).metadata();
  const logoW = Math.max(1, Math.round(L.W * (o.logoPct / 100)));
  const logoH = Math.max(1, Math.round(logoW * (lm.height / lm.width)));
  const alpha = Math.max(0, Math.min(100, num(o.logoAlpha, 100))) / 100;
  /* 로고는 작아서 raw 로 다뤄도 부담이 없고, 알파를 직접 건드려야 한다. */
  const { data: lraw, info: linfo } = await sharp(logoRaw)
    .resize(logoW, logoH, { fit: 'fill' }).ensureAlpha().raw()
    .toBuffer({ resolveWithObject: true });
  if (alpha < 1) for (let i = 3; i < lraw.length; i += 4) lraw[i] = Math.round(lraw[i] * alpha);

  /* 2026-12-08 — 로고 자리를 앵커로 고른다.
     종전에는 '아래 가운데' 하나뿐이었다. 실제 레이아웃 원본(PSD)을 재어 보니
     브랜드마다 다르다:
       · PAP  (일반) 썸네일 1080×1350 — 아래 가운데, 폭 13.0%, 아래 여백 3.8%
       · 페퍼릿 Main 3:4 1080×1440    — 왼쪽 위,   폭 22.6%, 왼쪽 6.5% 위 4.4%
     (PAP 의 13.0% 는 여백이 있는 827×827 파일을 폭 15% 로 넣었을 때의 실제
      글자 폭이다 — 기존 기본값이 PSD 와 픽셀 단위로 맞는다.) */
  const anchor = String(o.logoAnchor || 'bottom-center');
  const padY = L.H * (num(o.padPct, 0) / 100);
  const padX = L.W * (num(o.padXPct, 0) / 100);
  const top = /^top/.test(anchor) ? Math.round(padY) : Math.round(L.H - logoH - padY);
  const left = /-left$/.test(anchor) ? Math.round(padX) : Math.round((L.W - logoW) / 2);

  return {
    input: lraw,
    raw: { width: linfo.width, height: linfo.height, channels: linfo.channels },
    left: Math.max(0, Math.min(L.W - logoW, left)),
    top: Math.max(0, Math.min(L.H - logoH, top)),
  };
}

/* 아래쪽 그라디언트 스크림 (2026-12-08).
   두 브랜드 템플릿 모두 사진 아래에 검은 그라디언트를 깔고 그 위에 글자와
   로고를 올린다 — 사진이 밝으면 흰 글자가 사라지기 때문이다. 실측:
     · PAP  (일반) 썸네일 — 아래 63.9%
     · 페퍼릿 Main 3:4    — 아래 55.5%
   세기와 모양도 실측이다(같은 날 PSD 를 직접 풀어 Gradient 레이어 알파를 꺼냈다):
   검정 50%, 띠 중간(무릎)에서 최대치에 닿고 바닥까지 평평하다.
   식은 brandLayout.scrimCurve 한 곳에 있고 미리보기도 같은 식을 쓴다.
   종전 t² 램프는 바닥에서만 최대라 글자 자리가 원본보다 옅었다. */
async function _scrimLayer(L, o) {
  const pct = num(o.scrimPct, 0);
  const peak = Math.max(0, Math.min(100, num(o.scrimAlpha, 0))) / 100;
  if (!(pct > 0) || !(peak > 0)) return null;
  const band = Math.max(1, Math.min(L.H, Math.round(L.H * (pct / 100))));

  /* 모양이 있는 그림자(PAP 릴스 — 가운데가 가장자리보다 옅다. brandLayout 의 scrimShape): 떠 둔 그림(알파 = 모양, 0~1)을
     띠 자리에 늘리고 세기를 곱한다. 그림을 못 읽으면 아래의 고른 띠로 그린다 — 그림자 하나 때문에 굽기를 멈추지 않는다. */
  if (o.scrimShape && /^[a-z0-9-]+$/.test(String(o.scrimShape))) {
    try {
      const file = require('path').join(__dirname, '..', '_assets', 'shade', o.scrimShape + '.png');
      const a = await sharp(file).resize(L.W, band, { fit: 'fill', kernel: 'cubic' }).extractChannel('alpha').raw().toBuffer();
      if (a.length === L.W * band) {
        const buf = Buffer.alloc(L.W * band * 4);
        for (let i = 0; i < a.length; i++) buf[i * 4 + 3] = Math.round(a[i] * peak);
        return { input: buf, raw: { width: L.W, height: band, channels: 4 }, left: 0, top: L.H - band };
      }
    } catch (e) {
      console.error('[insta-composite] 그림자 모양을 읽지 못해 고른 띠로 그린다:', o.scrimShape, e.message);
    }
  }

  /* 1px 폭 기둥을 만들어 캔버스 폭으로 늘린다. 2160×1725 짜리 raw 버퍼를
     JS 에서 직접 채우면 15MB 를 쓰는데, 기둥은 7KB 면 된다. */
  const col = Buffer.alloc(band * 4);
  for (let y = 0; y < band; y++) {
    const t = band === 1 ? 1 : y / (band - 1);
    col[y * 4 + 3] = Math.round(255 * peak * scrimCurve(t, o.scrimKnee, o.scrimPow));
  }
  const { data, info } = await sharp(col, { raw: { width: 1, height: band, channels: 4 } })
    .resize(L.W, band, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
  return {
    input: data,
    raw: { width: info.width, height: info.height, channels: info.channels },
    left: 0, top: L.H - band,
  };
}

/**
 * 사진 없이 **로고만** 얹은 투명 PNG — 영상에 구울 오버레이.
 * videoOverlay.burnIntro 가 이 PNG 를 영상 전 구간에 얹는다. 좌표 계산이
 * _logoLayer 하나이므로, 같은 설정이면 사진 결과물과 영상 결과물의 로고가
 * 픽셀 단위로 같은 자리에 온다.
 *
 * @param {Buffer} logoRaw  trim 안 한 로고 PNG (getRawLogo)
 * @param {object} o        W·H·logoPct·padPct·logoAlpha·logoEnabled
 * @returns {Promise<Buffer>} 투명 PNG (W×H)
 */
async function logoOverlayPng(logoRaw, o) {
  const L = { W: o.W, H: o.H };
  const layers = [];
  const scrim = await _scrimLayer(L, o);
  if (scrim) layers.push(scrim);
  if (o.textPng && o.textPng.length) layers.push({ input: o.textPng, left: 0, top: 0 });
  const layer = await _logoLayer(logoRaw, L, o);
  if (layer) layers.push(layer);
  let base = sharp({ create: { width: L.W, height: L.H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } });
  if (layers.length) base = base.composite(layers);
  return base.png().toBuffer();
}

async function _composeBase(raw, logoRaw, o) {
  const oriented = await sharp(raw, { failOn: 'none' }).rotate().toBuffer();
  const meta = await sharp(oriented).metadata();
  if (!meta.width || !meta.height) throw new Error('bad image dimensions');
  const L = layout(meta.width, meta.height, o);
  const layers = [];
  if (L.vw > 0 && L.vh > 0) {
    const { data, info } = await sharp(oriented)
      .resize(L.dw, L.dh, { fit: 'fill' })
      .extract({ left: L.sx, top: L.sy, width: L.vw, height: L.vh })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    layers.push({
      input: data,
      raw: { width: info.width, height: info.height, channels: info.channels },
      left: L.left, top: L.top,
    });
  }
  /* 순서: 사진 → 스크림 → 글자 → 로고.
     원본 PSD 의 로고 레이어 이름이 '로고레이어 최상단 유지' 다 — 로고가 가장
     위라는 뜻이고, 글자는 그 아래·스크림 위에 온다. */
  const scrim = await _scrimLayer(L, o);
  if (scrim) layers.push(scrim);
  if (o.textPng && o.textPng.length) layers.push({ input: o.textPng, left: 0, top: 0 });
  const logoLayer = await _logoLayer(logoRaw, L, o);
  if (logoLayer) layers.push(logoLayer);
  let base = sharp({ create: { width: L.W, height: L.H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } });
  if (layers.length) base = base.composite(layers);
  return { base, L };
}

/**
 * @param {Buffer} raw       원본 이미지 바이트
 * @param {Buffer} logoRaw   trim 안 한 로고 PNG (getRawLogo)
 * @param {object} o         resolveInstaOpts 결과
 * @returns {Promise<Buffer>} PNG
 */
async function instaCompositeBuffer(raw, logoRaw, o) {
  const { base } = await _composeBase(raw, logoRaw, o);
  return base.png().toBuffer();
}

/* 사진이 캔버스를 빈틈없이 덮는가. 덮으면 알파가 쓸모없으므로 JPEG 로 내보내도
   그림이 달라지지 않는다. 덮지 않으면(편집자가 일부러 축소한 경우) 투명 가장자리가
   있으므로 PNG 를 유지한다 — JPEG 로 바꾸면 그 자리가 검게 칠해진다. */
function coversCanvas(L) {
  return L.left === 0 && L.top === 0 && L.vw >= L.W && L.vh >= L.H;
}

const JPEG_Q = (() => {
  const n = parseInt(process.env.INSTA_JPEG_QUALITY || '95', 10);
  return (Number.isFinite(n) && n >= 70 && n <= 100) ? n : 95;
})();

/**
 * 합성 결과를 '파일'로 — 확장자·MIME 까지 정해서 돌려준다.
 *
 * PNG 고정이던 것을 바꾼 이유(2026-11-02):
 *   1080×1350 PNG 는 장당 2~4MB 다. 해상도를 2배(2160×2700)로 올리면 PNG 는 10MB 를
 *   넘겨 16장이면 업로드가 함수 상한을 그대로 넘긴다(실제로 300초 타임아웃이 찍혀 있다).
 *   같은 2160×2700 을 JPEG q95 4:4:4 로 내보내면 2~3MB — 픽셀은 4배인데 용량은 오히려
 *   지금보다 작다. 텔레그램에는 document 로 보내므로 재압축도 없다.
 *   4:4:4 를 쓰는 이유: 기본값 4:2:0 은 색 경계를 뭉갠다. 패션 사진에서 가장 먼저 보인다.
 *
 * @returns {Promise<{buffer:Buffer, ext:string, mime:string}>}
 */
async function instaCompositeFile(raw, logoRaw, o) {
  const { base, L } = await _composeBase(raw, logoRaw, o);
  if (!coversCanvas(L)) return { buffer: await base.png().toBuffer(), ext: 'png', mime: 'image/png' };
  /* 덮는 경우엔 알파가 쓸모없다 → JPEG 로 바로 뽑는다. PNG 를 거쳐 가지 않는다. */
  const buffer = await base
    .flatten({ background: '#000000' })
    .jpeg({ quality: JPEG_Q, chromaSubsampling: '4:4:4', mozjpeg: true })
    .toBuffer();
  return { buffer, ext: 'jpg', mime: 'image/jpeg' };
}

module.exports = { resolveInstaOpts, instaCompositeBuffer, instaCompositeFile, logoOverlayPng, coversCanvas, layout, getRawLogo, DEFAULTS, LOGO_URL_DEFAULT, JPEG_Q, MAX_SCALE, CANVAS_W, CANVAS_H_45 };
