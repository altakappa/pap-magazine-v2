/**
 * PAP Magazine — 텔레그램 자동 전송 라이브러리
 *
 * 새 에디토리얼이 발행(draft→published)되는 순간, 그 에디토리얼의 이미지를 텔레그램 채팅으로 자동 전송한다.
 * 2026-09-14 부터 내용물은 관리자 "전체 ZIP 다운로드" 와 같다: 매거진 커버(cover_image 그대로) +
 * 갤러리 인스타 합성본(insta_logo_settings 로 4:5 프레이밍 + PAP 로고, api/_lib/instaComposite.js).
 * 전부 문서(document)로 보내 텔레그램 재압축 없이 바이트가 보존된다.
 * (종전: brandImage.js 로 원본 크기에 trim 로고 14% 를 얹어 사진으로 전송 — ZIP 과 달랐다.)
 *
 * 의존 env (Vercel):
 *   TELEGRAM_BOT_TOKEN — @BotFather 봇 토큰
 *   TELEGRAM_CHAT_ID   — 이미지를 받을 채팅 ID
 *   TELEGRAM_BRAND_LOGO(선택) — 'off' 로 두면 로고 합성 없이 원본 URL 전송
 *   TELEGRAM_LOGO_URL(선택)   — 로고 이미지 URL 오버라이드
 *
 * 두 필수 env 중 하나라도 없으면 조용히 skip → 발행이 막히지 않음.
 *
 * 소비자: api/editorials/telegram-send.js (전용 워커, 300초) ← api/editorials/[id].js (PUT) 가 발행 순간 깨운다.
 *   2026-09-20: 종전엔 PUT 안에서 직접 돌렸다. 16장 합성이 120초 상한을 넘겨 504 + 캡션 유실. 워커로 분리.
 */

const { brandImageBuffer, getTrimmedLogo } = require('./brandImage');

const BOT_TOKEN = () => process.env.TELEGRAM_BOT_TOKEN || '';
const CHAT_ID   = () => process.env.TELEGRAM_CHAT_ID || '';
const BRAND_ON  = () => String(process.env.TELEGRAM_BRAND_LOGO || 'on').toLowerCase() !== 'off';
/* 텔레그램 갤러리 컷의 추가 배율 (2026-11-02).
   기준 캔버스가 2160×2700 이 됐으므로 기본은 1 이다(= 2160×2700).
   더 키우고 싶으면 env 로. 상한은 instaComposite.MAX_SCALE(4) 이 가둔다. */
const TG_IMAGE_SCALE = (() => {
  const n = parseFloat(process.env.TELEGRAM_IMAGE_SCALE || '1');
  return (Number.isFinite(n) && n >= 1) ? n : 1;
})();
const SITE      = 'https://www.pap-magazine.com';

function isConfigured() { return !!(BOT_TOKEN() && CHAT_ID()); }

/* 2026-09-23 — tests/ 에서 실제 전송 금지.
   submission-no-tiff 테스트의 supabaseAdmin 스텁에 getPublicUrl 이 빠져 있어
   핸들러가 catch 로 떨어졌고, 그 catch 의 운영 알림이 진짜 그룹방으로 나갔다
   (9/23 12:54 "업로드URL 발급 실패" 2건). 테스트가 운영 알림을 쏘면 알림을
   믿을 수 없게 된다. 스텁을 고치는 것과 별개로, 여기서도 한 번 더 막는다.
   판별은 실행 진입점이 tests/*.test.js 인지 — env 에 의존하지 않는다. */
function inTestRun() {
  return /(^|[\\/])tests[\\/][^\\/]+\.test\.js$/.test(String(process.argv[1] || ''));
}

