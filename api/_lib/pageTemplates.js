/**
 * 속지 · 마지막 장 틀 — api/_lib/pageTemplates.js (2026-12-09 신설)
 *
 * 도메니코 2026-12-09: 카드뉴스 앱(Edito)의 구성 — 표지 · 속지 · 마지막 장 — 을
 * PAP EDIT 에도. "우리는 페퍼릿이랑 팝매거진만 올리면되므로 다른 매체용 포맷이나
 * 글자체는 안가져와도돼."
 *
 * 그 앱의 틀을 베끼지 않는다. 여기 있는 틀은 전부 **우리 레이아웃 폴더의 PSD** 에서
 * 잰 것이다:
 *
 *   PAP      (일반) 내용.psb            long   긴 글 (영문 제목 + 본문 + 영문 본문)
 *                                       short  짧은 글 (가운데 한두 줄)
 *   페퍼릿   [Pepperit]Sub_4x5_2026.psd  box    아래 글상자 (Sub-1, 유리 상자)
 *                                       label  작은 글상자 (Sub-2, 분홍 딱지)
 *            end.png                    end    마지막 장 (사진 없이)
 *
 * 글꼴·크기·행간·자간은 PSD 의 글자 레이어에 **적혀 있는 값**을 그대로 읽었다
 * (TySh EngineData — Pretendard-Medium 50/70 처럼). 예전처럼 획 밀도로 추정하지 않는다.
 * 자리(x·기준선)만 실제로 그려 레이어 bbox 에 맞췄다. tests/insta-studio.test.js [22].
 *
 * 숫자는 전부 1080 폭 기준 px 이고 u = W/1080 을 곱해 쓴다. 위에 붙는 것은 위에서,
 * 아래에 붙는 것은 아래에서, 가운데 것은 가운데에서 잰다 — 판형이 달라져도 자리가 맞게.
 *
 * 아직 없는 것: PAP '시사' 속지(양쪽 정렬), 페퍼릿 옆 색상 패널(Sub-3 — 제목 글꼴
 * CanelaDeck 이 시험판이라 정식 라이선스를 받은 뒤에 넣는다), 페퍼릿 릴스 본문.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const TL = require('./textLayer');

const ASSETS = path.join(__dirname, '..', '_assets');
function sharp(...args) { return require('sharp')(...args); }

const CREAM = [250, 246, 240];          // 페퍼릿 Off Cream — 유리 상자의 덮개와 테두리 색

const TEMPLATES = {
  pap: {
    long: {
      label: '긴 글', short: '긴 글', photo: true,
      fields: [
        { key: 'title', label: '영문 제목 · 2줄까지', rows: 2, placeholder: 'What to look forward to in\nParis this week' },
        { key: 'body', label: '본문', rows: 6, placeholder: '본문을 적어 주세요' },
        { key: 'sub', label: '영문 본문 (없어도 됨)', rows: 4, placeholder: 'English text' },
      ],
    },
    short: {
      label: '짧은 글', short: '짧은 글', photo: true,
      fields: [{ key: 'quote', label: '문장 · 3줄까지', rows: 3, placeholder: 'The Impact:\nRosalia’s ‘Lux’ lead' }],
    },
  },
  pepperit: {
    box: {
      /* needsPhoto: 유리 상자는 그 자리의 사진을 흐려서 만든다 — 미리보기도 사진이 있어야 그린다. */
      label: '아래 글상자', short: '글상자', photo: true, needsPhoto: true, logo: true,
      fields: [{ key: 'body', label: '글 · 4줄까지', rows: 3, placeholder: '사진 아래 상자에 들어갈 글' }],
    },
    label: {
      label: '작은 글상자', short: '딱지', photo: true, logo: true,
      fields: [{ key: 'body', label: '글 · 3줄까지', rows: 2, placeholder: '짧은 한두 줄' }],
    },
    end: { label: '마지막 장', short: '끝', photo: false, fields: [] },
  },
};

function getTemplate(brand, key) {
  const b = TEMPLATES[String(brand || '').toLowerCase()];
  return (b && Object.prototype.hasOwnProperty.call(b, key)) ? b[key] : null;
}

