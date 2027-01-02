'use strict';
/**
 * 글자를 벡터 path 로 조판해 투명 PNG 레이어로 만든다 (2026-12-08 신설)
 *
 * ── 왜 이렇게 하나 ───────────────────────────────────────────
 * celebThumb.js 가 2026-08-23 에 겪어 본 그대로다:
 *   · sharp({text:{...}}) → VipsOperation: class "text" not found (프리빌트에 없음)
 *   · SVG <text>          → 렌더는 되는데 글자 픽셀 0개 (서버리스에 폰트가 없음)
 * 그래서 opentype.js 로 글자를 **path** 로 바꿔 SVG 에 넣는다. 런타임 폰트 탐색이
 * 없으므로 로컬과 Vercel 이 같은 그림을 낸다.
 *
 * ── 왜 celebThumb 에서 뽑아냈나 ────────────────────────────────
 * 인스타 스튜디오도 같은 조판이 필요해졌다(도메니코 2026-12-08 "글자얹기로 가줘").
 * 재는 방식과 그리는 방식이 어긋나면 줄바꿈 계산이 실제 결과와 달라진다 —
 * 그 둘을 두 벌로 두면 한쪽만 고쳐지는 날이 온다. 그래서 기본기는 여기 한 곳에
 * 두고 celebThumb 과 스튜디오가 같이 쓴다.
 * celebThumb 은 PSD 합성본과 픽셀 오차를 재는 회귀 테스트가 있다
 * (tests/celeb-thumb.test.js) — 이 추출이 그림을 바꾸지 않았음을 그 테스트가 증명한다.
 */

const fs = require('fs');
const path = require('path');

const ASSETS = path.join(__dirname, '..', '_assets');

/* 폰트는 이름표로 고른다. 같은 폰트를 두 군데 두지 않으려고 celeb 에셋을
   그대로 쓰고, 새로 들인 것만 fonts/ 에 둔다.

   ⚠️ 브랜드마다 쓰는 글꼴이 다르다. 2026-12-08 에 도메니코가 짚었다
   ("페퍼릿은 글자가 다르지 않아?") — 맞았다. 나는 레포에 있던 Pretendard 로
   폭만 맞춰 놓고 넘어갔는데, 어떤 글꼴이든 키우면 폭은 맞출 수 있으니 폭은
   글꼴을 가리지 못한다. 원본 글자의 **획 밀도**로 대조해 가렸다:

       PAP    Pretendard-SemiBold  밀도차 0.0063
       페퍼릿 Paperlogy-7Bold      밀도차 0.0061
              (NotoSansKR-Black 0.039 · Paperlogy-9Black 0.094 · Noto Bold 0.096)

   중간에 NotoSansKR-Black 으로 잡았다가 도메니코가 "페이퍼로지" 라고 알려 줘
   다시 쟀고, 그 말이 맞았다. scripts/layout-probe.py 가 이 대조를 다시 돌린다.

   라이선스: Paperlogy 는 SIL OFL 1.1 (폰트 파일 name 테이블에 박혀 있다).
   G마켓산스 한글 + Montserrat 라틴에서 파생됐는데 둘 다 OFL 이라 사슬이 맞다. */
const FONT_FILES = {
  ko: 'celeb/Pretendard-SemiBold.otf',       // PAP 국문
  en: 'celeb/Inter-LightItalic.otf',         // PAP 영문
  paperlogy: 'fonts/Paperlogy-7Bold.ttf',    // 페퍼릿 국문 (OFL)
  /* 속지용 (2026-12-09) — PSD 글자 레이어에 적힌 글꼴 그대로. 전부 SIL OFL 1.1. */
  interItalic: 'fonts/Inter-Italic.otf',             // PAP 속지 영문 제목
  interBold: 'fonts/Inter-Bold.otf',                 // PAP 속지 짧은 글
  interExtraLight: 'fonts/Inter-ExtraLight.otf',     // PAP 속지 영문 본문
  pretendardMedium: 'fonts/Pretendard-Medium.otf',   // PAP 속지 본문
  pretendardBold: 'fonts/Pretendard-Bold.otf',       // 짧은 글에 한글이 섞일 때
  notoRegular: 'fonts/NotoSansKR-Regular.otf',       // 페퍼릿 속지 글상자
  interRegular: 'fonts/Inter_28pt-Regular.ttf',      // PAP 아카이브 표지의 영문 한 줄
  /* 나머지 틀(시사 · 패션위크 · 스토리 · 인터뷰 · 포스트잇)이 쓰는 글꼴 — 역시 PSD 에 적힌 그대로, 전부 SIL OFL 1.1.
     IBM Plex Mono 는 레이아웃 폴더의 '추가 폰트'에 있다. 같은 폴더의 'input mono' 는 시험판이라 싣지 않는다. */
  interLight: 'fonts/Inter-Light.otf',
  interMedium: 'fonts/Inter-Medium.otf',
  interSemiBold: 'fonts/Inter-SemiBold.otf',
  interExtraBold: 'fonts/Inter-ExtraBold.otf',
  interBlack: 'fonts/Inter-Black.otf',
  pretendardExtraLight: 'fonts/Pretendard-ExtraLight.otf',
  pretendardRegular: 'fonts/Pretendard-Regular.otf',
  pretendardExtraBold: 'fonts/Pretendard-ExtraBold.otf',
  plexLight: 'fonts/IBMPlexMono-Light.ttf',
  plexRegular: 'fonts/IBMPlexMono-Regular.ttf',
  plexMedium: 'fonts/IBMPlexMono-Medium.ttf',
  plexSemiBold: 'fonts/IBMPlexMono-SemiBold.ttf',
  plexBold: 'fonts/IBMPlexMono-Bold.ttf',
};

const _cache = new Map();
function loadFont(key) {
  const file = FONT_FILES[key];
  if (!file) throw new Error('알 수 없는 폰트: ' + key);
  let f = _cache.get(key);
  if (!f) {
    const opentype = require('opentype.js');               // 지연 로드 (콜드스타트)
    const buf = fs.readFileSync(path.join(ASSETS, file));
    f = opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    _cache.set(key, f);
  }
  return f;
}