// cover_image + gallery[] 에서 유효한 http(s) 이미지 URL만 추린다.
// 순서: cover 먼저, 그다음 gallery. 중복 URL 제거.
function collectImageUrls(ed) {
  const out = [];
  const seen = new Set();
  const push = (u) => {
    if (!u || typeof u !== 'string') return;
    const s = u.trim();
    if (!/^https?:\/\//i.test(s)) return;
    if (seen.has(s)) return;
    seen.add(s);
    out.push(s);
  };
  push(ed && ed.cover_image);
  const g = ed && ed.gallery;
  if (Array.isArray(g)) g.forEach(push);
  return out;
}

function buildCaption(ed) {
  const title = (ed && ed.title) ? String(ed.title).trim() : 'New Editorial';
  const dateStr = (ed && (ed.published_date || ed.date))
    ? String(ed.published_date || ed.date).slice(0, 10) : '';
  const link = SITE + '/?ed=' + encodeURIComponent(title);
  return '📸 PAP · 새 에디토리얼\n' + title + (dateStr ? ('\n' + dateStr) : '') + '\n' + link;
}

/* ── 텔레그램 요청 공통 (2026-12-19) ──
   12/18~19 에디토리얼·공동작업자 사진이 텔레그램에 안 왔다. 런타임 기록:
   ① 'The beauty of simplicity' 공동작업자 묶음: sendMediaGroup "Request Entity Too Large"
      (2160×2700 PNG 10장이 한 요청에 들어가 텔레그램 봇 상한 50MB 를 넘음)
   ② 'The Little Prince' 에디토리얼: 묶음 1/3 이 "fetch failed" 로 146초 만에 실패, 이어서 300초 상한으로 함수가 죽음.
      같은 날 개인방 텍스트 알림도 "fetch failed" 8번. 원인(e.cause)이 기록에 안 남아 있었다.
   그래서 ⓐ 요청마다 시간 제한(텍스트 20초, 파일 90초)을 두고 ⓑ 네트워크 오류면 1번 더 시도하고
   ⓒ 실패 원인 코드(e.cause)를 기록에 남긴다. FormData 는 다시 보낼 수 있어 재시도에 안전하다. */
/* 2026-12-21 — 원인 코드가 잡혔다: 'HER THOUSAND FACES' 묶음 1/3 이 90초 기다리다 TimeoutError,
   다시 보내자 UND_ERR_SOCKET(상대가 연결을 끊음). 같은 날 짧은 글 보내기도 20초 TimeoutError 가 띄엄띄엄 났다.
   서울(icn1)에서 텔레그램으로 가는 연결이 가끔 멈춘다. 멈춘 연결을 90초 기다리면 묶음 하나에 시간을 다 쓴다.
   → 파일은 45초, 글은 15초만 기다리고, 3번까지(1.5초·4초 쉬고) 다시 시도한다. 묶음도 20MB 로 줄여 한 번에 짧게 보낸다. */
const TG_TRIES = 3;
const TG_BACKOFF_MS = [1500, 4000];
async function tgFetch(method, init, opts) {
  const isForm = init && typeof FormData !== 'undefined' && init.body instanceof FormData;
  const timeoutMs = (opts && opts.timeoutMs) || (isForm ? 45000 : 15000);
  let lastErr;
  for (let t = 1; t <= TG_TRIES; t++) {
    try {
      return await fetch('https://api.telegram.org/bot' + BOT_TOKEN() + '/' + method,
        Object.assign({}, init, { signal: AbortSignal.timeout(timeoutMs) }));
    } catch (e) {
      lastErr = e;
      const c = e && e.cause;
      const why = c ? (c.code || c.name || c.message || String(c)) : (e && e.name) || '';
      console.warn('[telegram] ' + method + ' 네트워크 실패 ' + t + '/' + TG_TRIES + ': ' + (e && e.message) + (why ? ' (' + why + ')' : ''));
      if (t < TG_TRIES) await new Promise((r) => setTimeout(r, TG_BACKOFF_MS[t - 1] || 4000));
    }
  }
  throw lastErr;
}

/* 한 요청(미디어 그룹)에 들어갈 파일 묶음 — 10개 상한과 함께 바이트 상한도 지킨다.
   텔레그램 봇 API 는 요청 하나가 50MB 를 넘으면 "Request Entity Too Large" 로 거절한다. 여유를 두고 40MB. */
const TG_GROUP_MAX_BYTES = 20 * 1024 * 1024;   // 2026-12-21 40 → 20MB: 한 번에 짧게 (위 tgFetch 머리말)
/* 에디토리얼 묶음 전송 시간 예산 (telegram-send 함수 상한 300초).
   2026-12-21 230000 → 130000: 'The Little Prince' 이어 보내기 때 217초에 묶음 3을 시작했다가
   재시도(최악 45초×3 + 5.5초 ≈ 140초) 중에 300초 상한에 걸려 함수째 죽었다. 기록도 못 남겼다.
   새 묶음은 '최악의 경우에도 300초 안에 끝날 때'만 시작한다. 남은 묶음은 telegram-retry 크론이 다음 시간에 보낸다. */
const TG_BUDGET_MS = 130000;
function chunkBySize(arr, n, maxBytes) {
  const out = []; let cur = []; let bytes = 0;
  for (const f of arr || []) {
    const sz = (f && f.buffer && f.buffer.length) || 0;
    if (cur.length && (cur.length >= n || bytes + sz > maxBytes)) { out.push(cur); cur = []; bytes = 0; }
    cur.push(f); bytes += sz;
  }
  if (cur.length) out.push(cur);
  return out;
}

function chunk(arr, n) {
  const out = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}

// URL → 이미지 바이트 다운로드
async function fetchImageBuffer(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error('image fetch failed: HTTP ' + r.status);
  return Buffer.from(await r.arrayBuffer());
}

// 이미지 URL 목록 → (로고 합성된) JPEG 버퍼 목록.
// 개별 이미지가 실패하면 그 이미지만 건너뛴다(전체는 계속).
async function prepareImageBuffers(urls, opts) {
  const brand = BRAND_ON();
  // 커버(첫 장)는 로고를 얹지 않는다 — 2026-07-28 도메니코 지시.
  // 커버 이미지는 이미 매거진 표지 디자인(PAP 로고·타이틀)이 들어간 완성본이라
  // 하단 로고를 또 합성하면 표지 디자인을 가린다. 갤러리 컷에만 로고를 얹는다.
  const skipFirst = !!(opts && opts.skipBrandOnFirst);
  let logo = null;
  if (brand) {
    try { logo = await getTrimmedLogo(); }
    catch (e) { console.warn('[telegram] 로고 로드 실패 → 원본 전송으로 전환:', e && e.message); }
  }
  const buffers = [];
  for (let i = 0; i < urls.length; i++) {
    const url = urls[i];
    const noBrand = skipFirst && i === 0;
    try {
      const raw = await fetchImageBuffer(url);
      if (brand && logo && !noBrand) {
        try { buffers.push(await brandImageBuffer(raw, logo)); }
        catch (e) { console.warn('[telegram] 합성 실패 → 원본 사용:', url, e && e.message); buffers.push(raw); }
      } else {
        buffers.push(raw);
      }
    } catch (e) {
      console.warn('[telegram] 이미지 스킵:', url, e && e.message);
    }
  }
  return buffers;
}

// multipart 로 한 묶음(최대 10장) 전송. 첫 묶음의 첫 장에만 캡션.
async function sendGroup(buffers, caption) {
  const token = BOT_TOKEN();
  if (buffers.length === 1) {
    const form = new FormData();
    form.append('chat_id', CHAT_ID());
    if (caption) form.append('caption', caption);
    form.append('photo', new Blob([buffers[0]], { type: 'image/jpeg' }), 'photo.jpg');
    const r = await tgFetch('sendPhoto', { method: 'POST', body: form });
    const j = await r.json().catch(() => ({}));
    if (!j || j.ok !== true) throw new Error('sendPhoto: ' + ((j && j.description) || ('HTTP ' + r.status)));
    return;
  }
  const form = new FormData();
  form.append('chat_id', CHAT_ID());
  const media = buffers.map((buf, i) => {
    const name = 'file' + i;
    form.append(name, new Blob([buf], { type: 'image/jpeg' }), name + '.jpg');
    const m = { type: 'photo', media: 'attach://' + name };
    if (i === 0 && caption) m.caption = caption;
    return m;
  });
  form.append('media', JSON.stringify(media));
  const r = await tgFetch('sendMediaGroup', { method: 'POST', body: form });
  const j = await r.json().catch(() => ({}));
  if (!j || j.ok !== true) throw new Error('sendMediaGroup: ' + ((j && j.description) || ('HTTP ' + r.status)));
}

/* ── 파일(문서) 묶음 전송 (2026-09-14) ──
   사진(photo)으로 보내면 텔레그램이 다시 압축해 긴 변 1280px 로 줄인다 — 1080×1350 인스타 합성본이
   1024×1280 이 되어 그대로 올릴 수 없다. 문서(document)로 보내면 바이트가 그대로 간다(ZIP 과 동일).
   미디어 그룹은 문서끼리만 묶을 수 있다(10개까지). 캡션은 첫 묶음의 첫 항목에만. */
async function sendDocumentsToTelegram(files, caption, chatId) {
  const token = BOT_TOKEN();
  const chat = String(chatId || CHAT_ID() || '');
  if (!token || !chat) throw new Error('텔레그램 토큰/채팅 미설정');
  const list = (files || []).filter((f) => f && f.buffer && f.buffer.length);
  if (!list.length) throw new Error('보낼 파일이 없습니다');
  const groups = chunkBySize(list, 10, TG_GROUP_MAX_BYTES);
  let doneFiles = 0;   // 2026-12-21 — 중간에 실패하면 앞에서 몇 장 갔는지 예외에 실어 보낸다(재시도가 그 뒤부터 보내게)
  for (let gi = 0; gi < groups.length; gi++) {
    const g = groups[gi];
    const cap = gi === 0 ? caption : '';
    const form = new FormData();
    form.append('chat_id', chat);
    try {
    if (g.length === 1) {
      if (cap) form.append('caption', cap);
      form.append('document', new Blob([g[0].buffer], { type: g[0].mime || 'image/png' }), g[0].name || 'file.png');
      const r = await tgFetch('sendDocument', { method: 'POST', body: form });
      const j = await r.json().catch(() => ({}));
      if (!j || j.ok !== true) throw new Error('sendDocument: ' + ((j && j.description) || ('HTTP ' + r.status)));
      doneFiles += 1;
      continue;
    }
    const media = g.map((f, i) => {
      const key = 'file' + i;
      form.append(key, new Blob([f.buffer], { type: f.mime || 'image/png' }), f.name || (key + '.png'));
      const m = { type: 'document', media: 'attach://' + key };
      if (i === 0 && cap) m.caption = cap;
      return m;
    });
    form.append('media', JSON.stringify(media));
    const r = await tgFetch('sendMediaGroup', { method: 'POST', body: form });
    const j = await r.json().catch(() => ({}));
    if (!j || j.ok !== true) throw new Error('sendMediaGroup(document): ' + ((j && j.description) || ('HTTP ' + r.status)));
    doneFiles += g.length;
    } catch (e) {
      if (e && typeof e === 'object') e.sentFiles = doneFiles;
      throw e;
    }
  }
  return { sent: list.length, groups: groups.length };
}

function extFromUrl(u) {
  const m = String(u || '').split('?')[0].match(/\.(png|jpe?g|webp|gif)$/i);
  return m ? m[1].toLowerCase().replace('jpeg', 'jpg') : 'jpg';
}
function mimeFromExt(ext) {
  return ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : ext === 'gif' ? 'image/gif' : 'image/jpeg';
}
function fileBase(title) {
  return String(title || 'cover').toLowerCase().replace(/[^a-z0-9가-힯 ]+/g, '').replace(/\s+/g, '-') || 'cover';
}

/**
 * 발행 에디토리얼 → 텔레그램. 관리자 "전체 ZIP 다운로드" 와 같은 내용물(2026-09-14 도메니코):
 *   ① 매거진 커버(cover_image 바이트 그대로 — 저장 시 합성된 표지 디자인, 로고 안 얹음) '<제목>-cover.<ext>'
 *   ② 갤러리 전부를 insta_logo_settings 로 인스타 합성(4:5 캔버스 + PAP 로고) 한 PNG '01.png' …
 *   ③ 인스타그램 캡션(instagram_caption) 원문을 별도 텍스트 메시지로 (있을 때만)
 * 이미지는 전부 문서(document)로 보내 바이트가 보존된다. ZIP 처럼 갤러리는 커버 원본 컷도 빼지 않는다.
 * TELEGRAM_BRAND_LOGO=off 면 로고만 안 얹고 프레이밍은 그대로.
 * @returns {Promise<{sent:number, groups?:number, skipped?:string}>}
 */
async function sendEditorialToTelegram(ed) {
  if (!isConfigured()) return { sent: 0, skipped: 'not_configured' };
  const { resolveInstaOpts, instaCompositeFile, getRawLogo } = require('./instaComposite');
  /* 2026-12-21 — 이어 보내기. opts.skip = 이미 간 것(커버는 'cover', 갤러리는 URL).
     캡션이 이미 갔으면 부르는 쪽이 instagram_caption 을 비운 ed 를 넘긴다(editorialTelegramState).
     (함수 모양 '(ed)' 는 다른 테스트가 읽으므로 그대로 두고 두 번째 인자로 받는다) */
  const opts = arguments[1] || {};
  const skip = opts.skip instanceof Set ? opts.skip : new Set(opts.skip || []);
  const files = [];
  const isHttp = (u) => typeof u === 'string' && /^https?:\/\//i.test(u.trim());

  // ① 커버 — 바이트 그대로 (이미 표지 디자인이 들어간 완성본; 2026-07-28 "커버엔 로고 안 얹는다")
  const coverUrl = ed && isHttp(ed.cover_image) ? ed.cover_image.trim() : '';
  if (coverUrl && !skip.has('cover')) {
    try {
      const ext = extFromUrl(coverUrl);
      files.push({ key: 'cover', buffer: await fetchImageBuffer(coverUrl), name: fileBase(ed.title) + '-cover.' + ext, mime: mimeFromExt(ext) });
    } catch (e) { console.warn('[telegram] 커버 스킵:', coverUrl, e && e.message); }
  }

  // ③→① 인스타그램 캡션 (2026-09-14 도메니코 "텔레그램으로 보낼 때 인스타그램 캡션도 같이") — **별도 텍스트 메시지**로
  //    캡션 원문만 보낸다. 미디어 캡션은 1,024자 제한이라 긴 캡션이 잘리고, 머리말을 붙이면 복사할 때 같이 딸려온다.
  //    2026-09-20 사고: 종전엔 파일 묶음 **뒤에** 보냈다. 16장 합성·업로드가 함수 상한(120초)을 넘기면서 캡션 차례가
  //    오지 않았다(도메니코 "크레딧이 오지 않음"). 가장 싸고 가장 중요한 것을 맨 먼저 보낸다 — 1초짜리 텍스트가
  //    100초짜리 이미지 뒤에서 기다릴 이유가 없다. 캡션이 비어 있으면 안 보낸다. 실패해도 이미지 전송은 계속.
  /* 2026-12-11 — 이미 저장된 캡션의 옛 구독 안내 줄은 보낼 때 새 문구로 바꾼다 (DB 는 그대로) */
  const igCaption = (ed && typeof ed.instagram_caption === 'string')
    ? require('./igCaption').refreshSubscribeLine(ed.instagram_caption).trim() : '';
  let captionSent = false;
  if (igCaption) {
    const c = await sendTextToChatSafe(CHAT_ID(), igCaption);
    captionSent = !!(c && c.ok);
  }

  /* ② 갤러리 — ZIP 과 같은 인스타 합성.
   *
   * 2026-11-06 — **묶음마다 바로 보낸다.** 종전엔 전부 합성한 뒤 한 번에 보냈다.
   * 그래서 중간에 함수가 죽으면 한 장도 못 갔다 — 11/03 'Undercurrent Night'(14장)에서
   * 실제로 그랬다(도메니코 "크레딧만 오고 이미지는 안 옴"). 2160×2700 으로 올린 뒤
   * 장당 비용이 네 배가 되면서 상한에 걸린 것이다.
   * 10장씩 끊어 만들고 바로 올리면, 뒤가 죽어도 앞 묶음은 이미 도착해 있다.
   * 동시 처리도 3 → 2 로 낮춘다. 2160 에서는 장당 raw 버퍼가 23MB 라 메모리가 먼저 샌다.
   */
  const gallery = (ed && Array.isArray(ed.gallery)) ? ed.gallery.filter(isHttp).map((u) => u.trim()) : [];
  let logo = null;
  if (BRAND_ON() && gallery.length) {
    try { logo = await getRawLogo(); }
    catch (e) { console.warn('[telegram] 로고 로드 실패 → 로고 없이 프레이밍만:', e && e.message); }
  }
  const CONC = (() => {
    const n = parseInt(process.env.TELEGRAM_COMPOSITE_CONCURRENCY || '2', 10);
    return (Number.isFinite(n) && n >= 1 && n <= 6) ? n : 2;
  })();
  const BATCH = 10;                       // 텔레그램 미디어그룹 한 묶음 상한

  /* 커버는 이미 만들어진 파일이라 첫 묶음 맨 앞에 그대로 끼운다. */
  const jobs = files.map((f) => ({ ready: f }));
  gallery.forEach((u, i) => { if (!skip.has(u)) jobs.push({ url: u, idx: i, key: u }); });
  const totalKeys = (coverUrl ? 1 : 0) + gallery.length;
  const sentKeys = [];
  const batches = [];
  for (let i = 0; i < jobs.length; i += BATCH) batches.push(jobs.slice(i, i + BATCH));

  const t0 = Date.now();
  let sentTotal = 0, groupTotal = 0, madeTotal = 0;
  for (let bi = 0; bi < batches.length; bi++) {
    /* 2026-12-19 — 함수 상한(300초) 전에 멈춘다. 시간에 걸려 죽으면 끝 기록도 못 남긴다.
       남은 묶음은 어드민 '텔레그램 재전송'으로 다시 보내면 된다. */
    if (Date.now() - t0 > TG_BUDGET_MS) {
      console.warn('[telegram] 시간 부족으로 묶음 ' + (bi + 1) + '~' + batches.length + ' 건너뜀 (' + (Date.now() - t0) + 'ms)');
      break;
    }
    const made = await mapPool(batches[bi], CONC, async (job) => {
      if (job.ready) return job.ready;
      try {
        const raw = await fetchImageBuffer(job.url);
        /* 2026-11-02 — 2160×2700 으로 나간다(기준 캔버스 자체가 그 크기다).
           구도는 배율과 무관하게 같다 — logoPct·padPct·offset 이 전부 W·H 비율이라서. */
        const opts = resolveInstaOpts(ed.insta_logo_settings, job.url, TG_IMAGE_SCALE);
        if (!logo) opts.logoEnabled = false;
        let f;
        try { f = await instaCompositeFile(raw, logo, opts); }
        catch (e) {
          console.warn('[telegram] 합성 실패 → 원본 사용:', job.url, e && e.message);
          const ext0 = extFromUrl(job.url);
          f = { buffer: raw, ext: ext0, mime: mimeFromExt(ext0) };
        }
        return { key: job.key, buffer: f.buffer, name: String(job.idx + 1).padStart(2, '0') + '.' + f.ext, mime: f.mime };
      } catch (e) {
        console.warn('[telegram] 이미지 스킵:', job.url, e && e.message);
        return null;
      }
    });
    const batchFiles = made.filter(Boolean);
    madeTotal += batchFiles.length;
    if (!batchFiles.length) continue;
    const bytes = batchFiles.reduce((a, f) => a + f.buffer.length, 0);
    try {
      /* 묶음 전송이 실패해도 다음 묶음은 계속 시도한다 — 전부 아니면 전무는 피한다. */
      const rr = await sendDocumentsToTelegram(batchFiles, bi === 0 ? buildCaption(ed) : '');
      sentTotal += rr.sent; groupTotal += rr.groups;
      batchFiles.forEach((f) => { if (f.key) sentKeys.push(f.key); });
      if (typeof opts.onProgress === 'function') { try { await opts.onProgress(sentKeys.slice()); } catch (_e) { /* 기록 실패가 전송을 막지 않는다 */ } }
      console.log('[telegram] 묶음 ' + (bi + 1) + '/' + batches.length + ' 전송 ' + rr.sent + '장 ' +
        Math.round(bytes / 1048576) + 'MB ' + (Date.now() - t0) + 'ms');
    } catch (e) {
      console.warn('[telegram] 묶음 ' + (bi + 1) + '/' + batches.length + ' 전송 실패' + ((e && e.sentFiles) ? ' (앞 ' + e.sentFiles + '장은 감)' : '') + ':', e && e.message);
      const n = (e && e.sentFiles) || 0;   // 묶음 안에서 앞쪽 몇 장은 갔을 수 있다 → 재시도는 그 뒤부터
      batchFiles.slice(0, n).forEach((f) => { if (f.key) sentKeys.push(f.key); });
      sentTotal += n;
      if (n && typeof opts.onProgress === 'function') { try { await opts.onProgress(sentKeys.slice()); } catch (_e) { /* 무시 */ } }
    }
  }
  if (!madeTotal && !skip.size) return { sent: 0, captionSent, sentKeys, totalKeys, skipped: (coverUrl || gallery.length) ? 'no_usable_images' : 'no_images' };
  const r = { sent: sentTotal, groups: groupTotal, sentKeys, totalKeys };
  r.captionSent = captionSent;
  console.log('[telegram] 업로드 완료:', r.sent + '파일', r.groups + '묶음', (Date.now() - t0) + 'ms');
  return r;
}

/* 순서를 보존하는 병렬 map. 동시에 limit 개까지만 돈다. fn 이 던지면 그 자리는 undefined 가 아니라 예외가 난다 —
   호출부가 fn 안에서 잡는다(위 갤러리 루프처럼). */
async function mapPool(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const n = Math.max(1, Math.min(limit || 1, items.length || 1));
  async function worker() {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: n }, worker));
  return out;
}