/** 화면에 내려보내는 목록 — 표지는 여기 없다(화면이 따로 안다). */
function listTemplates(brand) {
  const b = TEMPLATES[String(brand || '').toLowerCase()] || {};
  return Object.keys(b).map((k) => ({
    key: k, label: b[k].label, short: b[k].short, photo: b[k].photo, needsPhoto: !!b[k].needsPhoto,
    /* 로고는 화면이 직접 그린다(고른 로고 파일을 이미 들고 있다). 자리만 내려 준다 — 폭 비율(%). */
    logo: b[k].logo ? { leftPct: PEP_LOGO.left / 10.8, topPct: PEP_LOGO.top / 10.8, widthPct: PEP_LOGO.width / 10.8 } : null,
    fields: b[k].fields.map((f) => ({ ...f })),
  }));
}

function clean(v, max) {
  return String(v == null ? '' : v).replace(/\r\n?/g, '\n').slice(0, max || 1200);
}

/* 글자 블록을 만든다. 크기·행간·자간은 PSD 값, 색은 #rrggbb. */
function blk(u, o) {
  return {
    key: o.key || 'b', font: o.font, fallback: o.fallback, text: o.text,
    x: o.x, align: o.align || 'left', maxW: o.maxW, maxLines: o.maxLines,
    px: o.px * u, lead: o.lead * u, trackEm: o.trackEm || 0, baseline: o.baseline, color: o.color,
    caps: !!o.caps, scaleY: o.scaleY || 1,
  };
}
function lineCount(b) { return TL.layoutBlock({ ...b, baseline: 0 }).lines.length; }

/* 사진을 캔버스에 앉힌다 — 표지와 같은 식(확대·이동). */
async function photoCanvas(raw, W, H, adj) {
  const IC = require('./instaComposite');
  const a = adj || {};
  return IC.instaCompositeBuffer(raw, null, {
    W, H, imgScale: Number(a.imgScale) > 0 ? Number(a.imgScale) : 100,
    offsetX: Number(a.offsetX) || 0, offsetY: Number(a.offsetY) || 0,
    logoEnabled: false, scrimPct: 0, scrimAlpha: 0,
  });
}

function solid(W, H, rgb, alpha) {
  return { input: { create: { width: W, height: H, channels: 4, background: { r: rgb[0], g: rgb[1], b: rgb[2], alpha } } }, left: 0, top: 0 };
}

/* ── PAP 긴 글 ────────────────────────────────────────────────────────
   사진 전체에 검정 60% 를 덮고 왼쪽 위부터 글을 흘린다.
     제목  Inter-Italic 42/50 자간 -40
     본문  Pretendard-Medium 50/70 자간 -20
     영문  Inter-ExtraLight 38/58 자간 -40   (본문과 빈 줄 하나 띄고)
   글상자 폭 866. 본문 마지막 줄에서 영문 첫 줄까지 112 (빈 줄 54 + 영문 행간 58). */
const LONG = { x: 99, titleX: 100.4, maxW: 866, titleBase: 127.4, bodyBase: 318.6, gap: 109, bottom: 110 };
async function layersLong(W, H, text) {
  const u = W / 1080, out = [solid(W, H, [0, 0, 0], 0.6)], blocks = [];
  const title = clean(text.title, 200), body = clean(text.body, 1200), sub = clean(text.sub, 1200);
  if (title.trim()) {
    blocks.push(blk(u, { key: 'title', font: 'interItalic', fallback: 'pretendardMedium', text: title, x: LONG.titleX * u, maxW: LONG.maxW * u,
      maxLines: 2, px: 42, lead: 50, trackEm: -40, baseline: LONG.titleBase * u, color: '#ffffff' }));
  }
  const floor = H - LONG.bottom * u;                    // 글이 이 아래로 내려가지 않는다
  let y = LONG.bodyBase * u;
  if (body.trim()) {
    const maxLines = Math.max(1, Math.floor((floor - y) / (70 * u)) + 1);
    const b = blk(u, { key: 'body', font: 'pretendardMedium', text: body, x: LONG.x * u, maxW: LONG.maxW * u,
      maxLines, px: 50, lead: 70, trackEm: -20, baseline: y, color: '#ffffff' });
    blocks.push(b);
    y += (lineCount(b) - 1) * 70 * u + LONG.gap * u;
  } else {
    y += (38 - 50) * 0.72 * u;                           // 본문이 없으면 영문이 그 자리에서 시작한다
  }
  if (sub.trim() && y <= floor) {
    const maxLines = Math.max(1, Math.floor((floor - y) / (58 * u)) + 1);
    blocks.push(blk(u, { key: 'sub', font: 'interExtraLight', fallback: 'pretendardMedium', text: sub, x: LONG.x * u, maxW: LONG.maxW * u,
      maxLines, px: 38, lead: 58, trackEm: -40, baseline: y, color: '#ffffff' }));
  }
  const png = await TL.textLayerPng({ W, H, blocks });
  if (png) out.push({ input: png, left: 0, top: 0 });
  return out;
}