/* 자간을 포함한 실제 폭.
   ⚠️ 반드시 **글자 단위**로 잰다. Inter(OTF·TTF 둘 다)는 여러 글자를 한 번에
   넘기면 opentype.js 2.0 이 GSUB lookupType 6 / substFormat 2 에서 던진다
   (2026-08-23 실측: 'substitutionType : 62 ... is not yet supported').
   글자 단위로는 그 경로를 타지 않는다. 그리기도 같은 이유로 글자 단위다 —
   재는 방식과 그리는 방식이 같아야 줄바꿈이 실제 결과와 어긋나지 않는다.
   커닝은 포기한다: getKerningValue 가 0 을 돌려준다(GPOS 미노출). */
/* 글꼴 여럿을 한 벌처럼 쓴다 — 앞 글꼴에 없는 글자만 뒤 글꼴로 받는다.
   Inter 에는 한글이 없다. 영문 칸에 한글을 적어도 네모(□)가 아니라 글자가 나와야 한다.
   measureWith · lineToPath 가 쓰는 두 메서드만 흉내 낸다. */
function fontStack(keys) {
  const fonts = keys.map(loadFont);
  const pick = (ch) => {
    for (const f of fonts) { if (f.charToGlyphIndex(ch) > 0) return f; }
    return fonts[0];
  };
  return {
    getAdvanceWidth: (ch, size) => pick(ch).getAdvanceWidth(ch, size),
    getPath: (ch, x, y, size) => pick(ch).getPath(ch, x, y, size),
  };
}
/** 블록이 쓸 글꼴. fallback 이 있으면 한 벌로 묶는다. */
function fontOf(b) {
  return b.fallback ? fontStack([b.font, b.fallback]) : loadFont(b.font);
}
/* 양쪽 맞춤용 — 빈칸의 폭만 extra 만큼 넓힌 글꼴. 재기 · 그리기 · 상자가 전부 이 두 메서드만 쓰므로
   글꼴을 감싸면 세 군데가 한꺼번에 같은 자리를 본다. */
function spaced(font, extra) {
  if (!extra) return font;
  return {
    getAdvanceWidth: (ch, size) => font.getAdvanceWidth(ch, size) + (ch === ' ' ? extra : 0),
    getPath: (ch, x, y, size) => font.getPath(ch, x, y, size),
  };
}

function measureWith(font, size, trackPx) {
  return (text) => {
    const s = String(text || '');
    if (!s) return 0;
    let w = 0;
    for (const ch of s) w += font.getAdvanceWidth(ch, size);
    return w + trackPx * Math.max(0, Array.from(s).length - 1);
  };
}

/* 글자 윤곽을 SVG path d 로 — opentype.js 의 toPathData 를 쓰지 않는다.
   2026-12-09 실측: opentype.js 2.0 의 toPathData(2) 는 좌표의 **소수 부분만** 떼어
   문자열로 반올림한다(roundDecimal: (v - floor(v)) + 'e+2'). 좌표가 346.00000000000006 처럼
   정수에 아주 가까우면 소수 부분이 5.7e-14 — 지수 꼴로 찍히고, 거기에 'e+2' 를 붙이면
   숫자가 아니라서 'NaN' 이 나온다. 글자 자리는 폭을 더해 가며 정하므로 이런 값은 드물지 않다
   (같은 글자를 x 만 바꿔 가며 재면 Noto Sans KR 16%, Paperlogy 5%, Inter Bold 1%).
   처음 드러난 곳은 페퍼릿 속지의 가운데 정렬이다 — '형', x=333.16 →
   "C348.52 1038.32 NaN 1036.34".
   d 에 NaN 이 하나라도 있으면 librsvg 는 **거기서 그리기를 멈춘다** — 첫 줄이 중간에
   잘리고 둘째 줄이 통째로 사라졌다. 숫자를 직접 찍으면 이 길이 없다.
   표지 제목도 같은 함수를 썼다 — 운이 나쁘면 제목이 잘려 나갈 수 있었다는 뜻이다. */
function num(v) {
  const r = Math.round(v * 100) / 100;
  return Number.isFinite(r) ? String(r) : '0';
}
/* sy · base: 글자를 기준선(base)에 붙인 채 세로로만 늘린다 — 포토샵 '세로 비율'.
   PAP 속지 '짧은 글'이 Inter Bold 58 에 세로 130% 다((일반) 내용.psb · VerticalScale 1.3). */
function pathD(p, sy, base) {
  const Y = (sy && sy !== 1) ? (y) => num(base + (y - base) * sy) : num;
  let s = '';
  for (const c of p.commands) {
    if (c.type === 'M') s += 'M' + num(c.x) + ' ' + Y(c.y);
    else if (c.type === 'L') s += 'L' + num(c.x) + ' ' + Y(c.y);
    else if (c.type === 'C') s += 'C' + num(c.x1) + ' ' + Y(c.y1) + ' ' + num(c.x2) + ' ' + Y(c.y2) + ' ' + num(c.x) + ' ' + Y(c.y);
    else if (c.type === 'Q') s += 'Q' + num(c.x1) + ' ' + Y(c.y1) + ' ' + num(c.x) + ' ' + Y(c.y);
    else if (c.type === 'Z') s += 'Z';
  }
  return s;
}

/** 한 줄을 SVG path d 로. measureWith 와 같은 방식(글자 단위)이어야 한다. */
function lineToPath(font, text, x, baseline, size, trackPx, sy) {
  let cx = x;
  const out = [];
  for (const ch of String(text)) {
    out.push(pathD(font.getPath(ch, cx, baseline, size), sy, baseline));
    cx += font.getAdvanceWidth(ch, size) + trackPx;
  }
  return out.join(' ');
}