// 발행 응답을 절대 막지 않는 안전 래퍼 — 에러를 콘솔에만 남기고 삼킨다.
async function sendEditorialToTelegramSafe(ed) {
  try {
    const r = await sendEditorialToTelegram(ed, arguments[1]);
    if (r && r.sent > 0) {
      console.log('[telegram] 에디토리얼 전송 완료:', (ed && ed.title) || (ed && ed.id), '이미지', r.sent + '장');
    } else if (r && r.skipped) {
      console.log('[telegram] skip:', r.skipped, '-', (ed && ed.title) || (ed && ed.id));
    }
    return r;
  } catch (e) {
    console.warn('[telegram] 전송 실패 (발행에는 영향 없음):', e && e.message);
    return { sent: 0, error: String((e && e.message) || e) };
  }
}


// ── 운영 텍스트 알림 (서브미션 반려 피드백 알림 등) ──
// 실패해도 호출부(리뷰 저장 등)를 절대 막지 않는다.
async function sendTextToTelegramSafe(text) {
  if (inTestRun()) return { ok: false, skipped: 'test_run' };
  try {
    if (!isConfigured() || !text) return { ok: false, skipped: 'not_configured_or_empty' };
    const r = await tgFetch('sendMessage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: CHAT_ID(), text: String(text).slice(0, 4000), disable_web_page_preview: true }),
    });
    const j = await r.json().catch(() => ({}));
    if (!j || j.ok !== true) throw new Error((j && j.description) || ('HTTP ' + r.status));
    return { ok: true };
  } catch (e) {
    console.warn('[telegram] 텍스트 전송 실패 (호출부에는 영향 없음):', e && e.message);
    return { ok: false, error: String((e && e.message) || e) };
  }
}

