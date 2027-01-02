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
        { key: 'sub', label: '영문 본문 (없어도 됨)', rows: 4, placeholder: 'English text', from: 'body', multiline: true },
      ],
    },
    /* (아카이브) 썸네일.psd — 가운데 정렬 제목, 고른 말 뒤에 빨간 상자. '국문 크게' 쪽만 넣었다
       (@pap_magazine 의 실제 게시물이 이쪽이다). 틀 이름은 PSD 파일 이름을 따랐다. */
    archive: {
      label: '아카이브', short: '아카이브', photo: true, logo: 'pap', thumb: true,
      fields: [
        { key: 'ko', label: '큰 제목 · 2줄까지', rows: 2, placeholder: '눌러 담은\n사랑의 기록' },
        /* from: 이 칸은 저 칸(국문)을 번역해 채운다 — 화면이 타자를 멈추면 번역을 청한다.
           도메니코 2026-12-09: "한글로 쓰면 전부 자동으로 영어로 번역해줘". */
        { key: 'en', label: '영문 한 줄 (대문자로 나가요)', rows: 1, placeholder: 'Love, Pressed and Kept', from: 'ko' },
        { key: 'hi', label: '빨간 상자를 깔 말 · 쉼표로 여러 개', rows: 1, type: 'line', placeholder: '눌러 담은, 사랑의' },
        { key: 'pos', label: '자리', rows: 1, type: 'choice', options: [{ key: 'top', label: '위' }, { key: 'center', label: '가운데' }, { key: 'bottom', label: '아래' }] },
      ],
    },
    /* (카드) 썸네일.psb — 사진 아래쪽의 테두리 상자. 제목 · 영문 부제 · 해시태그 · 로고가 한 틀 안에 있다.
       로고가 상자의 일부라(오른쪽 아래 귀) 미리보기 덮개에 같이 그려 보낸다(logo: 'overlay'). */
    card: {
      label: '카드', short: '카드', photo: true, needsPhoto: true, logo: 'overlay', thumb: true,
      fields: [
        { key: 'ko', label: '제목 · 2줄까지', rows: 2, placeholder: '버섯 가죽 드레스를 입은\n플로렌스 퓨' },
        { key: 'en', label: '영문 부제 · 2줄까지', rows: 2, placeholder: 'English subtitle', from: 'ko' },
        { key: 'tag', label: '해시태그 (대문자로 나가요)', rows: 1, type: 'line', placeholder: '#FlorencePugh #IrisVanHerpen' },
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
      label: '아래 글상자', short: '글상자', photo: true, needsPhoto: true, logo: 'pep',
      boxSize: { w: [240, 1000, 876], h: [120, 1200, 262] },
      fields: [{ key: 'body', label: '글 · 4줄까지', rows: 3, placeholder: '사진 아래 상자에 들어갈 글' }],
    },
    label: {
      label: '작은 글상자', short: '딱지', photo: true, logo: 'pep',
      fields: [{ key: 'body', label: '글 · 3줄까지', rows: 2, placeholder: '짧은 한두 줄' }],
    },
    /* once: 게시물에 하나만, 맨 뒤에 붙는 장. (사진 없는 다른 틀 — 글 카드 · 포스트잇 — 은 몇 장이든 아무 자리에나 둔다.) */
    end: { label: '마지막 장', short: '끝', photo: false, once: true, fields: [] },
  },
};

/* ── 사진 분할 (2026-12-22) ───────────────────────────────────────────
   도메니코: "이미지 한페이지에 2분할 4분할 6분할등 분할을 해서 넣을수있게해줘".
   한 장을 칸으로 나눠 사진을 여러 장 넣는다. 첫 칸은 이 장의 사진(확대 · 이동이 그 칸 안에서 먹는다), 나머지는 칸마다 고른다.
   우리 PSD 에 없는 새 틀이다 — 글도 로고도 없이 사진만 나눠 담는다. 두 브랜드가 같이 쓴다.
   grid: 그리는 손이 gridLayers. rawPhoto: 미리보기 때 화면이 앉히지 않은 사진과 확대 · 이동 값을 보낸다(칸에 앉히는 것은 서버).
   when: 그 칸이 필요한 나누기에서만 화면에 보인다. */
const GRID_SPEC = {
  label: '사진 분할 (2 · 4 · 6)', short: '분할', group: '분할', photo: true, needsPhoto: true, grid: true, rawPhoto: true,
  fields: [
    { key: 'n', label: '나누기', rows: 1, type: 'choice', options: [{ key: '2v', label: '위아래 2' }, { key: '2h', label: '좌우 2' }, { key: '4', label: '4분할' }, { key: '6', label: '6분할' }] },
    { key: 'gap', label: '사이 줄', rows: 1, type: 'choice', options: [{ key: 'none', label: '없음' }, { key: 'white', label: '흰 줄' }, { key: 'black', label: '검은 줄' }] },
    { key: 'p2', label: '둘째 칸 사진', rows: 1, type: 'photo' },
    { key: 'p3', label: '셋째 칸 사진', rows: 1, type: 'photo', when: { key: 'n', in: ['4', '6'] } },
    { key: 'p4', label: '넷째 칸 사진', rows: 1, type: 'photo', when: { key: 'n', in: ['4', '6'] } },
    { key: 'p5', label: '다섯째 칸 사진', rows: 1, type: 'photo', when: { key: 'n', in: ['6'] } },
    { key: 'p6', label: '여섯째 칸 사진', rows: 1, type: 'photo', when: { key: 'n', in: ['6'] } },
  ],
};
const GRID = { cells: { '2v': [1, 2], '2h': [2, 1], '4': [2, 2], '6': [2, 3] }, gap: 10 };
/* 고르는 칸의 값 — 안 골랐으면 가운데 것(화면이 눌려 있다고 보여 주는 것과 같다). */
function choiceOf(spec, key, text) {
  const f = spec.fields.find((x) => x.key === key), v = String((text && text[key]) || '');
  return f.options.some((o) => o.key === v) ? v : f.options[Math.floor(f.options.length / 2)].key;
}
/** 분할의 칸들 — [{x, y, w, h}] (행 먼저). 줄 두께만큼 띄운다. */
function gridCells(n, gap, W, H) {
  const [cols, rows] = GRID.cells[n] || GRID.cells['4'], g = gap === 'none' ? 0 : Math.max(2, Math.round(GRID.gap * W / 1080));
  const edge = (i, k, L) => Math.round(i * (L + g) / k), out = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const x = edge(c, cols, W), y = edge(r, rows, H);
    out.push({ x, y, w: edge(c + 1, cols, W) - g - x, h: edge(r + 1, rows, H) - g - y });
  }
  return out;
}
async function gridLayers(raw, photos, W, H, text, adj) {
  const n = choiceOf(GRID_SPEC, 'n', text), gap = choiceOf(GRID_SPEC, 'gap', text), out = [];
  const cells = gridCells(n, gap, W, H);
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i], src = i === 0 ? raw : (photos && photos['p' + (i + 1)]);
    let img;
    if (src && src.length) {
      img = i === 0 ? await sharp(await photoCanvas(src, c.w, c.h, adj)).flatten({ background: '#000000' }).png().toBuffer()
        : await sharp(src, { failOn: 'none' }).rotate().resize(c.w, c.h, { fit: 'cover', position: 'centre' }).flatten({ background: '#000000' }).png().toBuffer();
    } else img = await sharp({ create: { width: c.w, height: c.h, channels: 3, background: '#cfcfcf' } }).png().toBuffer();     // 아직 안 고른 칸
    out.push({ input: img, left: c.x, top: c.y });
  }
  return { layers: out, bg: gap === 'white' ? '#ffffff' : '#000000' };
}
async function gridPage(raw, photos, W, H, text, adj) {
  const g = await gridLayers(raw, photos, W, H, text, adj);
  return sharp({ create: { width: W, height: H, channels: 3, background: g.bg } }).composite(g.layers).png().toBuffer();
}