/* ── 강조색 (2026-12-09) ─────────────────────────────────────────────
   도메니코: "페퍼릿 제목 일부를 분홍으로 강조하는 기능을 만들어줘."
   페퍼릿 템플릿에는 '텍스트 하이라이트 컬러' 폴더가 있고 그 안의 레이어 이름이
   색이다(ff98b9). 템플릿 합성본에서 "제니" 두 글자가 그 색으로 칠해져 있다.

   편집자는 **칠할 말을 적는다**(예: 제니). 폰에서 글자 범위를 끌어 고르는 것보다
   쉽고, 줄바꿈이 바뀌어도 따라간다. 찾기는 줄 단위다 — 자동 줄바꿈으로 두 줄에
   걸친 말은 못 찾는다(그럴 땐 줄바꿈을 직접 넣으면 된다).
   글자 자리는 lineToPath 와 똑같다. 색만 갈라 담는다. */
function highlightMask(line, terms) {
  const chars = Array.from(String(line == null ? '' : line));
  const mask = chars.map(() => false);
  for (const raw of (Array.isArray(terms) ? terms : [])) {
    const term = Array.from(String(raw == null ? '' : raw).trim());
    if (!term.length) continue;
    for (let i = 0; i + term.length <= chars.length; i++) {
      let hit = true;
      for (let k = 0; k < term.length; k++) { if (chars[i + k] !== term[k]) { hit = false; break; } }
      if (hit) { for (let k = 0; k < term.length; k++) mask[i + k] = true; }
    }
  }
  return mask;
}

function lineToPathSplit(font, text, x, baseline, size, trackPx, mask, sy) {
  let cx = x, i = 0;
  const base = [], hi = [];
  for (const ch of String(text)) {
    ((mask && mask[i]) ? hi : base).push(pathD(font.getPath(ch, cx, baseline, size), sy, baseline));
    cx += font.getAdvanceWidth(ch, size) + trackPx;
    i++;
  }
  return { d: base.join(' '), hi: hi.join(' ') };
}

/* 줄바꿈. 공백으로 끊고, 한 낱말이 통째로 넘치면 글자 단위로 자른다
   (국문은 띄어쓰기가 드물어 낱말만으로는 못 맞춘다).
   maxLines 를 넘기면 마지막 줄 끝을 '…' 로 줄인다 — 던지지 않는다.
   celebThumb 의 wrapHeadline 은 '2줄에 못 넣으면 던진다'가 규칙이지만,
   스튜디오는 사람이 보면서 고치는 화면이라 잘라서 보여 주는 쪽이 낫다. */
/* 글자 뒤에 까는 상자 (2026-12-09) — PAP '(아카이브) 썸네일' 의 빨간 상자.
   도메니코: "빨간색 배경이 깔리는 효과는 구현이 안되나요?"
   강조할 말을 찾는 법은 분홍 강조와 같다(highlightMask). 색을 바꾸는 대신 그 말 뒤에 네모를 깐다.
   네모는 기준선에서 위로 up, 아래로 down, 좌우로 padX 만큼 — 템플릿의 '박스' 레이어를 잰 값이다. */
function lineRects(font, text, x, baseline, size, trackPx, mask, box) {
  const out = [];
  let cx = x, start = null, end = 0;
  const flush = () => {
    if (start === null) return;
    out.push({ x: start - box.padX, y: baseline - box.up, w: (end - start) + 2 * box.padX, h: box.up + box.down });
    start = null;
  };
  let i = 0;
  for (const ch of String(text)) {
    const adv = font.getAdvanceWidth(ch, size);
    if (mask && mask[i]) { if (start === null) start = cx; end = cx + adv; } else flush();
    cx += adv + trackPx; i++;
  }
  flush();
  return out;
}

function wrapLines(text, maxW, measure, maxLines) {
  const raw = String(text == null ? '' : text);
  const limit = Math.max(1, maxLines || 2);

  /* 줄바꿈을 직접 넣었으면 그대로 지킨다 — 원본 PSD 도 손으로 끊어 놨다
     ("이번 주," / "파리에서 주목해야 할 것들"). 자동 줄바꿈은 낱말 폭만 보니까
     편집자가 의도한 호흡을 못 살린다. 넣은 줄이 넘치면 그 줄만 다시 접는다. */
  if (/\n/.test(raw)) {
    const out = [];
    for (const seg of raw.split(/\n+/)) {
      if (out.length >= limit) break;
      const piece = wrapLines(seg, maxW, measure, limit - out.length);
      for (const l of piece) { if (out.length < limit) out.push(l); }
    }
    return out;
  }

  const src = raw.replace(/\s+/g, ' ').trim();
  if (!src) return [];
  const words = src.split(' ');
  const lines = [];
  let cur = '';

  const pushChunked = (word) => {
    let w = word;
    while (w && measure(w) > maxW) {
      let cut = w.length - 1;
      while (cut > 1 && measure(w.slice(0, cut)) > maxW) cut--;
      lines.push(w.slice(0, cut));
      w = w.slice(cut);
      if (lines.length >= limit) return '';
    }
    return w;
  };

  for (const word of words) {
    const tryLine = cur ? cur + ' ' + word : word;
    if (measure(tryLine) <= maxW) { cur = tryLine; continue; }
    if (cur) { lines.push(cur); cur = ''; if (lines.length >= limit) break; }
    cur = pushChunked(word);
    if (lines.length >= limit) break;
  }
  if (cur && lines.length < limit) lines.push(cur);

  /* 다 못 담았으면 마지막 줄을 줄임표로 마감한다. */
  const used = lines.join(' ');
  if (used.replace(/\s+/g, '') !== src.replace(/\s+/g, '') && lines.length) {
    let last = lines[lines.length - 1];
    while (last.length > 1 && measure(last + '…') > maxW) last = last.slice(0, -1);
    lines[lines.length - 1] = last + '…';
  }
  return lines.slice(0, limit);
}