// ── 개인방 텍스트 알림 (2026-07-23, 도메니코 지시) ──
// 크론 실패 같은 운영자 개인 대상 알림용. TELEGRAM_PERSONAL_CHAT_ID 가
// 설정돼 있어야 하며(그룹 CHAT_ID 로 폴백하지 않는다 — "그룹방 말고
// 개인방" 지시), 미설정이면 skipped 를 반환해 호출부가 이메일 등으로
// 폴백할 수 있게 한다.
async function sendTextToTelegramPersonalSafe(text) {
  if (inTestRun()) return { ok: false, skipped: 'test_run' };
  try {
    const personal = process.env.TELEGRAM_PERSONAL_CHAT_ID || '';
    if (!BOT_TOKEN() || !personal || !text) return { ok: false, skipped: 'no_personal_chat_id' };
    const r = await tgFetch('sendMessage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: personal, text: String(text).slice(0, 4000), disable_web_page_preview: true }),
    });
    const j = await r.json().catch(() => ({}));
    if (!j || j.ok !== true) throw new Error((j && j.description) || ('HTTP ' + r.status));
    return { ok: true };
  } catch (e) {
    console.warn('[telegram] 개인방 전송 실패:', e && e.message);
    return { ok: false, error: String((e && e.message) || e) };
  }
}