/* ── PAP 짧은 글 ───────────────────────────────────────────────────────
   화면 한가운데에 굵은 한두 줄. 글 뒤에 가로 띠 그림자(검정 20%)가 깔린다.
     Inter-Bold 58/68 · **모두 대문자** · **세로 130%** · 가운데 정렬.
     한글이 섞이면 Pretendard-Bold 로 받는다.
   대문자와 세로 비율은 PSD 의 글자 설정에 있다(FontCaps 2 · VerticalScale 1.3). 처음엔
   이름과 크기만 읽고 그렸다가 폭이 491 로 나와(템플릿 610) 레이어를 직접 열어 보고 알았다.
   자간: PSD 는 -40 인데 -26 으로 쓴다. 포토샵은 Inter 의 대문자 간격 보정(cpsp)을 얹어
   글자 사이가 0.7~0.9px 더 벌어진다. opentype.js 는 그 보정을 읽지 못해 자간으로 흉내 낸다
   (세 줄 폭 실측: 템플릿 362 · 610 · 345 / -26 일 때 361 · 612 · 344).
   기준선: 한 줄이면 화면 가운데에서 27.7 아래, 줄이 늘면 위아래로 고르게 퍼진다. */
const SHORT = { midBase: 27.7, bandH: 689, bandAlpha: 0.20, ramp: [[0, 0.004], [62, 0.226], [125, 0.711], [187, 0.955], [250, 1]] };
function rampAt(d) {                                     // d: 띠 가장자리에서 안쪽으로 들어온 거리(1080 기준)
  const R = SHORT.ramp;
  if (d <= 0) return 0;
  if (d >= R[R.length - 1][0]) return 1;
  for (let i = 1; i < R.length; i++) {
    if (d <= R[i][0]) { const t = (d - R[i - 1][0]) / (R[i][0] - R[i - 1][0]); return R[i - 1][1] + (R[i][1] - R[i - 1][1]) * t; }
  }
  return 1;
}
async function layersShort(W, H, text) {
  const u = W / 1080, out = [];
  const band = Math.min(H, Math.round(SHORT.bandH * u)), top = Math.max(0, Math.round(H / 2 - band / 2));
  const col = Buffer.alloc(band * 4);
  for (let y = 0; y < band; y++) {
    const d = Math.min(y, band - 1 - y) / u;
    col[y * 4 + 3] = Math.round(255 * SHORT.bandAlpha * rampAt(d));
  }
  const { data, info } = await sharp(col, { raw: { width: 1, height: band, channels: 4 } })
    .resize(W, band, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
  out.push({ input: data, raw: { width: info.width, height: info.height, channels: info.channels }, left: 0, top });

  const quote = clean(text.quote, 300);
  if (quote.trim()) {
    const b = blk(u, { key: 'quote', font: 'interBold', fallback: 'pretendardBold', text: quote, x: W / 2, align: 'center', maxW: 900 * u,
      maxLines: 3, px: 58, lead: 68, trackEm: -26, baseline: 0, color: '#ffffff', caps: true, scaleY: 1.3 });
    const n = lineCount(b);
    b.baseline = H / 2 + SHORT.midBase * u - ((n - 1) / 2) * 68 * u;
    const png = await TL.textLayerPng({ W, H, blocks: [b] });
    if (png) out.push({ input: png, left: 0, top: 0 });
  }
  return out;
}

/* ── 페퍼릿 로고 (속지) ─────────────────────────────────────────────────
   속지의 로고는 표지와 자리가 다르다: 왼쪽 103 · 위 62 · 폭 227. */
const PEP_LOGO = { left: 103, top: 62, width: 227 };
async function pepLogoLayer(logoRaw, W) {
  if (!logoRaw) return null;
  const u = W / 1080, w = Math.max(1, Math.round(PEP_LOGO.width * u));
  const buf = await sharp(logoRaw).resize({ width: w }).png().toBuffer();
  return { input: buf, left: Math.round(PEP_LOGO.left * u), top: Math.round(PEP_LOGO.top * u) };
}

/* ── 페퍼릿 아래 글상자 (Sub-1) ─────────────────────────────────────────
   사진 아래쪽의 반투명 '유리' 상자. PSD 를 풀어 보니 네 겹이다:
     ① 상자 그림자   검정 10% · 아래로 40 · 크기 80
     ② 흐린 사진     상자 안에 사진을 σ=10 으로 흐려서
     ③ 덮개          크림색(250,246,240). 알파가 대각선으로 변한다(왼쪽 위 0.8 → 가운데
                     0.18 → 오른쪽 아래 0.75) — 디자이너가 그린 그대로 sub1-veil.png 에 담았다
     ④ 테두리        크림색 3px
   합성본과의 차이: ②③ 만 맞췄을 때 상자 안 MAE 0.31 (0~255).
   글은 Noto Sans KR Regular 30/40 #1A1A1A 가운데 정렬, 상자 가운데에 놓인다. */
const BOX = { x: 103, w: 876, h: 262, bottom: 122, r: 28, blur: 10, line: 3, lineAlpha: 0.75,
  shadowAlpha: 0.10, shadowDy: 40, shadowSigma: 40, textMaxW: 836, midBase: 10.7 };
let _veil = null;
async function layersBox(base, W, H, text, logoRaw) {
  const u = W / 1080, out = [];
  const bw = Math.round(BOX.w * u), bh = Math.round(BOX.h * u);
  const bx = Math.round(BOX.x * u), by = Math.round(H - BOX.bottom * u - BOX.h * u), r = BOX.r * u;

  /* ① 그림자 — 1/4 크기에서 흐려서 늘린다 */
  {
    const k = 4, sw = Math.max(1, Math.round(W / k)), sh = Math.max(1, Math.round(H / k));
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + sw + '" height="' + sh + '"><rect x="' + (bx / k) + '" y="' + ((by + BOX.shadowDy * u) / k)
      + '" width="' + (bw / k) + '" height="' + (bh / k) + '" rx="' + (r / k) + '" fill="#fff"/></svg>';
    /* 두 번에 나눠 굽는다: ① 작게 그려 흐리고 ② 그 결과를 늘린다.
       sharp 는 한 파이프라인 안에서 호출 순서와 상관없이 **크기 변경을 먼저** 하고 흐림을 나중에 한다.
       한 번에 쓰면 흐림이 원래 크기에서 σ/4 로만 걸려 그림자가 상자에 붙은 띠가 된다
       (2026-12-09 실측: 상자 옆 10px 이 −23, 50px 이 0 — 템플릿은 −8, −2.5).
       검정 바탕에 눌러 붙이는 것도 필요하다 — 투명 바탕은 색 채널이 흐려지지 않는다. */
    const small = await sharp(Buffer.from(svg)).flatten({ background: '#000000' }).blur(Math.max(0.3, BOX.shadowSigma * u / k)).png().toBuffer();
    const m = await sharp(small).resize(W, H, { fit: 'fill', kernel: 'cubic' }).extractChannel(0).raw().toBuffer({ resolveWithObject: true });
    const rgba = Buffer.alloc(W * H * 4), c = m.info.channels;
    for (let i = 0; i < W * H; i++) rgba[i * 4 + 3] = Math.round(m.data[i * c] * BOX.shadowAlpha);
    out.push({ input: rgba, raw: { width: W, height: H, channels: 4 }, left: 0, top: 0 });
  }

  /* ②③ 흐린 사진 + 덮개, 둥근 모서리로 오려 낸다 */
  {
    const region = await sharp(base).extract({ left: bx, top: by, width: bw, height: bh }).removeAlpha()
      .blur(Math.max(0.3, BOX.blur * u)).raw().toBuffer();
    if (!_veil) _veil = fs.readFileSync(path.join(ASSETS, 'pepperit', 'sub1-veil.png'));
    const v = await sharp(_veil).resize(bw, bh, { fit: 'fill', kernel: 'cubic' }).extractChannel(0).raw().toBuffer({ resolveWithObject: true });
    const vc = v.info.channels, glass = Buffer.alloc(bw * bh * 4);
    for (let i = 0; i < bw * bh; i++) {
      const a = v.data[i * vc] / 255;
      glass[i * 4] = Math.round(region[i * 3] * (1 - a) + CREAM[0] * a);
      glass[i * 4 + 1] = Math.round(region[i * 3 + 1] * (1 - a) + CREAM[1] * a);
      glass[i * 4 + 2] = Math.round(region[i * 3 + 2] * (1 - a) + CREAM[2] * a);
      glass[i * 4 + 3] = 255;
    }
    const mask = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="' + bw + '" height="' + bh + '"><rect width="' + bw + '" height="' + bh
      + '" rx="' + r + '" fill="#fff"/></svg>');
    const half = BOX.line * u / 2;
    const line = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="' + bw + '" height="' + bh + '"><rect x="' + half + '" y="' + half
      + '" width="' + (bw - 2 * half) + '" height="' + (bh - 2 * half) + '" rx="' + Math.max(0, r - half) + '" fill="none" stroke="rgb(' + CREAM.join(',')
      + ')" stroke-opacity="' + BOX.lineAlpha + '" stroke-width="' + (BOX.line * u) + '"/></svg>');
    const boxPng = await sharp(glass, { raw: { width: bw, height: bh, channels: 4 } })
      .composite([{ input: line, left: 0, top: 0 }, { input: mask, left: 0, top: 0, blend: 'dest-in' }]).png().toBuffer();
    out.push({ input: boxPng, left: bx, top: by });
  }

  const body = clean(text.body, 400);
  if (body.trim()) {
    const b = blk(u, { key: 'body', font: 'notoRegular', text: body, x: W / 2, align: 'center', maxW: BOX.textMaxW * u,
      maxLines: 4, px: 30, lead: 40, trackEm: 0, baseline: 0, color: '#1a1a1a' });
    const n = lineCount(b);
    b.baseline = by + bh / 2 + BOX.midBase * u - ((n - 1) / 2) * 40 * u;
    const png = await TL.textLayerPng({ W, H, blocks: [b] });
    if (png) out.push({ input: png, left: 0, top: 0 });
  }
  const logo = await pepLogoLayer(logoRaw, W);
  if (logo) out.push(logo);
  return out;
}

