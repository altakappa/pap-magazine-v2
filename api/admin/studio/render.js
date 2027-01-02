/**
 * POST /api/admin/studio/render  — 레이아웃 굽기 (2026-12-07 신설)
 *
 * 업로드된 원본(pap-temp)에 브랜드 레이아웃을 얹어 'media' 버킷에 결과물을
 * 올리고 공개 URL 을 돌려준다. 게시도, 발송도 하지 않는다 — 결과만 만든다.
 *
 * 이미지: instaComposite.instaCompositeFile  (사진이 캔버스를 덮으면 JPEG q95 4:4:4,
 *         편집자가 축소해 투명 가장자리가 남으면 PNG — 그 판단은 엔진이 한다)
 * 영상:   instaComposite.logoOverlayPng → videoOverlay.burnIntro
 *         (판형 비율로 확대·중앙크롭 + 전 구간 오버레이, 한 번의 인코딩)
 *
 * 로고 좌표는 이미지와 영상이 같은 함수(_logoLayer)를 쓴다. 같은 규칙을 두
 * 군데 적으면 결과가 갈라진다는 걸 이 레포는 이미 겪었다
 * (instaComposite 머리말: 텔레그램 이미지 ≠ ZIP 이미지).
 *
 * ⚠️ 영상은 재인코딩이라 느리다. vercel.json 에서 이 함수만 maxDuration 300 ·
 *    memory 3008 로 올려 둔다. 그래도 긴 영상은 못 넘긴다 — 클라이언트가
 *    길이를 먼저 재서 경고한다(frontend/studio.html).
 */
'use strict';

const { supabaseAdmin } = require('../../_lib/supabase');
const { requireAdmin } = require('../../_lib/auth');
const { handleCors } = require('../../_lib/cors');
const { resolveStudioOpts, clampAdj } = require('../../_lib/brandLayout');
const { getTemplate, renderPageFile, renderBareFile, videoOk, winOf } = require('../../_lib/pageTemplates');
const { getRawLogo, instaCompositeFile, logoOverlayPng } = require('../../_lib/instaComposite');

const SRC_BUCKET = 'pap-temp';
const OUT_BUCKET = 'media';
const MAX_ITEMS = 10;

/* 업로드 때 우리가 만든 경로만 받는다. 임의 경로를 받으면 버킷 아무 파일이나
   읽어 재가공해 공개 URL 로 내보내는 길이 열린다. */
const SAFE_PATH = /^studio\/[A-Za-z0-9_-]+\/[0-9]+_[a-z0-9]+\.[a-z0-9]{1,8}$/;

/* 로고를 끄면 아래 그라디언트도 같이 끈다 (2026-12-09).
   도메니코: "로고꺼짐을 누를경우 로고그림자도 같이 꺼져서 로고가 전혀 보이지 않아야해".
   그 띠는 로고와 제목을 받치려고 깐 것이다. 로고도 제목도 없는 장에 띠만 남으면 사진 아래가
   이유 없이 어둡다. 제목이 그려지는 장만 예외로 둔다 — 빼면 밝은 사진에서 흰 제목이 안 보인다.
   화면(insta-studio.html scrimOn)과 같은 규칙이다. */
function scrimFor(o, hasTitle) {
  return (o.logoEnabled === false && !hasTitle) ? { ...o, scrimAlpha: 0 } : o;
}

async function downloadSource(path) {
  const { data, error } = await supabaseAdmin.storage.from(SRC_BUCKET).download(path);
  if (error || !data) throw new Error('원본 읽기 실패: ' + ((error && error.message) || 'no data'));
  return Buffer.from(await data.arrayBuffer());
}

async function putOutput(buffer, ext, mime, tag) {
  /* 'media/studio/…' 는 공개 PAP STUDIO 페이지의 캠페인 이미지가 이미 쓰는 자리다
     (studio/mammut-24fw-campaign/… 등). 거기에 임시 결과물을 섞지 않으려고
     따로 둔다 — 2026-12-08 점검에서 겹침을 발견했다(아직 실제 파일은 없었다). */
  /* tag: 사진 없이 구운 투명 PNG 는 이름 앞머리에 'bare' 를 단다 — publish.js 가 그 이름을 보고 게시를 막는다.
     (축소해서 가장자리가 남은 보통 결과물도 PNG 일 수 있어 확장자로는 가를 수 없다.) 이름 꼴은 그대로라 청소(studioPurge NAME_RE)도 된다. */
  const outPath = 'insta-studio/out/' + Date.now() + '_' + (tag || '') + Math.random().toString(36).slice(2, 10) + '.' + ext;
  const { error } = await supabaseAdmin.storage.from(OUT_BUCKET)
    .upload(outPath, buffer, { contentType: mime, upsert: true });
  if (error) throw new Error('결과물 업로드 실패: ' + error.message);
  const { data } = supabaseAdmin.storage.from(OUT_BUCKET).getPublicUrl(outPath);
  if (!data || !data.publicUrl) throw new Error('publicUrl 없음');
  return { url: data.publicUrl, path: outPath, mime, bytes: buffer.length };
}