/* 영상에도 얹을 수 있는 틀 — 사진 없이도 그려지는 것 전부(2026-12-22. 도메니코: "영상에 텍스트도 올릴수있게해줘. 표지는
   만들수있는데 그외에 것들이안되네"). 사진을 흐려 만드는 상자 · 사진 색에 맞추는 상자 · 분할은 영상에서 그릴 수 없다. */
/* 영상이 드는 창 — 고른 모양(위에만 / 위아래)에 따라 다르다. 없으면 null(영상 전체 위에 얹는 틀). */
function winOf(brand, key, text) {
  const sp = PS.getSheet(String(brand || '').toLowerCase(), key);
  if (!sp) return null;
  const v = PS.pickVariant(sp, (text && typeof text === 'object') ? text : {});
  return v.win ? { top: v.win.top, bottom: v.win.bottom } : null;
}
/* 화면에 내려 주는 꼴: 어느 칸의 어느 값일 때 창이 달라지는지. */
function winByOf(brand, key) {
  const sp = PS.getSheet(String(brand || '').toLowerCase(), key);
  if (!sp || !sp.by || Array.isArray(sp.choice)) return null;
  const vals = {};
  Object.keys(sp.by).forEach((k) => { if (sp.by[k].win) vals[k] = { top: sp.by[k].win.top, bottom: sp.by[k].win.bottom }; });
  return Object.keys(vals).length ? { key: sp.choice, vals } : null;
}
function videoOk(tpl) { return !!tpl && !!tpl.photo && !tpl.needsPhoto && !tpl.split && !tpl.grid; }

/* 레이아웃 폴더의 나머지 틀 — 값의 표로 적어 둔 것(pageSheets)을 같은 목록에 얹는다.
   sheet: 그리는 손이 pageSheets.layersSheet 라는 표시. group: 화면이 틀을 묶어 보여 주는 이름. */
const PS = require('./pageSheets');
for (const brand of Object.keys(PS.SHEETS)) {
  for (const k of Object.keys(PS.SHEETS[brand])) {
    const s = PS.SHEETS[brand][k];
    if (Object.prototype.hasOwnProperty.call(TEMPLATES[brand], k)) throw new Error('틀 이름이 겹칩니다: ' + brand + '/' + k);
    TEMPLATES[brand][k] = { label: s.label, short: s.short, group: s.group, photo: !s.noPhoto, needsPhoto: !!s.needsPhoto, sheet: true, fields: s.fields,
      thumb: !!s.thumb, aspect: s.H0 === 1920 ? '9:16' : '', split: s.split || null,
      /* video: 영상에도 얹는 틀(바이럴 — 위아래 검은 띠). win: 영상이 드는 창(1080 폭 기준 위 · 아래 띠의 두께). */
      video: !!s.video, win: s.win || null };
  }
}

/* 사진 분할은 목록의 맨 뒤에 둔다(손으로 짠 틀 → 표로 옮긴 틀 → 분할). */
TEMPLATES.pap.grid = GRID_SPEC;
TEMPLATES.pepperit.grid = GRID_SPEC;

function getTemplate(brand, key) {
  const b = TEMPLATES[String(brand || '').toLowerCase()];
  return (b && Object.prototype.hasOwnProperty.call(b, key)) ? b[key] : null;
}

/* 꾸밀 수 있는 칸 — 실제로 글자로 찍히는 칸만(고르는 칸 · 사진 칸 · '굵게 할 말' 같은 도움 칸은 빠진다).
   표 틀은 뭉치(stacks)에 적힌 칸 이름에서 읽고, 손으로 짠 틀은 아래 표에 적는다. */
const LEGACY_STYLE = {
  pap: { long: ['title', 'body', 'sub'], archive: ['ko', 'en'], card: ['ko', 'en', 'tag'], short: ['quote'] },
  pepperit: { box: ['body'], label: ['body'] },
};
function styleKeys(brand, key) {
  const br = String(brand || '').toLowerCase();
  if (LEGACY_STYLE[br] && LEGACY_STYLE[br][key]) return LEGACY_STYLE[br][key].slice();
  const spec = PS.getSheet(br, key);
  if (!spec) return [];
  const seen = {};
  const eat = (v) => ((v && v.stacks) || []).forEach((st) => (st.items || []).forEach((it) => { seen[it.f] = 1; }));
  eat(spec);
  Object.keys(spec.by || {}).forEach((k) => eat(spec.by[k]));
  return Object.keys(seen);
}