/* ── 페퍼릿 작은 글상자 (Sub-2) ─────────────────────────────────────────
   왼쪽 아래의 분홍 딱지. 폭은 글에 맞춰 늘고(글 폭 + 183), 아래 변이 고정이다.
     상자 (247,208,222) · 왼쪽 92 · 아래 229 · 높이 36 + 줄 수 × 40
     글   Noto Sans KR Regular 30/40 검정, 상자 가운데 정렬 */
const LABEL = { left: 92, bottom: 229, padW: 179, padH: 36, color: [247, 208, 222], firstBase: 49.7, minW: 260 };
async function layersLabel(W, H, text, logoRaw) {
  const u = W / 1080, out = [];
  const body = clean(text.body, 200);
  if (body.trim()) {
    const b = blk(u, { key: 'body', font: 'notoRegular', text: body, x: 0, align: 'center', maxW: (1080 - 2 * LABEL.left - LABEL.padW) * u,
      maxLines: 3, px: 30, lead: 40, trackEm: 0, baseline: 0, color: '#000000' });
    const lines = TL.layoutBlock({ ...b }).lines;
    const measure = TL.measureWith(TL.fontOf(b), b.px, 0);
    const tw = Math.max.apply(null, lines.map((l) => measure(l)));
    const bw = Math.round(Math.max(LABEL.minW * u, tw + LABEL.padW * u)), bh = Math.round((LABEL.padH + 40 * lines.length) * u);
    const bx = Math.round(LABEL.left * u), by = Math.round(H - LABEL.bottom * u - bh);
    out.push({ input: { create: { width: bw, height: bh, channels: 4, background: { r: LABEL.color[0], g: LABEL.color[1], b: LABEL.color[2], alpha: 1 } } }, left: bx, top: by });
    b.x = bx + bw / 2;
    b.baseline = by + LABEL.firstBase * u;
    const png = await TL.textLayerPng({ W, H, blocks: [b] });
    if (png) out.push({ input: png, left: 0, top: 0 });
  }
  const logo = await pepLogoLayer(logoRaw, W);
  if (logo) out.push(logo);
  return out;
}

