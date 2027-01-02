/**
 * PAP EDIT 자막 (2027-01-02 신설)
 *
 * 도메니코 2027-01-02: (GD 새해 인사 릴스를 보내며) "이거 어플에서 안만들어지네" — 안 되는 것으로 고른 것 가운데 하나가
 * **시간에 따라 바뀌는 자막**, 넣는 방법으로 고른 것은 "자동 받아쓰기 + 고치기".
 *
 * 여기 있는 것:
 *   cleanCues · cleanSubStyle   화면이 보낸 자막 줄(시작 · 끝 · 글)과 모양을 거른다
 *   cueStrips                   줄마다 글자 띠(투명 PNG)를 만든다 — 굽기(videoOverlay.burnIntro)가 제 시간에만 얹는다.
 *                               글자는 속지 · 표지와 같은 손(textLayer)이 그린다: 서버에 글꼴이 없어도 나오고, 줄바꿈이 같다.
 *   groupWords · splitByTime    받아쓴 낱말(시간이 달린)을 읽기 좋은 짧은 줄로 묶는다
 *   transcribe                  영상에서 소리를 뽑아 받아쓴다
 *
 * 받아쓰기는 OpenAI 의 음성 인식(POST /v1/audio/transcriptions)을 쓴다 — 사이트가 번역에 쓰는 것과 같은 키(OPENAI_API_KEY).
 * 첫 길: whisper-1 에 낱말마다의 시간을 달라고 한다(verbose_json · timestamp_granularities). 낱말 시간은 whisper-1 만 준다.
 * ⚠️ OpenAI 문서(2026-12 확인)는 whisper-1 이 **2027-02-26 에 종료**된다고 적고 있다. 그래서 둘째 길을 같이 둔다:
 *    소리의 쉬는 자리(ffmpeg silencedetect)로 말 덩어리를 나눠 덩어리마다 글만 받아쓴다 — 시간을 안 주는 모델로도 된다.
 *    첫 길이 거절되면(모델 없음 등) 둘째 길로 간다. 모델 이름은 환경 변수로 바꿀 수 있다(STUDIO_STT_MODEL · STUDIO_STT_FALLBACK).
 * 아무것도 저장하지 않는다. 소리 파일은 임시 폴더에 잠깐 두었다 지운다.
 */
'use strict';

/* 글자 그리는 손은 띠를 만들 때만 부른다 — 받아쓰기만 하는 길은 글꼴 · 그림 도구를 싣지 않는다. */
function tl() { return require('./textLayer'); }
function sharp(...a) { return require('sharp')(...a); }

const MAX_CUES = 120;          // 한 영상의 자막 줄 수
const MAX_TEXT = 80;           // 한 줄의 글자 수
const MIN_LEN = 0.25;          // 한 줄이 떠 있는 가장 짧은 시간(초)
const STT_URL = 'https://api.openai.com/v1/audio/transcriptions';
const HEX6 = /^#[0-9a-f]{6}$/i;
const HANGUL = /[ㄱ-ㆎ가-힣]/;

/* 자막의 기본 모양 — 흰 글자 · 가운데 · 화면 높이의 82% 자리 · 그림자 켬. 크기는 1080 폭 기준 px. */
const SUB_DEF = { size: 46, y: 82, col: '#ffffff', font: 'pRegular', sh: 'on' };