/** 화면에 내려보내는 목록 — 표지는 여기 없다(화면이 따로 안다). */
function listTemplates(brand) {
  const b = TEMPLATES[String(brand || '').toLowerCase()] || {};
  return Object.keys(b).map((k) => { const sk = styleKeys(brand, k); return {
    key: k, label: b[k].label, short: b[k].short, group: b[k].group || '', photo: b[k].photo, once: !!b[k].once, needsPhoto: !!b[k].needsPhoto,
    /* thumb: 썸네일로 쓰는 틀(화면의 첫 목록). aspect: 세로(9:16)로 잰 틀 — 고르면 판형도 같이 옮긴다. */
    thumb: !!b[k].thumb, aspect: b[k].aspect || '',
    video: videoOk(b[k]), win: b[k].win ? { top: b[k].win.top, bottom: b[k].win.bottom } : null, winBy: winByOf(brand, k),
    /* rawPhoto: 미리보기에 앉히지 않은 사진을 보낸다(분할). boxSize: 상자의 폭 · 높이를 바꿀 수 있는 틀 — [최소, 최대, 기본](1080 폭 기준).
       move: 틀 전체를 옮기고 키울 수 있다(판에 붙은 막 · 띠는 제자리). */
    rawPhoto: !!b[k].rawPhoto, boxSize: b[k].boxSize || null, move: !!b[k].photo && !b[k].split && !b[k].grid || (!b[k].photo && !!b[k].sheet),
    /* split: 사진이 창 안에 드는 틀(분할 배치) — 화면이 미리보기 사진을 창 크기로 앉혀 보내도록 창의 치수를 내려 준다. */
    split: b[k].split ? { gutter: b[k].split.gutter, top: b[k].split.top, bottom: b[k].split.bottom, half: b[k].split.half } : null,
    /* 로고를 서버가 덮개에 그려 주는 틀 — 화면은 로고 켬/끔과 로고 색을 미리보기 요청에 실어 보낸다. */
    logoInOverlay: b[k].logo === 'overlay',
    /* 로고는 화면이 직접 그린다(고른 로고 파일을 이미 들고 있다). 자리만 내려 준다 — 폭 비율(%). */
    logo: b[k].logo === 'pep' ? { leftPct: PEP_LOGO.left / 10.8, topPct: PEP_LOGO.top / 10.8, widthPct: PEP_LOGO.width / 10.8 }
      /* 아래 가운데 — 표지와 같은 로고 자리(폭 15% · 아래 1% · 농도 85%). */
      : (b[k].logo === 'pap' ? { bottomCenter: true, widthPct: ARCHIVE.logoPct, padPct: ARCHIVE.logoPad, alpha: ARCHIVE.logoAlpha } : null),
    /* style: 이 칸은 꾸밀 수 있다(크기 · 색 · 정렬 · 글꼴 · 강조 · 옮김 · 그림자) — 화면이 칸 아래에 '꾸미기' 를 단다. */
    fields: b[k].fields.map((f) => ({ ...f, options: f.options ? f.options.map((o) => ({ ...o })) : undefined, when: f.when ? { key: f.when.key, in: f.when.in.slice() } : undefined, style: sk.indexOf(f.key) >= 0 || undefined })),
  }; });
}

function clean(v, max) {
  return String(v == null ? '' : v).replace(/\r\n?/g, '\n').slice(0, max || 1200);
}