module.exports = async function handler(req, res) {
  if (handleCors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ message: 'Method not allowed' });

  const admin = await requireAdmin(req, res);
  if (!admin) return;

  let body = req.body;
  if (!body || typeof body === 'string') {
    try { body = body ? JSON.parse(body) : {}; } catch (_) { body = {}; }
  }

  const items = Array.isArray(body.items) ? body.items : [];
  if (!items.length) return res.status(400).json({ message: '렌더할 파일이 없습니다', code: 'no_items' });
  if (items.length > MAX_ITEMS) {
    return res.status(400).json({ message: '한 번에 ' + MAX_ITEMS + '개까지입니다', code: 'too_many_items' });
  }

  const media = body.media === 'video' ? 'video' : 'image';
  if (media === 'video' && items.length > 1) {
    /* 릴스는 한 편이다. 캐러셀에 영상을 섞는 건 지금 다루지 않는다. */
    return res.status(400).json({ message: '영상은 한 번에 한 편만 올립니다', code: 'video_single_only' });
  }

  const opts = resolveStudioOpts({ ...body, media });

  /* 장마다 틀이 다르다(2026-12-09 — 표지 · 사진만 · 속지 · 마지막 장).
       cover  표지: 로고 · 그라디언트 · 제목      (종전 그대로. template 을 안 보내면 이것)
       photo  사진만: 표지에서 제목만 뺀 것
       그 밖  pageTemplates 의 틀 (브랜드마다 다르다)
     굽기 전에 **전부** 확인한다 — 일곱 번째 장에서 틀 이름이 틀렸다고 앞의 여섯 장을 버리지 않게. */
  const plan = [];
  for (let i = 0; i < items.length; i++) {
    const it = (items[i] && typeof items[i] === 'object') ? items[i] : {};
    const key = String(it.template || 'cover');
    const tpl = (key === 'cover' || key === 'photo') ? null : getTemplate(opts.brand, key);
    if (key !== 'cover' && key !== 'photo' && !tpl) {
      return res.status(400).json({ message: (i + 1) + '번째 장의 틀을 알 수 없습니다', code: 'bad_template', index: i + 1 });
    }
    /* 영상에는 표지(제목 있음) · '영상만'(제목 없음)과, 사진 없이도 그려지는 틀 전부를 얹을 수 있다(2026-12-22. 도메니코:
       "영상에 텍스트도 올릴수있게해줘"). 사진을 흐려 만드는 상자 · 분할처럼 사진이 있어야 그려지는 틀만 안 된다. */
    if (media === 'video' && tpl && !videoOk(tpl)) {
      return res.status(400).json({ message: '영상에는 속지 틀을 쓸 수 없습니다', code: 'bad_template', index: i + 1 });
    }
    /* 사진 없이(bare) — 사진만 뺀 전부를 투명 PNG 로 굽는다(2026-12-10. 도메니코: "섬네일 사진없이 글자만 써서 png로").
       표지와, 사진 없이도 그려지는 틀만 된다. '사진만' 과 사진이 있어야 그려지는 틀(유리 상자 · 분할 …), 영상은 안 된다. */
    const bare = it.bare === true;
    if (bare && (media !== 'image' || key === 'photo' || (tpl && (!tpl.photo || tpl.needsPhoto)))) {
      return res.status(400).json({ message: (i + 1) + '번째 장의 틀은 사진 없이 만들 수 없습니다', code: 'bare_not_supported', index: i + 1 });
    }
    const needsSource = !bare && (!tpl || tpl.photo);
    const srcPath = String(it.path || '');
    if (needsSource && !SAFE_PATH.test(srcPath)) {
      console.error('[studio/render] 거절된 경로:', srcPath);
      return res.status(400).json({ message: '알 수 없는 원본 경로', code: 'bad_path', index: i + 1 });
    }
    /* 둘째 사진(분할 배치의 아래 사진 등) — 틀의 칸 표에 type: 'photo' 로 적힌 칸만, 우리 업로드 경로만 받는다. */
    const extra = {};
    if (tpl && it.photos && typeof it.photos === 'object') {
      for (const f of tpl.fields.filter((x) => x.type === 'photo')) {
        const pth = String(it.photos[f.key] || '');
        if (!pth) continue;
        if (!SAFE_PATH.test(pth)) {
          console.error('[studio/render] 거절된 경로(둘째 사진):', pth);
          return res.status(400).json({ message: '알 수 없는 원본 경로', code: 'bad_path', index: i + 1 });
        }
        extra[f.key] = pth;
      }
    }
    plan.push({
      key, tpl, extra, bare, srcPath: needsSource ? srcPath : '',
      adj: clampAdj(it.adj, opts),
      text: (it.text && typeof it.text === 'object') ? it.text : {},
      /* 글 꾸미기 — 칸마다 얹는 덮어쓰기(크기 · 색 · 정렬 · 글꼴 · 강조 · 옮김 · 그림자). 값은 그리는 쪽이 거른다(textLayer.cleanStyle). */
      style: (it.style && typeof it.style === 'object') ? it.style : null,
      /* 자막(영상 장만) — 줄마다 시작 · 끝 · 글, 그리고 모양. 값은 그리는 쪽이 거른다(studioSubs.cleanCues · cleanSubStyle). */
      subs: (media === 'video' && Array.isArray(it.subs)) ? it.subs : null,
      subStyle: (it.subStyle && typeof it.subStyle === 'object') ? it.subStyle : null,
    });
  }

  /* 글자를 켰으면 벡터 path 로 조판해 투명 레이어를 만든다(textLayer).
     서버리스에는 폰트가 없어 SVG <text> 는 글자 픽셀이 0개로 나온다 —
     celebThumb 이 2026-08-23 에 확인한 그대로다. */
  if (opts.text && opts.text.enabled) {
    try {
      const { textLayerPng } = require('../../_lib/textLayer');
      opts.textPng = await textLayerPng({ W: opts.W, H: opts.H, blocks: opts.text.blocks, shadow: opts.text.shadow });
    } catch (e) {
      console.error('[studio/render] 글자 조판 실패:', e.message);
      return res.status(422).json({ message: '글자를 앉히지 못했습니다', code: 'text_layout_failed' });
    }
  }

  let logoRaw = null;
  if (opts.logoEnabled) {
    try {
      logoRaw = await getRawLogo(opts.logoUrl);
    } catch (e) {
      console.error('[studio/render] 로고 받기 실패:', opts.logoUrl, e.message);
      return res.status(502).json({ message: '로고 파일을 받지 못했습니다', code: 'logo_fetch_failed' });
    }
  }

  const out = [];
  try {
    for (let i = 0; i < plan.length; i++) {
      const pg = plan[i], srcPath = pg.srcPath;
      if (pg.bare) {
        /* 사진 없이 — 투명 PNG. 표지는 영상에 얹는 덮개(로고 · 그라디언트 · 제목)와 같은 그림이다. */
        let bareFile;
        if (pg.tpl) bareFile = await renderBareFile({ brand: opts.brand, template: pg.key, logoRaw, W: opts.W, H: opts.H, text: pg.text, style: pg.style });
        else bareFile = { buffer: await logoOverlayPng(logoRaw, scrimFor(opts, !!opts.textPng)), ext: 'png', mime: 'image/png' };
        out.push({ ...(await putOutput(bareFile.buffer, bareFile.ext, bareFile.mime, 'bare')), bare: true });
        continue;
      }
      if (!srcPath) {
        /* 사진이 없는 틀(마지막 장 · 글 카드 · 포스트잇) — 원본을 받지 않는다. 글은 실어 보낸다:
           2026-12-10 까지 여기서 text 를 빼먹어, 글 카드가 글 없이 바탕만 구워졌다(미리보기는 멀쩡했다). */
        const endFile = await renderPageFile({ brand: opts.brand, template: pg.key, raw: null, logoRaw, W: opts.W, H: opts.H, text: pg.text, style: pg.style });
        out.push(await putOutput(endFile.buffer, endFile.ext, endFile.mime));
        continue;
      }
      /* 원본이 없으면 따로 알린다. 올린 원본은 7일 뒤 지워지는데
         (cron/insta-studio-purge), 화면을 오래 열어 둔 채 다시 만들면 여기서
         걸린다. 화면은 이 코드를 받으면 다시 올리고 한 번 더 시도한다. */
      let raw;
      try {
        raw = await downloadSource(srcPath);
      } catch (e) {
        console.error('[studio/render] 원본 없음:', srcPath, e.message);
        return res.status(410).json({
          message: '올린 원본을 찾지 못했습니다. 다시 올려 주세요.',
          code: 'source_missing', index: i + 1,
        });
      }

      if (media === 'image') {
        const photos = {};
        try {
          for (const k of Object.keys(pg.extra || {})) photos[k] = await downloadSource(pg.extra[k]);
        } catch (e) {
          console.error('[studio/render] 둘째 사진 없음:', e.message);
          return res.status(410).json({ message: '올린 원본을 찾지 못했습니다. 다시 올려 주세요.', code: 'source_missing', index: i + 1 });
        }
        let file;
        try {
          if (pg.tpl) {
            file = await renderPageFile({ brand: opts.brand, template: pg.key, raw, logoRaw, W: opts.W, H: opts.H, adj: pg.adj, text: pg.text, style: pg.style, photos });
          } else {
            /* 표지 · 사진만 — 같은 엔진. '사진만'은 제목 레이어를 빼고 굽는다. */
            const o = { ...opts, ...pg.adj };
            if (pg.key === 'photo') o.textPng = null;
            file = await instaCompositeFile(raw, logoRaw, scrimFor(o, pg.key === 'cover' && !!o.textPng));
          }
        } catch (e) {
          /* HEIC 를 못 읽는 sharp 빌드가 가장 흔한 원인이다 — 사람이 고칠 수
             있는 조건이므로 무엇을 하라고 알려 준다. */
          console.error('[studio/render] 이미지 합성 실패:', e.message);
          return res.status(422).json({
            message: (i + 1) + '번째 이미지를 읽지 못했습니다. HEIC 라면 JPG 로 바꿔 올려 주세요.',
            code: 'image_decode_failed', index: i + 1,
          });
        }
        out.push(await putOutput(file.buffer, file.ext, file.mime));
      } else {
        /* 영상에 얹는 틀(바이럴)은 사진 없이 굽는 덮개(띠 · 글자)를 그대로 얹고, 영상은 띠 사이의 창에 채워 넣는다. */
        let overlay, win = null;
        if (pg.tpl) {
          overlay = (await renderBareFile({ brand: opts.brand, template: pg.key, logoRaw, W: opts.W, H: opts.H, text: pg.text, style: pg.style })).buffer;
          /* 창은 고른 모양에 따라 다르다(바이럴: 위아래 띠 / 위에만 띠). */
          const tw = winOf(opts.brand, pg.key, pg.text);
          if (tw) {
            const u = opts.W / 1080, even = (n) => Math.round(n / 2) * 2;
            const y = even(tw.top * u), h = even(opts.H - tw.top * u - tw.bottom * u);
            if (h >= 16) win = { x: 0, y, w: opts.W, h };
          }
        } else {
          const ov = pg.key === 'photo' ? { ...opts, textPng: null } : opts;
          overlay = await logoOverlayPng(logoRaw, scrimFor(ov, !!ov.textPng));
        }
        const { burnIntro, ffmpegPath } = require('../../_lib/videoOverlay');
        if (!ffmpegPath()) {
          return res.status(500).json({ message: '영상 인코더를 찾지 못했습니다', code: 'no_ffmpeg' });
        }
        /* seconds: 0 = 전 구간. 도메니코 2026-08-23: "섬네일은 3초 후에
           사라지지 않고 계속 유지하자". */
        /* 자막 — 줄마다 글자 띠를 만들어 제 시간에만 얹는다. 띠를 못 만들면 자막 없이 굽지 않고 알린다(자막이 빠진 줄 모르고 올리지 않게). */
        let cues = [];
        if (pg.subs && pg.subs.length) {
          try { cues = await require('../../_lib/studioSubs').cueStrips(pg.subs, pg.subStyle, opts.W, opts.H); }
          catch (e) {
            console.error('[studio/render] 자막 조판 실패:', e.message);
            return res.status(422).json({ message: '자막을 앉히지 못했습니다', code: 'subs_layout_failed' });
          }
        }
        const burned = await burnIntro(raw, overlay, { width: opts.W, height: opts.H, seconds: 0, window: win, cues });
        if (!burned || !burned.length) {
          console.error('[studio/render] 영상 굽기 실패 — burnIntro null');
          return res.status(422).json({
            message: '영상을 처리하지 못했습니다. 길이를 줄이거나 MP4 로 바꿔 보세요.',
            code: 'video_burn_failed',
          });
        }
        out.push(await putOutput(burned, 'mp4', 'video/mp4'));
      }
    }
  } catch (err) {
    console.error('[studio/render] error:', err);
    return res.status(500).json({ message: '렌더에 실패했습니다', code: 'render_failed' });
  }

  return res.status(200).json({
    items: out,
    opts: { brand: opts.brand, aspect: opts.aspect, media: opts.media, W: opts.W, H: opts.H },
  });
};