/**
 * 블록 하나를 path 로 앉힌다.
 * @param {object} b { font, text, x, baseline, px, lead, trackEm, maxW, maxLines, align, highlight? }
 *   trackEm 은 PSD 와 같은 1/1000 em 단위. align 은 'left' | 'center' | 'right' | 'justify'.
 *   x 는 왼쪽 정렬 · 양쪽 맞춤이면 왼쪽 끝, 가운데면 가운데, 오른쪽이면 오른쪽 끝.
 *   highlight 는 강조색으로 칠할 말의 배열 — 그 글자들은 d 가 아니라 dHi 로 간다.
 * @returns {{d:string, dHi:string, lines:string[]}}
 */
/* ── 굵은 낱말 (2026-12-10) ───────────────────────────────────────────
   PAP '시사 본문' · '컬쳐 글' 의 본문에는 몇 낱말만 굵은 글꼴로 바뀌어 있다(Medium 속의 ExtraBold).
   편집자는 굵게 할 말을 적는다(강조색과 같은 방식). 굵은 글자는 폭이 달라 줄바꿈도 달라지므로
   **재기 전에** 표시해야 한다: 굵게 할 글자를 사용자 영역 문자(U+E000~)로 바꿔 두고, 글꼴을 감싸
   그 문자를 만나면 굵은 글꼴에서 원래 글자를 꺼낸다. 재기 · 접기 · 그리기가 전부 같은 자리를 본다. */
function markBold(text, terms) {
  const fwd = new Map(), rev = new Map();
  const out = String(text == null ? '' : text).split('\n').map((line) => {
    const mask = highlightMask(line, terms);
    return Array.from(line).map((ch, i) => {
      if (!mask[i] || /\s/.test(ch)) return ch;
      if (!fwd.has(ch)) { const p = String.fromCharCode(0xE000 + fwd.size); fwd.set(ch, p); rev.set(p, ch); }
      return fwd.get(ch);
    }).join('');
  }).join('\n');
  return { text: out, rev };
}
function boldAware(base, bold, rev) {
  return {
    getAdvanceWidth: (ch, size) => (rev.has(ch) ? bold.getAdvanceWidth(rev.get(ch), size) : base.getAdvanceWidth(ch, size)),
    getPath: (ch, x, y, size) => (rev.has(ch) ? bold.getPath(rev.get(ch), x, y, size) : base.getPath(ch, x, y, size)),
  };
}

function layoutBlock(b) {
  let baseFont = fontOf(b), font = baseFont;
  const px = Number(b.px) || 0;
  const baseTrack = (Number(b.trackEm) || 0) / 1000 * px, trackPx = baseTrack;
  if (!(px > 0)) return { d: '', dHi: '', lines: [] };

  /* caps: 포토샵 '모두 대문자'. 재기 전에 바꿔야 줄바꿈이 실제 폭을 따른다. */
  let src = b.caps ? String(b.text == null ? '' : b.text).toUpperCase() : b.text;
  let boldRev = null;
  const boldTerms = (Array.isArray(b.bold) ? b.bold : []).map((t) => String(t || '').trim()).filter(Boolean).map((t) => (b.caps ? t.toUpperCase() : t));
  if (boldTerms.length && b.boldFont) {
    const m = markBold(src, boldTerms);
    if (m.rev.size) { src = m.text; boldRev = m.rev; baseFont = boldAware(baseFont, fontStack([b.boldFont, b.boldFallback || b.fallback].filter(Boolean)), m.rev); font = baseFont; }
  }
  const measure = measureWith(font, px, trackPx);
  const justify = b.align === 'justify';
  let lines, paraEnd = null;
  if (justify) {
    /* 양쪽 맞춤 (포토샵 Justification 3 · 6) — 빈칸을 벌려 줄을 상자 폭(maxW)에 채운다.
       문단의 마지막 줄은 justifyLast 일 때만 채운다(6 = 모두 맞춤). 손으로 끊은 줄은 저마다 문단이다.
       그래서 문단을 따로 접어 가며 '문단 끝 줄'을 적어 둔다. */
    const limit = Math.max(1, b.maxLines || 2);
    const segs = String(src == null ? '' : src).replace(/\r\n?/g, '\n').split(/\n+/);
    const fold = (m) => {
      lines = []; paraEnd = [];
      for (const seg of segs) {
        if (lines.length >= limit) break;
        const piece = wrapLines(seg, b.maxW, m, limit - lines.length);
        piece.forEach((l, i) => { lines.push(l); paraEnd.push(i === piece.length - 1); });
      }
    };
    fold(measure);
    /* 다 못 담아 줄임표가 붙었으면, 빈칸을 20% 까지 좁혀도 되는 것으로 치고 다시 접는다 —
       포토샵 양쪽 맞춤의 낱말 간격 최소가 80% 다. 템플릿 견본 '서울에 상륙한 On을 경험해 볼 것' 이
       우리 재기로는 4px 넘쳐 '볼…' 로 잘렸다. 넘친 줄은 아래에서 빈칸을 좁혀 폭에 맞춘다. */
    const cut = lines.length && /…$/.test(lines[lines.length - 1]) && !/…\s*$/.test(String(src || ''));
    if (cut) {
      const sp = font.getAdvanceWidth(' ', px) * 0.2;
      fold((t) => measure(t) - sp * ((String(t).match(/ /g) || []).length));
    }
  } else {
    lines = wrapLines(src, b.maxW, measure, b.maxLines);
  }
  if (!lines.length) return { d: '', dHi: '', lines: [] };

  const lead = Number(b.lead) || px * 1.2;
  const sy = Number(b.scaleY) > 0 ? Number(b.scaleY) : 1;
  let terms = Array.isArray(b.highlight) ? b.highlight.filter((t) => String(t || '').trim()) : [];
  if (b.caps) terms = terms.map((t) => String(t).toUpperCase());     // 대문자로 바뀐 줄에서 찾는다
  const box = (b.box && b.box.up > 0) ? b.box : null;
  const ds = [], his = [], rects = [];
  /* 글 꾸미기(2026-12-14): dx · dy 는 조판이 끝난 뒤 통째로 옮기는 거리(px). 굵은 낱말 표시(사용자 영역 문자)가 섞인 줄에서
     색 강조를 찾을 때는 원래 글자로 되돌려 본다(글자 수가 같아 자리가 맞는다). bb 는 이 블록이 차지한 자리. */
  const offX = Number(b.dx) || 0, offY = Number(b.dy) || 0;
  const plainOf = (l) => (boldRev ? Array.from(l).map((ch) => (boldRev.has(ch) ? boldRev.get(ch) : ch)).join('') : l);
  const bb = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  lines.forEach((line0, i) => {
    let line = line0, font = baseFont, trackPx = baseTrack;
    if (justify) {
      line = line0.trim();
      const gaps = (line.match(/ /g) || []).length, n = Array.from(line).length;
      const slack = (Number(b.maxW) || 0) - measure(line);
      if (slack < 0 && gaps > 0) font = spaced(baseFont, slack / gaps);          // 넘친 줄 — 빈칸을 좁힌다
      else if (slack > 0 && (b.justifyLast || !paraEnd[i])) {
        if (gaps > 0) font = spaced(baseFont, slack / gaps);
        /* 빈칸이 없는 줄(낱말 하나)은 글자 사이를 벌린다 — 포토샵 '모두 맞춤'이 그렇게 한다
           ((스토리) 후킹.psb 의 셋째 줄 “BERGHAIN” 이 폭 전체에 퍼져 있다). */
        else if (n > 1) trackPx = baseTrack + slack / (n - 1);
      }
    }
    const w = justify ? 0 : measure(line);
    const x = (b.align === 'center' ? (b.x - w / 2) : (b.align === 'right' ? (b.x - w) : b.x)) + offX;
    const y = (Number(b.baseline) || 0) + i * lead + offY;
    const bw = justify ? (Number(b.maxW) || 0) : w;
    bb.x0 = Math.min(bb.x0, x); bb.x1 = Math.max(bb.x1, x + bw); bb.y0 = Math.min(bb.y0, y - px * 0.82 * sy); bb.y1 = Math.max(bb.y1, y + px * 0.24 * sy);
    if (box && b.boxAll) {
      /* 줄마다 통째로 상자를 깐다 — PAP '(패션위크) 타입2' 썸네일의 빨간 줄. */
      lineRects(font, line, x, y, px, trackPx, Array.from(line).map(() => true), box).forEach((r) => rects.push(r));
      ds.push(lineToPath(font, line, x, y, px, trackPx, sy));
      return;
    }
    if (!terms.length) { ds.push(lineToPath(font, line, x, y, px, trackPx, sy)); return; }
    if (box) {
      /* 상자 방식: 글자 색은 그대로 두고 뒤에 네모를 깐다. */
      lineRects(font, line, x, y, px, trackPx, highlightMask(line, terms), box).forEach((r) => rects.push(r));
      ds.push(lineToPath(font, line, x, y, px, trackPx, sy));
      return;
    }
    const part = lineToPathSplit(font, line, x, y, px, trackPx, highlightMask(plainOf(line), terms), sy);
    if (part.d) ds.push(part.d);
    if (part.hi) his.push(part.hi);
  });
  /* 굵은 낱말 표시(사용자 영역 문자)는 돌려줄 때 원래 글자로 되돌린다. */
  const plain = boldRev ? lines.map((l) => Array.from(l).map((ch) => (boldRev.has(ch) ? boldRev.get(ch) : ch)).join('')) : lines;
  return { d: ds.join(' '), dHi: his.join(' '), lines: plain, rects, bbox: bb.x1 > bb.x0 ? { x: bb.x0, y: bb.y0, w: bb.x1 - bb.x0, h: bb.y1 - bb.y0 } : null };
}