/* 틀의 겹(layer)들. base = 사진이 앉은 캔버스(PNG) — 유리 상자만 쓴다. */
async function buildLayers(brand, template, base, W, H, text, logoRaw) {
  if (brand === 'pap' && template === 'long') return layersLong(W, H, text);
  if (brand === 'pap' && template === 'short') return layersShort(W, H, text);
  if (brand === 'pepperit' && template === 'box') return layersBox(base, W, H, text, logoRaw);
  if (brand === 'pepperit' && template === 'label') return layersLabel(W, H, text, logoRaw);
  throw new Error('구현되지 않은 틀: ' + brand + '/' + template);
}

function endPage(W, H) {
  /* 마지막 장 — 완성된 그림을 판형에 맞춰 채운다(가운데 기준). */
  return sharp(path.join(ASSETS, 'pepperit', 'end.png')).resize(W, H, { fit: 'cover', position: 'centre' }).flatten({ background: '#faf6f0' });
}

/**
 * 한 장을 굽는다.
 * @param {{brand:string, template:string, raw:Buffer|null, logoRaw:Buffer|null, W:number, H:number,
 *          adj?:{imgScale?:number,offsetX?:number,offsetY?:number}, text?:object}} p
 * @returns {Promise<Buffer>} 불투명 PNG (W×H)
 */