/** 화면이 보낸 자막 줄을 거른다 → [{ s, e, t }] (시작순 · 서로 겹치지 않게). */
function cleanCues(raw, dur) {
  const list = Array.isArray(raw) ? raw : [];
  const max = Number(dur) > 0 ? Number(dur) : 36000, out = [];
  for (const c of list.slice(0, MAX_CUES * 2)) {
    if (!c || typeof c !== 'object') continue;
    const t = String(c.t == null ? '' : c.t).replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '').replace(/[ \t]+/g, ' ').trim().slice(0, MAX_TEXT);
    let s = Number(c.s), e = Number(c.e);
    if (!t || !Number.isFinite(s) || !Number.isFinite(e)) continue;
    s = Math.max(0, Math.min(max, s)); e = Math.max(0, Math.min(max, e));
    if (e - s < MIN_LEN) e = s + MIN_LEN;
    out.push({ s: Math.round(s * 100) / 100, e: Math.round(e * 100) / 100, t });
  }
  out.sort((a, b) => (a.s - b.s) || (a.e - b.e));
  /* 두 줄이 같은 때에 겹쳐 뜨지 않게 — 앞 줄을 다음 줄이 시작할 때 끝낸다. 거의 같이 시작하면 앞 줄을 잠깐 보이고 다음 줄을 그 뒤로 민다. */
  const r2 = (n) => Math.round(n * 100) / 100;
  for (let i = 0; i + 1 < out.length; i++) {
    const a = out[i], b = out[i + 1];
    if (a.e <= b.s) continue;
    if (b.s - a.s >= MIN_LEN) a.e = b.s;
    else { a.e = r2(a.s + MIN_LEN); b.s = a.e; if (b.e - b.s < MIN_LEN) b.e = r2(b.s + MIN_LEN); }
  }
  return out.slice(0, MAX_CUES);
}

/** 자막의 모양을 거른다 — 아는 값만, 범위 안으로. */
function cleanSubStyle(raw) {
  const r = (raw && typeof raw === 'object') ? raw : {}, lim = (v, a, z, d) => { const n = Number(v); return (v === '' || v == null || !Number.isFinite(n)) ? d : Math.max(a, Math.min(z, n)); };
  return {
    size: lim(r.size, 20, 140, SUB_DEF.size),
    y: lim(r.y, 4, 96, SUB_DEF.y),
    col: HEX6.test(String(r.col || '')) ? String(r.col).toLowerCase() : SUB_DEF.col,
    font: (typeof r.font === 'string' && Object.prototype.hasOwnProperty.call(tl().FONT_OPTS, r.font)) ? r.font : SUB_DEF.font,
    sh: r.sh === 'off' ? 'off' : 'on',
  };
}

/**
 * 그릴 수 있는 글자만 남긴다 — 실린 글꼴에 없는 글자(이모지 등)는 빈 네모로 찍히므로 뺀다.
 * (실린 글꼴은 글자 윤곽으로 그린다. 색이 있는 이모지 글꼴은 그렇게 그릴 수 없다.)
 */
function drawable(text, st) {
  const TL = tl(), f = TL.FONT_OPTS[st.font] || TL.FONT_OPTS[SUB_DEF.font];
  const fonts = [f.font, f.fallback || 'pretendardRegular'].map((k) => { try { return TL.loadFont(k); } catch (_) { return null; } }).filter(Boolean);
  return Array.from(String(text || '')).filter((ch) => ch === ' ' || ch === '\n' || (!/[\u200d\ufe0e\ufe0f]/.test(ch) && fonts.some((fo) => fo.charToGlyphIndex(ch) > 0)))
    .join('').replace(/[ \t]+/g, ' ').trim();
}

/** 자막 줄 하나의 글자 블록(결과물 px). 두 줄까지 접히고, 뭉치의 가운데가 y% 자리에 온다. */
function cueBlock(text, st, W, H) {
  const TL = tl(), u = W / 1080, f = TL.FONT_OPTS[st.font] || TL.FONT_OPTS[SUB_DEF.font], px = st.size * u, lead = px * 1.28;
  const b = { key: 'sub', font: f.font, fallback: f.fallback || 'pretendardRegular', text, x: W / 2, align: 'center', maxW: W * 0.88, maxLines: 2,
    px, lead, trackEm: 0, baseline: 0, color: st.col, caps: false, scaleY: 1 };
  const n = Math.max(1, TL.layoutBlock({ ...b }).lines.length);
  b.baseline = H * st.y / 100 + px * 0.34 - ((n - 1) / 2) * lead;
  /* 그림자 — 영상 위에서 글자가 묻히지 않게 가까이 짙게(검정 75% · 크기 14 · 아래 3). */
  if (st.sh === 'on') { b.sh = 'on'; b.shadow = { op: 0.75, sigma: Math.max(0.3, 7 * u), dx: 0, dy: 3 * u }; }
  return b;
}