/* ── 글 꾸미기 (2026-12-14) ───────────────────────────────────────────
   도메니코: "글자는 확대나 축소 색깔지정 위치지정 좌정렬 우정렬 텍스트 지정 그림자 지정이 안되고 고정되어있음. 이런 기능을
   더 넣어서 기본적으로 매거진의 아이덴티티를 베이스로 하지만 자유롭고 창의적이게". 틀이 정한 조판을 바탕으로, 글 칸마다
   얹는 덮어쓰기다. 아무것도 안 건드리면 틀 그대로 나간다.
     s      크기 %(40~300 · 100 이 틀대로)        al   'left' | 'center' | 'right'
     col    글자 색 #rrggbb                        sh   'on' | 'off' (그림자 — 없으면 틀대로)
     font   글꼴(FONT_OPTS 의 이름)                dx dy 옮김(1080 폭 기준 px)
     em     강조할 말(쉼표로 여러 개) · emCol 강조 색 · emB 굵게
   글꼴은 싣고 있는 것(전부 SIL OFL)에서만 고른다. */
const FONT_OPTS = {
  pXLight:  { label: '프리텐다드 아주 가늘게', font: 'pretendardExtraLight' },
  pRegular: { label: '프리텐다드 보통', font: 'pretendardRegular' },
  pMedium:  { label: '프리텐다드 중간', font: 'pretendardMedium' },
  pSemi:    { label: '프리텐다드 조금 굵게', font: 'ko' },
  pBold:    { label: '프리텐다드 굵게', font: 'pretendardBold' },
  pXBold:   { label: '프리텐다드 아주 굵게', font: 'pretendardExtraBold' },
  iLightIt: { label: 'Inter 가는 기울임', font: 'en', fallback: 'pretendardRegular' },
  iItalic:  { label: 'Inter 기울임', font: 'interItalic', fallback: 'pretendardMedium' },
  iBlack:   { label: 'Inter 가장 굵게', font: 'interBlack', fallback: 'pretendardExtraBold' },
  mono:     { label: '모노 (타자기)', font: 'plexRegular', fallback: 'pretendardRegular' },
  monoBold: { label: '모노 굵게', font: 'plexBold', fallback: 'pretendardBold' },
  paper:    { label: '페이퍼로지 (Pepperit)', font: 'paperlogy' },
  noto:     { label: '노토 산스', font: 'notoRegular' },
};
const HEX6 = /^#[0-9a-f]{6}$/i;
const emTerms = (v) => String(v == null ? '' : v).split(/[,\n，、]/).map((t) => t.trim().slice(0, 60)).filter(Boolean).slice(0, 8);
/** 화면이 보낸 꾸미기 값을 걸러 낸다 — 아는 값만, 범위 안으로. 건드린 것이 없는 칸은 버린다. */
function cleanStyle(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  const lim = (v, a, z) => { const n = Number(v); return Number.isFinite(n) ? Math.max(a, Math.min(z, n)) : null; };
  for (const k of Object.keys(raw).slice(0, 16)) {
    if (!/^[A-Za-z0-9_]{1,24}$/.test(k)) continue;
    const r = raw[k], o = {};
    if (!r || typeof r !== 'object') continue;
    const s = lim(r.s, 40, 300); if (s !== null && Math.abs(s - 100) > 0.01) o.s = s;
    if (r.al === 'left' || r.al === 'center' || r.al === 'right') o.al = r.al;
    if (HEX6.test(String(r.col || ''))) o.col = String(r.col).toLowerCase();
    if (r.sh === 'on' || r.sh === 'off') o.sh = r.sh;
    if (o.sh === 'on') {
      /* 켠 그림자의 모양(2026-12-22) — 진하기 % · 퍼짐(크기) · 좌우 · 위아래(1080 폭 기준 px). 안 보내면 기본(60 · 16 · 0 · 6). */
      const a = lim(r.shOp, 0, 100), bl = lim(r.shBlur, 0, 120), sx = lim(r.shX, -300, 300), sy = lim(r.shY, -300, 300);
      if (a !== null && r.shOp !== '' && r.shOp != null) o.shOp = a;
      if (bl !== null && r.shBlur !== '' && r.shBlur != null) o.shBlur = bl;
      if (sx !== null && r.shX !== '' && r.shX != null) o.shX = sx;
      if (sy !== null && r.shY !== '' && r.shY != null) o.shY = sy;
    }
    /* 상자의 폭 · 높이(1080 폭 기준 px) — 상자 크기를 바꿀 수 있는 틀의 '_box' 칸만 쓴다. */
    const bw = lim(r.bw, 200, 1040), bh = lim(r.bh, 80, 1800);
    if (bw !== null && r.bw != null && r.bw !== '') o.bw = bw;
    if (bh !== null && r.bh != null && r.bh !== '') o.bh = bh;
    if (typeof r.font === 'string' && Object.prototype.hasOwnProperty.call(FONT_OPTS, r.font)) o.font = r.font;
    const dx = lim(r.dx, -1080, 1080), dy = lim(r.dy, -1920, 1920);
    if (dx) o.dx = dx;
    if (dy) o.dy = dy;
    const terms = emTerms(r.em);
    /* emBox(2027-01-02): 강조할 말 **뒤에 까는 상자**의 색 — 글자색은 그대로 두고 말 뒤만 칠한다('GD' · '2027 새해' 뒤의 빨간 상자). */
    if (terms.length && (HEX6.test(String(r.emCol || '')) || r.emB === true || HEX6.test(String(r.emBox || '')))) {
      o.em = terms.join(', ');
      if (HEX6.test(String(r.emCol || ''))) o.emCol = String(r.emCol).toLowerCase();
      if (r.emB === true) o.emB = true;
      if (HEX6.test(String(r.emBox || ''))) o.emBox = String(r.emBox).toLowerCase();
    }
    if (Object.keys(o).length) out[k] = o;
  }
  return out;
}
/* 칸에서 켠 그림자 → 그릴 값(px). 기본: 검정 60% · 크기 16(σ = 크기/2) · 바로 아래 6. */
const SHADOW_DEF = { op: 60, blur: 16, x: 0, y: 6 };
function shadowOf(st, u) {
  const v = (x, d) => (typeof x === 'number' && Number.isFinite(x) ? x : d);
  return { op: v(st && st.shOp, SHADOW_DEF.op) / 100, sigma: Math.max(0.3, v(st && st.shBlur, SHADOW_DEF.blur) * u / 2), dx: v(st && st.shX, SHADOW_DEF.x) * u, dy: v(st && st.shY, SHADOW_DEF.y) * u };
}