/* ── 임의 채팅으로 사진 여러 장 보내기 (2026-08-23, 셀럽 속보 브리프) ──
   sendGroup 은 TELEGRAM_CHAT_ID 로 고정돼 있다. 브리프는 **링크를 보낸 채팅**
   으로 돌려줘야 해서 chat 을 인자로 받는다.
   텔레그램 미디어 그룹 상한은 10장 — 넘으면 나눠 보내고, 캡션은 첫 묶음에만 단다. */
async function sendPhotosToTelegram(buffers, caption, chatId) {
  const token = BOT_TOKEN();
  const chat = String(chatId || CHAT_ID() || '');
  if (!token || !chat) throw new Error('텔레그램 토큰/채팅 미설정');
  const list = (buffers || []).filter(Boolean);
  if (!list.length) throw new Error('보낼 이미지가 없습니다');

  const groups = chunkBySize(list, 10, TG_GROUP_MAX_BYTES);
  for (let gi = 0; gi < groups.length; gi++) {
    const g = groups[gi];
    const cap = gi === 0 ? caption : '';
    const form = new FormData();
    form.append('chat_id', chat);
    if (g.length === 1) {
      if (cap) form.append('caption', cap);
      form.append('photo', new Blob([g[0]], { type: 'image/jpeg' }), 'photo.jpg');
      const r = await tgFetch('sendPhoto', { method: 'POST', body: form });
      const j = await r.json().catch(() => ({}));
      if (!j || j.ok !== true) throw new Error('sendPhoto: ' + ((j && j.description) || ('HTTP ' + r.status)));
      continue;
    }
    const media = g.map((buf, i) => {
      const name = 'file' + i;
      form.append(name, new Blob([buf], { type: 'image/jpeg' }), name + '.jpg');
      const m = { type: 'photo', media: 'attach://' + name };
      if (i === 0 && cap) m.caption = cap;
      return m;
    });
    form.append('media', JSON.stringify(media));
    const r = await tgFetch('sendMediaGroup', { method: 'POST', body: form });
    const j = await r.json().catch(() => ({}));
    if (!j || j.ok !== true) throw new Error('sendMediaGroup: ' + ((j && j.description) || ('HTTP ' + r.status)));
  }
  return { sent: list.length, groups: groups.length };
}