/**
 * 줄마다 글자 띠를 만든다 → [{ png, x, y, s, e }]. 판 전체 크기의 그림이 아니라 글자가 있는 띠만 오려 낸다
 * (영상 한 프레임마다 얹는 그림이라 작을수록 빠르다).
 */
async function cueStrips(cues, style, W, H) {
  const TL = tl(), st = cleanSubStyle(style), out = [];
  for (const c of cleanCues(cues)) {
    const text = drawable(c.t, st);
    if (!text) continue;
    const png = await TL.textLayerPng({ W, H, blocks: [cueBlock(text, st, W, H)] });
    if (!png) continue;
    const { data, info } = await sharp(png).ensureAlpha().extractChannel(3).raw().toBuffer({ resolveWithObject: true });
    let x0 = info.width, y0 = info.height, x1 = -1, y1 = -1;
    for (let y = 0; y < info.height; y++) { const row = y * info.width; for (let x = 0; x < info.width; x++) if (data[row + x] > 2) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
    if (x1 < 0) continue;
    /* 짝수 자리 · 짝수 크기로 — 영상(yuv420)에 얹을 때 반 화소 어긋남이 없다. */
    x0 = Math.max(0, x0 - (x0 % 2)); y0 = Math.max(0, y0 - (y0 % 2));
    let w = x1 - x0 + 1, h = y1 - y0 + 1; w += w % 2; h += h % 2;
    w = Math.min(w, W - x0); h = Math.min(h, H - y0);
    out.push({ png: await sharp(png).extract({ left: x0, top: y0, width: w, height: h }).png().toBuffer(), x: x0, y: y0, s: c.s, e: c.e });
  }
  return out;
}

/* ── 받아쓴 낱말을 줄로 묶기 ─────────────────────────────────────────── */

/** 한 줄에 담을 글자 수 — 한글은 14자, 그 밖은 28자 안팎(화면의 88% 폭에 한 줄로 읽히는 길이). */
function lineCap(s) { return HANGUL.test(s) ? 14 : 28; }
const tidyText = (s) => String(s || '').replace(/\s+/g, ' ').trim().replace(/[.,。、]+$/g, '');

/**
 * 낱말(시간이 달린) → 자막 줄. 말이 쉬면(0.45초) 끊고, 줄이 길어지면 끊고, 문장이 끝나면 끊는다.
 * @param {Array<{word:string,start:number,end:number}>} words
 */
function groupWords(words) {
  const out = [];
  let cur = null;
  const flush = () => { if (cur) { const t = tidyText(cur.t); if (t) out.push({ s: cur.s, e: cur.e, t }); cur = null; } };
  for (const w of (Array.isArray(words) ? words : [])) {
    const word = String((w && w.word) || '').trim(), s = Number(w && w.start), e = Number(w && w.end);
    if (!word || !Number.isFinite(s) || !Number.isFinite(e)) continue;
    if (cur) {
      const next = cur.t + ' ' + word;
      if (s - cur.e > 0.45 || next.length > lineCap(next) || e - cur.s > 4 || /[.?!…。？！]$/.test(cur.t)) flush();
    }
    if (!cur) cur = { s, e, t: word }; else { cur.t += ' ' + word; cur.e = e; }
  }
  flush();
  return out;
}

/** 시간이 한 덩어리로만 있는 글(문장 하나 · 말 덩어리 하나)을 글자 수에 비례해 여러 줄로 나눈다. */
function splitByTime(text, s, e) {
  const t = tidyText(text);
  if (!t) return [];
  const cap = lineCap(t), words = t.split(' '), lines = [];
  let cur = '';
  for (const w of words) { if (cur && (cur + ' ' + w).length > cap) { lines.push(cur); cur = w; } else cur = cur ? cur + ' ' + w : w; }
  if (cur) lines.push(cur);
  const total = lines.reduce((n, l) => n + l.length, 0) || 1, out = [];
  let at = s;
  lines.forEach((l) => { const d = (e - s) * l.length / total; out.push({ s: at, e: at + d, t: l }); at += d; });
  return out;
}

/** ffmpeg silencedetect 의 글 → 말이 있는 구간 [{ s, e }]. */
function speechSpans(stderr, total) {
  const sil = [], re = /silence_(start|end): ([0-9.]+)/g;
  let m, open = null;
  while ((m = re.exec(String(stderr || '')))) { if (m[1] === 'start') open = Number(m[2]); else if (open !== null) { sil.push([open, Number(m[2])]); open = null; } }
  if (open !== null) sil.push([open, total]);
  const out = [];
  let at = 0;
  for (const [a, b] of sil) { if (a - at > 0.3) out.push({ s: Math.max(0, at - 0.05), e: Math.min(total, a + 0.1) }); at = b; }
  if (total - at > 0.3) out.push({ s: Math.max(0, at - 0.05), e: total });
  /* 너무 긴 덩어리는 6초씩 자른다(쉬는 자리가 없는 말 · 배경 음악이 깔린 영상). */
  const cut = [];
  for (const sp of out) { let a = sp.s; while (sp.e - a > 7) { cut.push({ s: a, e: a + 6 }); a += 6; } cut.push({ s: a, e: sp.e }); }
  return cut.slice(0, 60);
}

/* ── 받아쓰기 ─────────────────────────────────────────────────────── */

function run(bin, args, timeoutMs) {
  const { execFile } = require('child_process');
  return new Promise((resolve) => execFile(bin, args, { timeout: timeoutMs || 120000, maxBuffer: 16 * 1024 * 1024 }, (err, so, se) => resolve({ err, stderr: String(se || '') })));
}
async function stt(file, name, fields) {
  const fs = require('fs'), fd = new FormData();
  fd.append('file', new Blob([fs.readFileSync(file)], { type: 'audio/mpeg' }), name);
  for (const [k, v] of fields) fd.append(k, v);
  const res = await fetch(STT_URL, { method: 'POST', headers: { Authorization: 'Bearer ' + process.env.OPENAI_API_KEY }, body: fd, signal: AbortSignal.timeout(120000) });
  if (!res.ok) { const body = await res.text().catch(() => ''); const e = new Error('STT ' + res.status + ': ' + body.slice(0, 200)); e.status = res.status; throw e; }
  return res.json();
}

/**
 * 영상에서 말을 받아쓴다.
 * @param {Buffer} video
 * @param {{language?:string}} [opt] language: 'ko' 같은 두 글자(안 주면 알아서 알아듣는다)
 * @returns {Promise<{cues:Array<{s:number,e:number,t:string}>, engine:string, code?:string}>}
 *          code: 'stt_unavailable'(키 없음) · 'no_ffmpeg' · 'no_audio'(소리 없는 영상) · 'stt_failed'
 */
async function transcribe(video, opt) {
  if (!process.env.OPENAI_API_KEY) return { cues: [], engine: '', code: 'stt_unavailable' };
  const bin = require('./videoOverlay').ffmpegPath();
  if (!bin) return { cues: [], engine: '', code: 'no_ffmpeg' };
  const fs = require('fs'), os = require('os'), path = require('path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pap-stt-'));
  const lang = /^[a-z]{2}$/.test(String((opt && opt.language) || '')) ? opt.language : '';
  try {
    const inPath = path.join(dir, 'in.mp4'), audio = path.join(dir, 'a.mp3');
    fs.writeFileSync(inPath, video);
    /* 소리만 작게(모노 16kHz 48kbps) — 90초가 0.5MB 쯤이라 음성 인식의 파일 한도(25MB)와 멀다. 쉬는 자리도 같이 잰다. */
    const ex = await run(bin, ['-y', '-hide_banner', '-i', inPath, '-vn', '-ac', '1', '-ar', '16000', '-b:a', '48k', '-af', 'silencedetect=noise=-32dB:d=0.35', audio]);
    if (!fs.existsSync(audio) || fs.statSync(audio).size < 800) return { cues: [], engine: '', code: 'no_audio' };
    const dm = /Duration: (\d+):(\d+):([0-9.]+)/.exec(ex.stderr), total = dm ? (+dm[1]) * 3600 + (+dm[2]) * 60 + (+dm[3]) : 0;

    /* 첫 길 — 낱말마다의 시간. */
    const model = process.env.STUDIO_STT_MODEL || 'whisper-1';
    try {
      const f = [['model', model], ['response_format', 'verbose_json'], ['timestamp_granularities[]', 'word'], ['timestamp_granularities[]', 'segment']];
      if (lang) f.push(['language', lang]);
      const j = await stt(audio, 'audio.mp3', f);
      let cues = groupWords(j && j.words);
      if (!cues.length && j && Array.isArray(j.segments)) j.segments.forEach((sg) => splitByTime(sg.text, Number(sg.start), Number(sg.end)).forEach((c) => cues.push(c)));
      if (cues.length || (j && typeof j.text === 'string' && !j.text.trim())) return { cues: cleanCues(cues, total), engine: model };
      console.warn('[studio-subs] ' + model + ' 이 시간을 주지 않았다 — 쉬는 자리로 나눠 받아쓴다');
    } catch (e) {
      console.warn('[studio-subs] ' + model + ' 실패 — 쉬는 자리로 나눠 받아쓴다:', e && e.message);
    }

    /* 둘째 길 — 쉬는 자리로 말 덩어리를 나누고, 덩어리마다 글만 받아쓴다(시간은 우리가 안다). */
    const fb = process.env.STUDIO_STT_FALLBACK || 'gpt-transcribe', spans = speechSpans(ex.stderr, total || 600), cues = [];
    if (!spans.length) return { cues: [], engine: fb };
    let failed = 0;
    const one = async (sp, i) => {
      const part = path.join(dir, 'p' + i + '.mp3');
      await run(bin, ['-y', '-hide_banner', '-loglevel', 'error', '-ss', sp.s.toFixed(2), '-t', (sp.e - sp.s).toFixed(2), '-i', audio, '-ac', '1', '-ar', '16000', '-b:a', '48k', part], 30000);
      if (!fs.existsSync(part) || fs.statSync(part).size < 400) return;
      try {
        const f = [['model', fb], ['response_format', 'json']];
        if (lang) f.push(['language', lang]);
        const j = await stt(part, 'part.mp3', f);
        splitByTime(j && j.text, sp.s, sp.e).forEach((c) => cues.push(c));
      } catch (e) { failed++; console.warn('[studio-subs] 덩어리 ' + i + ' 실패:', e && e.message); }
    };
    for (let i = 0; i < spans.length; i += 4) await Promise.all(spans.slice(i, i + 4).map((sp, k) => one(sp, i + k)));
    if (!cues.length && failed) return { cues: [], engine: fb, code: 'stt_failed' };
    return { cues: cleanCues(cues, total), engine: fb };
  } catch (e) {
    console.error('[studio-subs] 받아쓰기 실패:', e && e.message);
    return { cues: [], engine: '', code: 'stt_failed' };
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) { /* 임시 폴더 정리 실패는 무시 */ }
  }
}

module.exports = { cleanCues, cleanSubStyle, cueBlock, cueStrips, drawable, groupWords, splitByTime, speechSpans, transcribe, SUB_DEF, MAX_CUES, MAX_TEXT };