/** 블록 하나에 꾸미기를 얹는다(그 자리에서 고친다). u = W/1080. opt.noScale: 크기는 이미 반영했다(표 틀 — 뭉치를 다시 쌓는다). */
function styleBlock(b, st, u, opt) {
  if (!b || !st) return b;
  const s = (opt && opt.noScale) ? 1 : (Number(st.s) > 0 ? Number(st.s) / 100 : 1);
  if (s !== 1) {
    b.px *= s; b.lead *= s;
    if (b.box) b.box = { ...b.box, up: b.box.up * s, down: b.box.down * s, padX: b.box.padX * s };
    /* 키우면 줄이 더 접힌다 — 줄 수 한도 때문에 글이 잘리지 않게 넉넉히 푼다. */
    if (s > 1) b.maxLines = Math.ceil((b.maxLines || 2) * s) + 1;
  }
  if (st.al) {
    const mw = Number(b.maxW) || 0;
    const left = b.align === 'center' ? b.x - mw / 2 : (b.align === 'right' ? b.x - mw : b.x);     // 글상자는 그대로 두고 그 안에서 맞춘다
    b.align = st.al; b.justifyLast = false;
    b.x = st.al === 'center' ? left + mw / 2 : (st.al === 'right' ? left + mw : left);
  }
  if (st.col) b.color = st.col;
  if (st.font && FONT_OPTS[st.font]) { b.font = FONT_OPTS[st.font].font; b.fallback = FONT_OPTS[st.font].fallback; }
  const terms = emTerms(st.em);
  if (terms.length && !b.box) {
    /* 상자와 글자색 강조는 같은 자리(highlight)를 쓴다 — 둘 다 고르면 상자가 이긴다(상자 위의 글자는 제 색 그대로).
       상자의 키는 글자 크기에 맞춘다(아카이브 틀의 빨간 상자와 같은 비율: 위 0.83 · 아래 0.12). */
    if (st.emBox) { b.highlight = terms; b.highlightColor = st.emBox; b.box = { up: b.px * 0.86, down: b.px * 0.16, padX: b.px * 0.05 }; }
    else if (st.emCol) { b.highlight = terms; b.highlightColor = st.emCol; }
    if (st.emB) { b.bold = terms; b.boldFont = 'pretendardExtraBold'; b.boldFallback = undefined; }
  }
  if (st.dx) b.dx = (Number(b.dx) || 0) + st.dx * u;
  if (st.dy) b.dy = (Number(b.dy) || 0) + st.dy * u;
  if (st.sh) b.sh = st.sh;
  if (st.sh === 'on') b.shadow = shadowOf(st, u);
  return b;
}