/* 임의 채팅으로 텍스트. 실패해도 호출부를 막지 않는다. */
async function sendTextToChatSafe(chatId, text) {
  try {
    const chat = String(chatId || CHAT_ID() || '');
    if (!BOT_TOKEN() || !chat || !text) return { ok: false, skipped: 'not_configured_or_empty' };
    const r = await tgFetch('sendMessage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, text: String(text).slice(0, 4000), disable_web_page_preview: true }),
    });
    const j = await r.json().catch(() => ({}));
    if (!j || j.ok !== true) throw new Error((j && j.description) || ('HTTP ' + r.status));
    return { ok: true };
  } catch (e) {
    console.warn('[telegram] 채팅 전송 실패:', e && e.message);
    return { ok: false, error: String((e && e.message) || e) };
  }
}


/* ── 사진·영상 섞어 보내기 (2026-08-23, 셀럽 속보 릴스 대응) ──
   items: [{ kind:'photo'|'video', buffer, thumb? }]  — thumb 는 영상 미리보기 커버(JPEG)
   텔레그램 미디어 그룹은 사진과 영상을 **한 묶음에 섞을 수 있다**(10개까지).
   캡션은 첫 묶음의 첫 항목에만 단다. */
async function sendMediaToTelegram(items, caption, chatId) {
  const token = BOT_TOKEN();
  const chat = String(chatId || CHAT_ID() || '');
  if (!token || !chat) throw new Error('텔레그램 토큰/채팅 미설정');
  const list = (items || []).filter((x) => x && x.buffer && x.buffer.length);
  if (!list.length) throw new Error('보낼 미디어가 없습니다');

  const groups = chunkBySize(list, 10, TG_GROUP_MAX_BYTES);
  for (let gi = 0; gi < groups.length; gi++) {
    const g = groups[gi];
    const cap = gi === 0 ? caption : '';
    const form = new FormData();
    form.append('chat_id', chat);

    if (g.length === 1) {
      const one = g[0];
      const isVid = one.kind === 'video';
      if (cap) form.append('caption', cap);
      form.append(isVid ? 'video' : 'photo',
        new Blob([one.buffer], { type: isVid ? 'video/mp4' : 'image/jpeg' }),
        isVid ? 'clip.mp4' : 'photo.jpg');
      /* 영상 미리보기에 PAP 디자인 커버를 얹는다 (2026-08-23 도메니코:
         "영상 위에 섬네일을 올려주면 돼"). 텔레그램은 thumbnail 을 JPEG 로만
         받고 320px 이하를 권장한다 — 호출부가 줄여서 넘긴다. */
      if (isVid && one.thumb && one.thumb.length) {
        form.append('thumbnail', new Blob([one.thumb], { type: 'image/jpeg' }), 'cover.jpg');
      }
      const r = await tgFetch(isVid ? 'sendVideo' : 'sendPhoto',
        { method: 'POST', body: form });
      const j = await r.json().catch(() => ({}));
      if (!j || j.ok !== true) throw new Error((isVid ? 'sendVideo: ' : 'sendPhoto: ') + ((j && j.description) || ('HTTP ' + r.status)));
      continue;
    }

    const media = g.map((it, i) => {
      const isVid = it.kind === 'video';
      const name = 'file' + i;
      form.append(name, new Blob([it.buffer], { type: isVid ? 'video/mp4' : 'image/jpeg' }),
        name + (isVid ? '.mp4' : '.jpg'));
      const m = { type: isVid ? 'video' : 'photo', media: 'attach://' + name };
      if (isVid && it.thumb && it.thumb.length) {
        const tn = 'thumb' + i;
        form.append(tn, new Blob([it.thumb], { type: 'image/jpeg' }), tn + '.jpg');
        m.thumbnail = 'attach://' + tn;
      }
      if (i === 0 && cap) m.caption = cap;
      return m;
    });
    form.append('media', JSON.stringify(media));
    const r = await tgFetch('sendMediaGroup', { method: 'POST', body: form });
    const j = await r.json().catch(() => ({}));
    if (!j || j.ok !== true) throw new Error('sendMediaGroup: ' + ((j && j.description) || ('HTTP ' + r.status)));
  }
  return { sent: list.length, groups: groups.length };
}

module.exports = {
  inTestRun,
  sendEditorialToTelegram,
  sendDocumentsToTelegram,
  sendPhotosToTelegram,
  sendMediaToTelegram,
  sendTextToChatSafe,
  sendEditorialToTelegramSafe,
  collectImageUrls,
  isConfigured,
  sendTextToTelegramSafe,
  tgFetch,
  chunkBySize,
  TG_GROUP_MAX_BYTES,
  sendTextToTelegramPersonalSafe,
  mapPool,
};