/* 글자 블록을 만든다. 크기·행간·자간은 PSD 값, 색은 #rrggbb. */
function blk(u, o, opt) {
  const b = {
    key: o.key || 'b', font: o.font, fallback: o.fallback, text: o.text,
    x: o.x, align: o.align || 'left', maxW: o.maxW, maxLines: o.maxLines,
    px: o.px * u, lead: o.lead * u, trackEm: o.trackEm || 0, baseline: o.baseline, color: o.color,
    caps: !!o.caps, scaleY: o.scaleY || 1,
  };
  /* 글 꾸미기(2026-12-14) — 칸마다 얹는 덮어쓰기(크기 · 색 · 정렬 · 글꼴 · 강조 · 옮김 · 그림자). opt.boxes 는 칸이 차지한 자리를 받는 그릇. */
  if (opt) {
    if (opt.sty && opt.sty[b.key]) TL.styleBlock(b, opt.sty[b.key], u);
    if (opt.boxes) b.sink = opt.boxes;
  }
  return b;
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
async function layersLong(W, H, text, opt) {
  const u = W / 1080, out = [{ ...solid(W, H, [0, 0, 0], 0.6), fixed: true }], blocks = [];
  const title = clean(text.title, 200), body = clean(text.body, 1200), sub = clean(text.sub, 1200);
  if (title.trim()) {
    blocks.push(blk(u, { key: 'title', font: 'interItalic', fallback: 'pretendardMedium', text: title, x: LONG.titleX * u, maxW: LONG.maxW * u,
      maxLines: 2, px: 42, lead: 50, trackEm: -40, baseline: LONG.titleBase * u, color: '#ffffff' }, opt));
  }
  const floor = H - LONG.bottom * u;                    // 글이 이 아래로 내려가지 않는다
  let y = LONG.bodyBase * u;
  if (body.trim()) {
    const maxLines = Math.max(1, Math.floor((floor - y) / (70 * u)) + 1);
    const b = blk(u, { key: 'body', font: 'pretendardMedium', text: body, x: LONG.x * u, maxW: LONG.maxW * u,
      maxLines, px: 50, lead: 70, trackEm: -20, baseline: y, color: '#ffffff' }, opt);
    blocks.push(b);
    y += (lineCount(b) - 1) * b.lead + LONG.gap * u;                 // b.lead: 꾸미기로 키웠으면 그만큼 더 내려간다(안 건드리면 70)
  } else {
    y += (38 - 50) * 0.72 * u;                           // 본문이 없으면 영문이 그 자리에서 시작한다
  }
  if (sub.trim() && y <= floor) {
    const maxLines = Math.max(1, Math.floor((floor - y) / (58 * u)) + 1);
    blocks.push(blk(u, { key: 'sub', font: 'interExtraLight', fallback: 'pretendardMedium', text: sub, x: LONG.x * u, maxW: LONG.maxW * u,
      maxLines, px: 38, lead: 58, trackEm: -40, baseline: y, color: '#ffffff' }, opt));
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
async function layersShort(W, H, text, opt) {
  const u = W / 1080, out = [];
  const band = Math.min(H, Math.round(SHORT.bandH * u)), top = Math.max(0, Math.round(H / 2 - band / 2));
  const col = Buffer.alloc(band * 4);
  for (let y = 0; y < band; y++) {
    const d = Math.min(y, band - 1 - y) / u;
    col[y * 4 + 3] = Math.round(255 * SHORT.bandAlpha * rampAt(d));
  }
  const { data, info } = await sharp(col, { raw: { width: 1, height: band, channels: 4 } })
    .resize(W, band, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
  out.push({ input: data, raw: { width: info.width, height: info.height, channels: info.channels }, left: 0, top, fixed: true });

  const quote = clean(text.quote, 300);
  if (quote.trim()) {
    const b = blk(u, { key: 'quote', font: 'interBold', fallback: 'pretendardBold', text: quote, x: W / 2, align: 'center', maxW: 900 * u,
      maxLines: 3, px: 58, lead: 68, trackEm: -26, baseline: 0, color: '#ffffff', caps: true, scaleY: 1.3 }, opt);
    const n = lineCount(b);
    b.baseline = H / 2 + SHORT.midBase * (b.px / 58) - ((n - 1) / 2) * b.lead;
    const png = await TL.textLayerPng({ W, H, blocks: [b] });
    if (png) out.push({ input: png, left: 0, top: 0 });
  }
  return out;
}

/* ── PAP 아카이브 ─────────────────────────────────────────────────────
   (아카이브) 썸네일.psd · '국문 Center' 폴더를 쟀다(1080×1350).
     국문  Pretendard-Bold 80/85 가운데 정렬          ink 577–649 · 662–734
     영문  Inter-Regular 47.2 · 가로 82.6% · 세로 105.9% · 자간 -30 · 대문자   ink 745–792
           (글자 레이어가 가로로 눌려 있다 — 우리 식으로는 39px 에 세로 128.2%.
            처음엔 세로 배율만 읽고 50px 로 그렸다가 폭이 585 로 나와(템플릿 480) 다시 읽었다.)
     상자  (151,22,22) — 글자색은 그대로 흰색, 고른 말 뒤에만 깐다
           국문: 글자 위 3 · 아래 2 · 좌우 4    영문: 대문자 꼭대기에 맞춤 · 아래 4 · 좌우 7
     띠    검정 20% · 높이 965 · 위아래 320 에 걸쳐 풀린다 · 가운데가 글 뭉치 가운데보다 9 위
     로고  표지와 같다(아래 가운데)
   위 · 아래 자리는 같은 뭉치를 -269 · +259 옮긴 것이다('국문 Top' · '국문 Bottom' 폴더). */
const ARCHIVE = {
  cx: 546.1, koBase: 640.9, koLead: 85, enBase: 782.4, enCx: 540.3, enPx: 39, enScaleY: 1.282,
  shift: { top: -269, center: 0, bottom: 259 },
  red: '#971616',
  koBox: { up: 66.4, down: 9.6, padX: 2 }, enBox: { up: 37.4, down: 2.6, padX: 5 },
  bandH: 965, bandAlpha: 0.20, bandMid: 675.5,
  ramp: [[0, 0.003], [40, 0.057], [80, 0.168], [120, 0.352], [160, 0.583], [200, 0.773], [240, 0.892], [280, 0.976], [320, 1]],
  logoPct: 15, logoPad: 1, logoAlpha: 85,
};
function rampOf(table, d) {
  for (let i = 1; i < table.length; i++) {
    if (d <= table[i][0]) { const a = table[i - 1], b = table[i]; return a[1] + (b[1] - a[1]) * ((d - a[0]) / (b[0] - a[0])); }
  }
  return 1;
}
async function bandLayer(W, H, midY, bandH, alpha, table) {
  const u = W / 1080, band = Math.round(bandH * u), top = Math.round(midY - band / 2);
  const y0 = Math.max(0, top), y1 = Math.min(H, top + band);
  if (y1 <= y0) return null;
  const col = Buffer.alloc((y1 - y0) * 4);
  for (let y = y0; y < y1; y++) {
    const d = Math.min(y - top, top + band - 1 - y) / u;
    col[(y - y0) * 4 + 3] = Math.round(255 * alpha * rampOf(table, d));
  }
  const { data, info } = await sharp(col, { raw: { width: 1, height: y1 - y0, channels: 4 } })
    .resize(W, y1 - y0, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
  return { input: data, raw: { width: info.width, height: info.height, channels: info.channels }, left: 0, top: y0 };
}
function parseTerms(v) {
  return String(v == null ? '' : v).split(/[,\n，、]/).map((t) => t.trim().slice(0, 40)).filter(Boolean).slice(0, 6);
}
async function layersArchive(W, H, text, logoRaw, opt) {
  const u = W / 1080, out = [];
  const pos = Object.prototype.hasOwnProperty.call(ARCHIVE.shift, text.pos) ? text.pos : 'center';
  /* 가운데 자리는 판형의 가운데를 따라간다(1350 높이에서 잰 값을 가운데 기준으로 옮긴다).
     위는 위에서, 아래는 아래에서 잰다. */
  const dy = pos === 'top' ? ARCHIVE.shift.top * u
    : (pos === 'bottom' ? (H - 1350 * u) + ARCHIVE.shift.bottom * u : (H - 1350 * u) / 2);
  const band = await bandLayer(W, H, ARCHIVE.bandMid * u + dy, ARCHIVE.bandH, ARCHIVE.bandAlpha, ARCHIVE.ramp);
  if (band) { band.fixed = true; out.push(band); }

  const ko = clean(text.ko, 200), en = clean(text.en, 200).replace(/\n+/g, ' '), terms = parseTerms(text.hi);
  const blocks = [];
  let n = 2;
  if (ko.trim()) {
    const b = blk(u, { key: 'ko', font: 'pretendardBold', text: ko, x: ARCHIVE.cx * u, align: 'center', maxW: 900 * u,
      maxLines: 2, px: 80, lead: ARCHIVE.koLead, trackEm: 0, baseline: ARCHIVE.koBase * u + dy, color: '#ffffff' }, opt);
    b.highlight = terms; b.highlightColor = ARCHIVE.red;
    b.box = { up: ARCHIVE.koBox.up * u, down: ARCHIVE.koBox.down * u, padX: ARCHIVE.koBox.padX * u };
    n = lineCount(b);
    /* 한 줄이면 두 줄 자리의 **아랫줄**에 쓴다(2026-12-22. 도메니코: "제목 두줄이 맥시멈인데 한줄로 썼을 경우에는 두줄중 위가
       아닌 아래에 쓰여져야해"). 영문은 제자리에 둔다 — 종전에는 국문이 윗줄에 남고 영문이 한 줄 올라왔다. */
    if (n === 1) b.baseline += b.lead;
    blocks.push(b);
  }
  if (en.trim()) {
    /* 영문은 국문 마지막 줄 바로 아래 — 국문이 한 줄이어도 아랫줄에 쓰니 자리는 늘 같다. */
    const b = blk(u, { key: 'en', font: 'interRegular', fallback: 'pretendardMedium', text: en, x: ARCHIVE.enCx * u, align: 'center', maxW: 940 * u,
      /* 자간: PSD 는 -30 인데 0 으로 쓴다. 폴더에 있는 Inter 는 28pt 용(글자 사이가 좁게 깎인 것)뿐이라
         -30 을 더 주면 폭이 456 이 된다(템플릿 480). 0 일 때 480 에 맞는다. */
      maxLines: 1, px: ARCHIVE.enPx, lead: 50, trackEm: 0, scaleY: ARCHIVE.enScaleY, baseline: ARCHIVE.enBase * u + dy, color: '#ffffff', caps: true }, opt);
    b.highlight = terms; b.highlightColor = ARCHIVE.red;
    b.box = { up: ARCHIVE.enBox.up * u, down: ARCHIVE.enBox.down * u, padX: ARCHIVE.enBox.padX * u };
    blocks.push(b);
  }
  const png = await TL.textLayerPng({ W, H, blocks });
  if (png) out.push({ input: png, left: 0, top: 0 });

  if (logoRaw) {
    const lm = await sharp(logoRaw).metadata();
    const lw = Math.max(1, Math.round(W * ARCHIVE.logoPct / 100)), lh = Math.max(1, Math.round(lw * lm.height / lm.width));
    const { data, info } = await sharp(logoRaw).resize(lw, lh, { fit: 'fill' }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    for (let i = 3; i < data.length; i += 4) data[i] = Math.round(data[i] * ARCHIVE.logoAlpha / 100);
    out.push({ input: data, raw: { width: info.width, height: info.height, channels: info.channels },
      left: Math.round((W - lw) / 2), top: Math.round(H - lh - H * ARCHIVE.logoPad / 100), fixed: true });
  }
  return out;
}

/* ── PAP 카드 ────────────────────────────────────────────────────────
   (카드) 썸네일.psb (1080×1350). 전부 **아래에서** 잰다 — 판형이 길어져도 바닥에서 같은 거리다.
     상자   '박스' 레이어의 모양 그대로(card-mask.png) — 오른쪽 아래에 로고가 앉는 귀가 달려 있다.
            안쪽: 사진을 σ8 로 흐리고 검정 25% 를 덮는다
            (합성본에서 글 없는 자리의 밝기비 0.749 · 흐림은 σ8 에서 잔차가 가장 작다 0.71).
     테두리 '박스라인' 레이어 그대로(card-line.png) — 흰 선
     제목   Pretendard-Bold 60/66            기준선 920.9   그림자 검정 44% · 아래 6 · 크기 4
     부제   Inter-Italic 30/36 자간 -40      기준선 1043.1  그림자 검정 44% · 아래 4 · 크기 4
     태그   Pretendard-Medium 30 · 대문자 · 자간 -20   기준선 1170.1  그림자 55% · 아래 5 · 크기 2
     로고   ink 가 (856,1123)–(938,1174) 에 오게 — 로고 파일의 여백을 잘라 폭 82 로
   글자 그림자는 이 템플릿에서 **켜져 있다**(일반 썸네일과 다르다 — layout-probe --effects 로 확인).
   포토샵의 '크기' 는 σ = 크기/2 로 옮긴다(상자 그림자 때 맞춰 본 환산). */
const CARD = {
  ox: 76, oy: 837, w: 928, h: 368, blur: 8, dark: 0.25,
  x: 117, koBase: 920.9, enBase: 1043.1, tagBase: 1170.1, maxW: 850, tagMaxW: 630,
  koShadow: { opacity: 0.44, dy: 6, sigma: 2 }, enShadow: { opacity: 0.44, dy: 4, sigma: 2 }, tagShadow: { opacity: 0.55, dy: 5, sigma: 1 },
  logo: { left: 856, top: 1123, width: 82 },
};
const _cardAsset = {};
function cardAsset(name) {
  if (!_cardAsset[name]) _cardAsset[name] = fs.readFileSync(path.join(ASSETS, 'pap', name));
  return _cardAsset[name];
}
/* 글자 한 덩이 + 아래로 떨어지는 그림자. 그림자는 글자 모양을 흐려 dy 만큼 내려 깐 검정이다. */
async function textWithDrop(W, H, block, sh, u) {
  /* 이 틀은 그림자를 직접 깐다 — 칸의 그림자 표시(sh)는 여기서 읽고, 글자 겹에는 넘기지 않는다(두 번 깔리지 않게). */
  const png = await TL.textLayerPng({ W, H, blocks: [(block.sh && !block.shadow) ? { ...block, sh: undefined } : block] });
  if (!png) return [];
  /* 끈 칸은 그림자 없이. 제 그림자를 따로 켠 칸(block.shadow)은 글자 겹이 이미 깔았다. */
  if (block.sh === 'off' || block.shadow) return [{ input: png, left: 0, top: 0 }];
  const a = await sharp(png).ensureAlpha().extractChannel(3).blur(Math.max(0.3, sh.sigma * u)).raw().toBuffer();
  const dy = Math.round(sh.dy * u), rgba = Buffer.alloc(W * H * 4);
  for (let y = dy; y < H; y++) {
    const src = (y - dy) * W, dst = y * W;
    for (let x = 0; x < W; x++) rgba[(dst + x) * 4 + 3] = Math.round(a[src + x] * sh.opacity);
  }
  return [{ input: rgba, raw: { width: W, height: H, channels: 4 }, left: 0, top: 0 }, { input: png, left: 0, top: 0 }];
}
async function layersCard(base, W, H, text, logoRaw, opt) {
  const u = W / 1080, out = [];
  const yb = (y) => H - (1350 - y) * u;                    // 1350 높이에서 잰 y 를 바닥 기준으로
  const bx = Math.round(CARD.ox * u), by = Math.round(yb(CARD.oy)), bw = Math.round(CARD.w * u), bh = Math.round(CARD.h * u);

  /* 상자 안: 흐린 사진 + 검정 25%, 상자 모양으로 오려 낸다 */
  const region = await sharp(base).extract({ left: bx, top: by, width: bw, height: bh }).removeAlpha()
    .blur(Math.max(0.3, CARD.blur * u)).raw().toBuffer();
  const mask = await sharp(cardAsset('card-mask.png')).resize(bw, bh, { fit: 'fill' }).extractChannel(0).raw().toBuffer();
  const line = await sharp(cardAsset('card-line.png')).resize(bw, bh, { fit: 'fill' }).extractChannel(0).raw().toBuffer();
  const glass = Buffer.alloc(bw * bh * 4), rim = Buffer.alloc(bw * bh * 4), k = 1 - CARD.dark;
  for (let i = 0; i < bw * bh; i++) {
    glass[i * 4] = Math.round(region[i * 3] * k); glass[i * 4 + 1] = Math.round(region[i * 3 + 1] * k); glass[i * 4 + 2] = Math.round(region[i * 3 + 2] * k);
    glass[i * 4 + 3] = mask[i];
    rim[i * 4] = 255; rim[i * 4 + 1] = 255; rim[i * 4 + 2] = 255; rim[i * 4 + 3] = line[i];
  }
  out.push({ input: glass, raw: { width: bw, height: bh, channels: 4 }, left: bx, top: by });
  out.push({ input: rim, raw: { width: bw, height: bh, channels: 4 }, left: bx, top: by });

  const ko = clean(text.ko, 200), en = clean(text.en, 300), tag = clean(text.tag, 120).replace(/\n+/g, ' ');
  /* 제목은 두 줄까지 — 한 줄이면 **아랫줄**에 쓴다(2026-12-22. 도메니코: "제목 두줄이 맥시멈인데 한줄로 썼을 경우에는 두줄중 위가
     아닌 아래에 쓰여져야해"). 종전에는 윗줄에 남아 부제와의 사이가 한 줄만큼 벌어졌다. 부제는 PSB 에서 잰 제자리에 둔다. */
  const bKo = ko.trim() ? blk(u, { key: 'ko', font: 'pretendardBold', text: ko, x: CARD.x * u, maxW: CARD.maxW * u,
    maxLines: 2, px: 60, lead: 66, trackEm: 0, baseline: yb(CARD.koBase), color: '#ffffff' }, opt) : null;
  const bEn = en.trim() ? blk(u, { key: 'en', font: 'interItalic', fallback: 'pretendardMedium', text: en, x: CARD.x * u, maxW: CARD.maxW * u,
    maxLines: 2, px: 30, lead: 36, trackEm: -40, baseline: yb(CARD.enBase), color: '#ffffff' }, opt) : null;
  if (bKo && lineCount(bKo) === 1) bKo.baseline += bKo.lead;
  if (bKo) (await textWithDrop(W, H, bKo, CARD.koShadow, u)).forEach((l) => out.push(l));
  if (bEn) (await textWithDrop(W, H, bEn, CARD.enShadow, u)).forEach((l) => out.push(l));
  if (tag.trim()) {
    (await textWithDrop(W, H, blk(u, { key: 'tag', font: 'pretendardMedium', text: tag, x: CARD.x * u, maxW: CARD.tagMaxW * u,
      /* 자간: PSD 는 -20 인데 -6 으로 쓴다 — 대문자 간격 보정(짧은 글 틀과 같은 이유). -20 이면 폭이 500, 템플릿은 512. */
      maxLines: 1, px: 30, lead: 36, trackEm: -6, baseline: yb(CARD.tagBase), color: '#ffffff', caps: true }, opt), CARD.tagShadow, u)).forEach((l) => out.push(l));
  }
  if (logoRaw) {
    /* 로고 파일에는 투명 여백이 있다 — 잘라 내고 글자 폭을 82 에 맞춘다. */
    const ink = await sharp(logoRaw).trim().toBuffer();
    const lw = Math.max(1, Math.round(CARD.logo.width * u));
    out.push({ input: await sharp(ink).resize({ width: lw }).png().toBuffer(), left: Math.round(CARD.logo.left * u), top: Math.round(yb(CARD.logo.top)) });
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
async function layersBox(base, W, H, text, logoRaw, opt) {
  const u = W / 1080, out = [];
  /* 상자의 폭 · 높이를 바꿀 수 있다(2026-12-22. 도메니코: "텍스트 박스도 아래에만 되니 좁고 길게 만들어서 왼쪽에 배치한다던지").
     크기는 꾸미기의 '_box' 칸(bw · bh — 1080 폭 기준)이 정하고, 자리는 '틀 전체 옮기기' 가 옮긴다. 안 건드리면 PSD 값 그대로다. */
  const bs = (opt && opt.sty && opt.sty._box) || null;
  const BW = (bs && bs.bw) ? bs.bw : BOX.w, BH = (bs && bs.bh) ? Math.min(bs.bh, Math.max(120, H / u - BOX.bottom - 40)) : BOX.h;
  const bw = Math.round(BW * u), bh = Math.round(BH * u);
  const bx = (bs && bs.bw) ? Math.round((W - bw) / 2) : Math.round(BOX.x * u), by = Math.round(H - BOX.bottom * u - BH * u), r = BOX.r * u;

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
    const b = blk(u, { key: 'body', font: 'notoRegular', text: body, x: bs ? bx + bw / 2 : W / 2, align: 'center', maxW: bs ? Math.max(60, BW - 40) * u : BOX.textMaxW * u,
      maxLines: bs ? Math.max(1, Math.floor((BH - 80) / 40)) : 4, px: 30, lead: 40, trackEm: 0, baseline: 0, color: '#1a1a1a' }, opt);
    const n = lineCount(b);
    b.baseline = by + bh / 2 + BOX.midBase * (b.px / 30) - ((n - 1) / 2) * b.lead;
    const png = await TL.textLayerPng({ W, H, blocks: [b] });
    if (png) out.push({ input: png, left: 0, top: 0 });
  }
  const logo = await pepLogoLayer(logoRaw, W);
  if (logo) { logo.fixed = true; out.push(logo); }
  return out;
}

/* ── 페퍼릿 작은 글상자 (Sub-2) ─────────────────────────────────────────
   왼쪽 아래의 분홍 딱지. 폭은 글에 맞춰 늘고(글 폭 + 183), 아래 변이 고정이다.
     상자 (247,208,222) · 왼쪽 92 · 아래 229 · 높이 36 + 줄 수 × 40
     글   Noto Sans KR Regular 30/40 검정, 상자 가운데 정렬 */
const LABEL = { left: 92, bottom: 229, padW: 179, padH: 36, color: [247, 208, 222], firstBase: 49.7, minW: 260 };
async function layersLabel(W, H, text, logoRaw, opt) {
  const u = W / 1080, out = [];
  const body = clean(text.body, 200);
  if (body.trim()) {
    const b = blk(u, { key: 'body', font: 'notoRegular', text: body, x: 0, align: 'center', maxW: (1080 - 2 * LABEL.left - LABEL.padW) * u,
      maxLines: 3, px: 30, lead: 40, trackEm: 0, baseline: 0, color: '#000000' }, opt);
    b.align = 'center';                                    // 딱지는 글 폭에 맞춰 늘어난다 — 정렬은 늘 가운데(꾸미기의 정렬은 여기서 뜻이 없다)
    const lines = TL.layoutBlock({ ...b, dx: 0, dy: 0 }).lines;
    const measure = TL.measureWith(TL.fontOf(b), b.px, 0);
    const tw = Math.max.apply(null, lines.map((l) => measure(l)));
    const bw = Math.round(Math.max(LABEL.minW * u, tw + LABEL.padW * u)), bh = Math.round((LABEL.padH + (b.lead / u) * lines.length) * u);
    const bx = Math.round(LABEL.left * u), by = Math.round(H - LABEL.bottom * u - bh);
    out.push({ input: { create: { width: bw, height: bh, channels: 4, background: { r: LABEL.color[0], g: LABEL.color[1], b: LABEL.color[2], alpha: 1 } } }, left: bx, top: by });
    b.x = bx + bw / 2;
    b.baseline = by + (LABEL.padH / 2) * u + (LABEL.firstBase - LABEL.padH / 2) * (b.lead / 40);     // 키운 글은 상자 안에서 같은 비율로 앉는다
    const png = await TL.textLayerPng({ W, H, blocks: [b] });
    if (png) out.push({ input: png, left: 0, top: 0 });
  }
  const logo = await pepLogoLayer(logoRaw, W);
  if (logo) { logo.fixed = true; out.push(logo); }
  return out;
}

/* 틀의 겹(layer)들. base = 사진이 앉은 캔버스(PNG) — 유리 상자만 쓴다. */
async function buildLayers(brand, template, base, W, H, text, logoRaw, photos, opt) {
  if (brand === 'pap' && template === 'long') return layersLong(W, H, text, opt);
  if (brand === 'pap' && template === 'short') return layersShort(W, H, text, opt);
  if (brand === 'pap' && template === 'archive') return layersArchive(W, H, text, logoRaw, opt);
  if (brand === 'pap' && template === 'card') return layersCard(base, W, H, text, logoRaw, opt);
  if (brand === 'pepperit' && template === 'box') return layersBox(base, W, H, text, logoRaw, opt);
  if (brand === 'pepperit' && template === 'label') return layersLabel(W, H, text, logoRaw, opt);
  const sheet = PS.getSheet(brand, template);
  if (sheet) return PS.layersSheet(sheet, base, W, H, text, photos, opt);
  throw new Error('구현되지 않은 틀: ' + brand + '/' + template);
}

function endPage(W, H) {
  /* 마지막 장 — 완성된 그림을 판형에 맞춰 채운다(가운데 기준). */
  return sharp(path.join(ASSETS, 'pepperit', 'end.png')).resize(W, H, { fit: 'cover', position: 'centre' }).flatten({ background: '#faf6f0' });
}

/* 사진 없이 들어가는 표 틀(글 카드 · 포스트잇) — 바탕색 위에 겹을 얹은 불투명 장. 미리보기도 같은 그림을 쓴다. */
async function sheetPage(brand, template, W, H, text, opt) {
  const spec = PS.getSheet(String(brand).toLowerCase(), template);
  const layers = await buildMoved(String(brand).toLowerCase(), template, null, W, H, text, null, null, opt);
  return sharp({ create: { width: W, height: H, channels: 3, background: PS.sheetBg(spec, text) || '#000000' } }).composite(layers).png().toBuffer();
}

/* ── 틀 전체 옮기기 · 크기 (2026-12-22) ───────────────────────────────
   도메니코: "캐러셀 이미지 위에 얹는 엽서 메모장 같은것들이나 글자쓰는 것들 등 모든 것에 대한 위치를 자유자재로 옮기고
   크기도 자유자재로". 꾸미기의 '_all' 칸(dx · dy · s)이 사진 위에 얹는 것 전부(종이 · 상자 · 글)를 한 덩어리로 옮기고 키운다.
   판에 붙어 있는 겹(어두운 막 · 띠 · 로고 — fixed)은 제자리에 둔다.
   키울 때는 그림을 늘리지 않는다 — 판을 s 배 크기로 다시 그려서(글자가 또렷하다) 제 자리에 오려 붙인다.
   크기는 덩어리의 가운데를 붙잡고 바뀐다(아래쪽 상자를 줄여도 가운데로 끌려오지 않는다).
   사진을 흐려 만드는 상자(유리)는 옮겨 간 자리의 사진을 흐려야 한다 — 그 자리의 사진을 오려서 넘긴다. */
const plainLayer = (l) => { const o = { ...l }; delete o.fixed; return o; };
async function regionOf(base, W, H, ox, oy, W2, H2) {
  const x0 = Math.max(0, ox), y0 = Math.max(0, oy), x1 = Math.min(W, ox + W2), y1 = Math.min(H, oy + H2);
  const bg = sharp({ create: { width: W2, height: H2, channels: 3, background: '#000000' } });
  if (x1 <= x0 || y1 <= y0) return bg.png().toBuffer();
  const part = await sharp(base).extract({ left: x0, top: y0, width: x1 - x0, height: y1 - y0 }).png().toBuffer();
  return bg.composite([{ input: part, left: x0 - ox, top: y0 - oy }]).png().toBuffer();
}
/* 그림에서 투명하지 않은 곳이 차지한 네모. 없으면 null. */
async function bboxOf(png) {
  const { data, info } = await sharp(png).ensureAlpha().extractChannel(3).raw().toBuffer({ resolveWithObject: true });
  let x0 = info.width, y0 = info.height, x1 = -1, y1 = -1;
  for (let y = 0; y < info.height; y++) { const row = y * info.width; for (let x = 0; x < info.width; x++) if (data[row + x] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
async function buildMoved(brand, template, base, W, H, text, logoRaw, photos, opt) {
  const g = opt && opt.sty && opt.sty._all, tpl = getTemplate(brand, template);
  const s = (g && g.s) ? g.s / 100 : 1, u = W / 1080, gx = g ? (g.dx || 0) * u : 0, gy = g ? (g.dy || 0) * u : 0;
  if (!g || (s === 1 && !gx && !gy) || !tpl || tpl.split || tpl.grid) {
    const ls = await buildLayers(brand, template, base, W, H, text, logoRaw, photos, opt);
    /* 미리보기(boxes 를 받아 가는 쪽)에는 덩어리가 차지한 자리도 적어 준다 — 화면이 '전체 옮기기' 때 어디가 움직이는지 그린다. */
    if (opt && opt.boxes && tpl && !tpl.split && !tpl.grid) {
      const mv = ls.filter((l) => !l.fixed).map(plainLayer);
      if (mv.length) {
        const bb0 = await bboxOf(await sharp({ create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite(mv).png().toBuffer());
        if (bb0) opt.boxes._all = bb0;
      }
    }
    return ls.map(plainLayer);
  }
  const sty = { ...opt.sty }; delete sty._all;
  const grey = (w, h) => sharp({ create: { width: w, height: h, channels: 3, background: '#808080' } }).png().toBuffer();
  /* 판에 붙은 겹이 있는 틀만 제 크기로 한 번 더 그린다 — 있는지는 작은 판(폭 270)으로 먼저 본다(큰 판을 두 번 그리면 느리다). */
  const sw = Math.min(W, 270), shh = Math.max(8, Math.round(H * sw / W));
  const anyFixed = (await buildLayers(brand, template, base ? await grey(sw, shh) : null, sw, shh, text, logoRaw, photos, { sty, boxes: null })).some((l) => l.fixed);
  const fixed = anyFixed ? (await buildLayers(brand, template, base, W, H, text, logoRaw, photos, { sty, boxes: null })).filter((l) => l.fixed).map(plainLayer) : [];
  const W2 = Math.max(8, Math.round(W * s)), H2 = Math.max(8, Math.round(H * s));
  const clear = () => sharp({ create: { width: W2, height: H2, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } });
  const paintM = async (base2, boxes) => clear().composite((await buildLayers(brand, template, base2, W2, H2, text, logoRaw, photos, { sty, boxes })).filter((l) => !l.fixed).map(plainLayer)).png().toBuffer();
  /* 덩어리가 차지한 자리(s 배 판 위) → 가운데를 붙잡는 옮김값. 사진이 필요한 틀은 먼저 회색 판으로 자리만 잰다. */
  const b2 = {};
  let M, bb;
  if (base) {
    /* 자리만 재는 것이라 작은 판(폭 540 안팎)으로 그려 잰 뒤 늘린다. */
    if (s !== 1) {
      const q = Math.max(1, W2 / 540), pw = Math.max(8, Math.round(W2 / q)), ph = Math.max(8, Math.round(H2 / q));
      const ls = (await buildLayers(brand, template, await grey(pw, ph), pw, ph, text, logoRaw, photos, { sty, boxes: null })).filter((l) => !l.fixed).map(plainLayer);
      const pb = ls.length ? await bboxOf(await sharp({ create: { width: pw, height: ph, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite(ls).png().toBuffer()) : null;
      bb = pb ? { x: pb.x * W2 / pw, y: pb.y * H2 / ph, w: pb.w * W2 / pw, h: pb.h * H2 / ph } : null;
    }
  } else { M = await paintM(null, b2); bb = await bboxOf(M); }
  const cx = bb ? bb.x + bb.w / 2 : W2 / 2, cy = bb ? bb.y + bb.h / 2 : H2 / 2;
  const ox = Math.round(cx / s - cx + gx), oy = Math.round(cy / s - cy + gy);
  if (base) { M = await paintM(await regionOf(base, W, H, ox, oy, W2, H2), b2); bb = await bboxOf(M); }
  if (opt.boxes) {
    Object.keys(b2).forEach((k) => { opt.boxes[k] = { x: b2[k].x + ox, y: b2[k].y + oy, w: b2[k].w, h: b2[k].h }; });
    if (bb) opt.boxes._all = { x: bb.x + ox, y: bb.y + oy, w: bb.w, h: bb.h };
  }
  const x0 = Math.max(0, ox), y0 = Math.max(0, oy), x1 = Math.min(W, ox + W2), y1 = Math.min(H, oy + H2);
  if (x1 <= x0 || y1 <= y0) return fixed;
  const part = await sharp(M).extract({ left: x0 - ox, top: y0 - oy, width: x1 - x0, height: y1 - y0 }).png().toBuffer();
  return fixed.concat([{ input: part, left: x0, top: y0 }]);
}

/* 글 꾸미기 — 요청의 style(칸 이름 → 덮어쓰기)을 걸러 그리기 쪽에 넘길 꼴로. boxes 가 있으면 칸이 차지한 자리를 거기 적는다. */
function styleOpt(p) {
  const sty = TL.cleanStyle(p && p.style);
  const any = Object.keys(sty).length > 0;
  return (any || (p && p.boxes)) ? { sty, boxes: (p && p.boxes) || null } : undefined;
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
  if (!tpl.photo) return tpl.sheet ? sheetPage(p.brand, p.template, W, H, text, styleOpt(p)) : endPage(W, H).png().toBuffer();
  if (!p.raw || !p.raw.length) throw new Error('이 틀은 사진이 필요합니다');
  if (tpl.grid) return gridPage(p.raw, p.photos, W, H, text, p.adj);

  if (tpl.split) {
    /* 분할 배치 — 사진은 판 전체가 아니라 위 창에 앉힌다(확대 · 이동이 창 안에서 먹는다). 판은 틀이 다 덮는다. */
    const fr = PS.splitFrames(tpl.split, W, H).top;
    const inFrame = await photoCanvas(p.raw, fr.w, fr.h, p.adj);
    const ls = await buildMoved(String(p.brand).toLowerCase(), p.template, inFrame, W, H, text, p.logoRaw, p.photos, styleOpt(p));
    return sharp({ create: { width: W, height: H, channels: 3, background: '#000000' } }).composite(ls).png().toBuffer();
  }
  const base = await photoCanvas(p.raw, W, H, p.adj);
  const layers = await buildMoved(String(p.brand).toLowerCase(), p.template, base, W, H, text, p.logoRaw, p.photos, styleOpt(p));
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
  if (!tpl.photo) return tpl.sheet ? sheetPage(p.brand, p.template, W, H, text, styleOpt(p)) : endPage(W, H).png().toBuffer();
  /* 분할 — 화면이 보낸(앉히지 않은) 사진을 칸에 앉혀 판 전체를 그려 준다. 사진이 아직 없으면 회색 칸. */
  if (tpl.grid) return gridPage((p.base && p.base.length) ? p.base : null, p.photos, W, H, text, p.adj);
  let base = null;
  if (tpl.needsPhoto) {
    /* 분할 배치의 base 는 창 크기 사진이다 — 판 크기로 늘리지 않고 그대로 넘긴다(틀이 창에 채워 넣는다). */
    base = (p.base && p.base.length)
      ? (tpl.split ? await sharp(p.base, { failOn: 'none' }).flatten({ background: '#000000' }).png().toBuffer()
        : await sharp(p.base, { failOn: 'none' }).resize(W, H, { fit: 'fill' }).flatten({ background: '#000000' }).png().toBuffer())
      : await sharp({ create: { width: W, height: H, channels: 3, background: '#808080' } }).png().toBuffer();
  }
  /* 로고는 보통 화면이 그린다. 로고가 틀의 일부인 것(카드)만 여기서 같이 그린다. */
  /* withLogo: 영상 장의 미리보기 — 영상 위에는 화면이 로고를 따로 그리지 못하니 덮개에 같이 그려 준다(굽는 그림과 같게). */
  const layers = await buildMoved(String(p.brand).toLowerCase(), p.template, base, W, H, text, (tpl.logo === 'overlay' || p.withLogo) ? (p.logoRaw || null) : null, p.photos, styleOpt(p));
  return sharp({ create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite(layers).png().toBuffer();
}

/**
 * 사진 없이 — **사진만 뺀 전부**(어두운 막 · 띠 · 상자 · 글자 · 로고)를 결과물 크기의 투명 PNG 로.
 * 도메니코 2026-12-10: "섬네일 사진없이 글자만 써서 png로 만들수 있게도 해줘" (바탕 = 투명, 넣을 것 = 사진만 뺀 전부).
 * 다른 편집 앱에서 영상 · 사진 위에 그대로 얹어 쓰는 그림이다. 인스타에는 올리지 않는다(투명 PNG 는 받지 않는다).
 * 사진이 있어야 그려지는 틀(유리 상자 · 사진 색에 맞추는 상자 · 분할)은 만들 수 없다.
 */
async function renderBareFile(p) {
  const tpl = getTemplate(p.brand, p.template);
  if (!tpl) throw new Error('알 수 없는 틀: ' + p.brand + '/' + p.template);
  if (!tpl.photo || tpl.needsPhoto) throw new Error('이 틀은 사진 없이 만들 수 없습니다: ' + p.template);
  const W = Math.round(p.W), H = Math.round(p.H), text = (p.text && typeof p.text === 'object') ? p.text : {};
  const layers = await buildMoved(String(p.brand).toLowerCase(), p.template, null, W, H, text, p.logoRaw || null, {}, styleOpt(p));
  const buffer = await sharp({ create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite(layers).png({ compressionLevel: 9 }).toBuffer();
  return { buffer, ext: 'png', mime: 'image/png' };
}

module.exports = { TEMPLATES, getTemplate, listTemplates, styleKeys, videoOk, winOf, gridCells, GRID, renderPage, renderPageFile, renderOverlay, renderBareFile, LONG, SHORT, ARCHIVE, CARD, BOX, LABEL, PEP_LOGO };