function esc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * 블록 여럿 → 투명 배경 PNG 레이어.
 * @param {{W:number,H:number,blocks:Array,color?:string,opacity?:number,shadow?:{opacity:number,sigma:number}}} spec
 *   shadow 를 주면 글자 뒤에 검은 그림자를 깐다(opacity 0~100, sigma 는 px). 안 주면 종전과 같다.
 * @returns {Promise<Buffer|null>} 그릴 글자가 없으면 null
 */
async function textLayerPng(spec) {
  const W = Math.max(1, Math.round(spec.W)), H = Math.max(1, Math.round(spec.H));
  const parts = [], under = [], shParts = [], customs = [];
  let shAll = true;
  for (const b of (spec.blocks || [])) {
    const { d, dHi, rects, bbox } = layoutBlock(b);
    if (!d && !dHi) continue;
    /* 미리보기가 글을 손으로 옮길 수 있게, 칸마다 차지한 자리를 적어 준다(sink 가 달린 블록만). */
    if (bbox && b.sink && b.key) {
      const k = String(b.key).replace(/_(l|r|m\d+)$/, ''), o = b.sink[k];
      b.sink[k] = o ? { x: Math.min(o.x, bbox.x), y: Math.min(o.y, bbox.y), w: Math.max(o.x + o.w, bbox.x + bbox.w) - Math.min(o.x, bbox.x), h: Math.max(o.y + o.h, bbox.y + bbox.h) - Math.min(o.y, bbox.y) } : { ...bbox };
    }
    /* 그림자를 깔 블록: 레이어 전체에 그림자가 있으면 '끄기' 한 칸만 빼고, 없으면 '켜기' 한 칸만. */
    /* 칸에서 켠 그림자(b.shadow — 진하기 · 퍼짐 · 방향을 제가 정한다)는 그 칸만 따로 깐다. 레이어의 그림자는 그 칸을 건너뛴다. */
    const cs = (b.shadow && typeof b.shadow === 'object') ? b.shadow : ((b.sh === 'on' && !spec.shadow) ? shadowOf(null, W / 1080) : null);
    const shOn = !cs && !!spec.shadow && b.sh !== 'off';
    if (!shOn) shAll = false;
    const mark = parts.length, markU = under.length;
    if (rects && rects.length && /^#[0-9a-f]{3,8}$/i.test(String(b.highlightColor || ''))) {
      rects.forEach((r) => under.push('<rect x="' + num(r.x) + '" y="' + num(r.y) + '" width="' + num(r.w) + '" height="' + num(r.h) + '" fill="' + esc(b.highlightColor) + '"/>'));
    }
    const fill = /^#[0-9a-f]{3,8}$/i.test(String(b.color || '')) ? b.color : (spec.color || '#ffffff');
    const op = (typeof b.opacity === 'number' && b.opacity >= 0 && b.opacity <= 1) ? b.opacity : 1;
    if (d) parts.push('<path fill="' + esc(fill) + '" fill-opacity="' + op + '" d="' + d + '"/>');
    if (dHi) {
      /* 색이 이상하면 본문색으로 그린다 — 글자가 사라지는 것보다 낫다. */
      const hiFill = /^#[0-9a-f]{3,8}$/i.test(String(b.highlightColor || '')) ? b.highlightColor : fill;
      parts.push('<path fill="' + esc(hiFill) + '" fill-opacity="' + op + '" d="' + dHi + '"/>');
    }
    if (shOn) { for (let q = markU; q < under.length; q++) shParts.push(under[q]); for (let q = mark; q < parts.length; q++) shParts.push(parts[q]); }
    if (cs) customs.push({ sh: cs, parts: under.slice(markU).concat(parts.slice(mark)) });
  }
  if (!parts.length) return null;
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '">'
    + under.join('') + parts.join('') + '</svg>';     // 네모가 글자 아래
  const sharp = require('sharp');
  const glyphs = await sharp(Buffer.from(svg)).png().toBuffer();
  /* 그림자 값: 레이어의 것(표지 — 브랜드 값) 또는, 칸에서 켠 경우의 기본(검정 60% · 1080 폭 기준 크기 60px). */
  const on = spec.shadow && Number(spec.shadow.opacity) > 0 && Number(spec.shadow.sigma) > 0;
  const sh = on ? spec.shadow : null;
  const svgOf = (list) => sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '">' + list.join('') + '</svg>')).png().toBuffer();
  let top = glyphs;
  if (sh && shParts.length) {
    if (shAll) top = await withShadow(glyphs, W, H, Math.min(100, Number(sh.opacity)) / 100, Number(sh.sigma));
    /* 몇 칸만 그림자를 까는 경우 — 그 칸들만 따로 그려 흐린 뒤, 전체 글자를 그 위에 얹는다. */
    else top = await withShadow(await svgOf(shParts), W, H, Math.min(100, Number(sh.opacity)) / 100, Number(sh.sigma), glyphs);
  }
  if (!customs.length) return top;
  /* 칸에서 켠 그림자 — 그 칸의 글자 모양을 흐려, 정한 방향으로 밀어 깐다. 글자는 그 위에. */
  const layers = [];
  for (const c of customs) {
    if (!(c.sh.op > 0)) continue;
    layers.push(await dropRaw(await svgOf(c.parts), W, H, c.sh));
  }
  if (!layers.length) return top;
  layers.push({ input: top, left: 0, top: 0 });
  return sharp({ create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).composite(layers).png().toBuffer();
}