async function renderPage(p) {
  const tpl = getTemplate(p.brand, p.template);
  if (!tpl) throw new Error('알 수 없는 틀: ' + p.brand + '/' + p.template);
  const W = Math.round(p.W), H = Math.round(p.H), text = (p.text && typeof p.text === 'object') ? p.text : {};
  if (!tpl.photo) return endPage(W, H).png().toBuffer();
  if (!p.raw || !p.raw.length) throw new Error('이 틀은 사진이 필요합니다');

  const base = await photoCanvas(p.raw, W, H, p.adj);
  const layers = await buildLayers(String(p.brand).toLowerCase(), p.template, base, W, H, text, p.logoRaw);
  return sharp(base).flatten({ background: '#000000' }).composite(layers).png().toBuffer();
}

/** 결과물 파일 — 표지(instaCompositeFile)와 같은 JPEG 설정으로 낸다. */
async function renderPageFile(p) {
  const IC = require('./instaComposite');
  const png = await renderPage(p);
  const buffer = await sharp(png).jpeg({ quality: IC.JPEG_Q, chromaSubsampling: '4:4:4', mozjpeg: true }).toBuffer();
  return { buffer, ext: 'jpg', mime: 'image/jpeg' };
}

/**
 * 미리보기용 **덮개** — 사진을 뺀 나머지(어두운 막 · 띠 · 상자 · 글자)를 투명 PNG 로.
 * 화면은 제 캔버스에 사진을 그리고 이 그림을 얹는다. 글자를 브라우저가 따로 그리지 않는
 * 이유는 표지와 같다(text-preview 머리말): 줄바꿈이 결과물과 어긋나지 않게.
 *
 * 유리 상자는 사진을 흐려 만든다 → base(화면이 보낸, 사진이 앉은 작은 캔버스)가 있어야 한다.
 * 없으면 회색 판 위에 그린다(상자 모양과 글 자리는 맞다).
 * 로고는 넣지 않는다 — 화면이 고른 로고 파일로 직접 그린다(listTemplates 의 logo 자리).
 */
async function renderOverlay(p) {
  const tpl = getTemplate(p.brand, p.template);
  if (!tpl) throw new Error('알 수 없는 틀: ' + p.brand + '/' + p.template);
  const W = Math.round(p.W), H = Math.round(p.H), text = (p.text && typeof p.text === 'object') ? p.text : {};
  if (!tpl.photo) return endPage(W, H).png().toBuffer();
  let base = null;
  if (tpl.needsPhoto) {
    base = (p.base && p.base.length)
      ? await sharp(p.base, { failOn: 'none' }).resize(W, H, { fit: 'fill' }).flatten({ background: '#000000' }).png().toBuffer()
      : await sharp({ create: { width: W, height: H, channels: 3, background: '#808080' } }).png().toBuffer();
  }
  const layers = await buildLayers(String(p.brand).toLowerCase(), p.template, base, W, H, text, null);
  return sharp({ create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite(layers).png().toBuffer();
}

module.exports = { TEMPLATES, getTemplate, listTemplates, renderPage, renderPageFile, renderOverlay, LONG, SHORT, BOX, LABEL, PEP_LOGO };