/** 글자 그림(png)의 모양을 흐려 (dx, dy) 만큼 민 검정 그림자 겹. sh: { op 0~1, sigma px, dx px, dy px } */
async function dropRaw(png, W, H, sh) {
  const sharp = require('sharp');
  const { data } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const alpha = Buffer.alloc(W * H);
  for (let i = 0; i < W * H; i++) alpha[i] = data[i * 4 + 3];
  const sigma = Math.max(0.3, Number(sh.sigma) || 0.3), k = sigma >= 16 ? 8 : (sigma >= 6 ? 4 : 1);
  const sw = Math.max(1, Math.round(W / k)), shh = Math.max(1, Math.round(H / k));
  /* 줄이기+흐리기와 늘리기는 파이프라인 둘로(withShadow 주석 참고). */
  const down = await sharp(alpha, { raw: { width: W, height: H, channels: 1 } }).resize(sw, shh, { fit: 'fill', kernel: 'cubic' }).blur(Math.max(0.3, sigma / k)).raw().toBuffer({ resolveWithObject: true });
  const up = await sharp(down.data, { raw: { width: down.info.width, height: down.info.height, channels: down.info.channels } }).resize(W, H, { fit: 'fill', kernel: 'cubic' }).raw().toBuffer({ resolveWithObject: true });
  const ch = up.info.channels, dx = Math.round(Number(sh.dx) || 0), dy = Math.round(Number(sh.dy) || 0), op = Math.max(0, Math.min(1, Number(sh.op) || 0));
  const rgba = Buffer.alloc(W * H * 4);
  for (let y = Math.max(0, dy); y < Math.min(H, H + dy); y++) {
    for (let x = Math.max(0, dx); x < Math.min(W, W + dx); x++) rgba[(y * W + x) * 4 + 3] = Math.round(up.data[((y - dy) * W + (x - dx)) * ch] * op);
  }
  return { input: rgba, raw: { width: W, height: H, channels: 4 }, left: 0, top: 0 };
}

/* ── 글자 그림자 (2026-12-09) ─────────────────────────────────────────
   템플릿 글자 레이어에는 드롭 섀도가 걸려 있다(검정 · 곱하기 · 거리 0):
     PAP    불투명도 60% · 크기 100px      페퍼릿  불투명도 50% · 크기 200px  (1080 폭 기준)
   ⚠️ 그런데 템플릿에서는 **꺼져 있다**(효과 전체 스위치 masterFXSwitch=false).
      합성본을 재도 글자 둘레가 어두워져 있지 않다. 페퍼릿 PSD 의 안내 폴더
      "텍스트가 안 보일 땐 → 그림자 효과의 불투명도와 크기 조정" 이 쓰임새를 말해
      준다 — 사진이 밝아 글자가 묻힐 때만 켜는 장치다. 그래서 앱에서도 기본은 끔.

   거리가 0 이라 방향이 없다: 글자 모양을 흐려서 글자 뒤에 까는 것뿐이다.
   크기가 큰 흐림은 느리므로 1/8 로 줄여 흐린 뒤 다시 늘린다(어차피 뭉개진 그림이다).
   ⚠️ 포토샵의 '크기 N px' 를 가우시안 σ = N/2 로 옮겼다. 템플릿이 꺼져 있어
      합성본과 대조해 맞추지는 못했다 — 근사다. */
async function withShadow(glyphPng, W, H, opacity, sigma, topPng) {
  const sharp = require('sharp');
  const { data } = await sharp(glyphPng).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const alpha = Buffer.alloc(W * H);
  for (let i = 0; i < W * H; i++) alpha[i] = data[i * 4 + 3];

  const k = sigma >= 16 ? 8 : (sigma >= 6 ? 4 : 1);
  const sw = Math.max(1, Math.round(W / k)), shh = Math.max(1, Math.round(H / k));
  /* ⚠️ 줄였다 → 흐렸다 → 늘렸다 를 **파이프라인 둘로** 나눈다.
     sharp 는 한 파이프라인에 resize 를 두 번 쓰면 마지막 것만 남긴다. 2026-12-09 까지 여기가
     한 줄이었고, 그래서 줄이기가 사라진 채 원래 크기에서 σ/k 만 흐려졌다 — 그림자가 뜻한
     크기의 1/8 (PAP 6px, 페퍼릿 12px) 로 글자에 바싹 붙어 나갔다. 템플릿 값은 크기 100 · 200px 이다. */
  const down = await sharp(alpha, { raw: { width: W, height: H, channels: 1 } })
    .resize(sw, shh, { fit: 'fill', kernel: 'cubic' })
    .blur(Math.max(0.3, sigma / k))
    .raw().toBuffer({ resolveWithObject: true });
  const small = await sharp(down.data, { raw: { width: down.info.width, height: down.info.height, channels: down.info.channels } })
    .resize(W, H, { fit: 'fill', kernel: 'cubic' })
    .raw().toBuffer({ resolveWithObject: true });
  const ch = small.info.channels;

  const rgba = Buffer.alloc(W * H * 4);                 // 검정, 알파만 채운다
  for (let i = 0; i < W * H; i++) rgba[i * 4 + 3] = Math.round(small.data[i * ch] * opacity);
  return sharp(rgba, { raw: { width: W, height: H, channels: 4 } })
    .composite([{ input: topPng || glyphPng, left: 0, top: 0 }])       // topPng: 그림자는 glyphPng 로 만들고, 위에는 이것을 얹는다
    .png().toBuffer();
}

module.exports = { FONT_FILES, loadFont, fontStack, fontOf, pathD, measureWith, lineToPath, wrapLines, layoutBlock, textLayerPng, highlightMask, FONT_OPTS, cleanStyle, styleBlock, shadowOf, dropRaw, SHADOW_DEF };
