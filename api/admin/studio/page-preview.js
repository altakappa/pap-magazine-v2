/**
 * POST /api/admin/studio/page-preview — 속지 · 마지막 장 미리보기 덮개 (2026-12-09 신설)
 *
 * 화면이 한 장의 틀과 글을 보내면, 사진을 뺀 나머지(어두운 막 · 띠 · 상자 · 글자)를
 * 투명 PNG 로 돌려준다. 화면은 제 캔버스에 사진을 그리고 이 그림을 얹는다.
 * 표지의 text-preview 와 같은 생각이다 — **결과물을 굽는 코드가 미리보기도 그린다.**
 * 브라우저가 글자를 따로 그리면 줄바꿈이 결과물과 어긋난다.
 *
 * 유리 상자(페퍼릿 '아래 글상자')만 사진이 필요하다 — 상자 안이 그 자리의 사진을
 * 흐린 것이기 때문이다. 화면이 미리보기 크기로 줄인 사진을 data URL 로 실어 보낸다
 * (수십 KB). 원본을 여기서 다시 내려받지 않는다 — 타자할 때마다 수 MB 를 받게 된다.
 *
 * 결과물을 만들지도, 저장하지도 않는다.
 */
'use strict';

const { requireAdmin } = require('../../_lib/auth');
const { handleCors } = require('../../_lib/cors');
const { resolveStudioOpts, clampAdj } = require('../../_lib/brandLayout');
const { getTemplate, renderOverlay } = require('../../_lib/pageTemplates');

const MAX_W = 720;
/* 미리보기 사진은 폭 540 짜리 JPEG 이다(100KB 안팎). 넉넉히 잡아도 1.5MB 면 충분하다.
   Vercel 본문 상한(4.5MB)보다 한참 아래에서 끊는다. */
const MAX_PHOTO_CHARS = 2 * 1024 * 1024;
const DATA_URL = /^data:image\/(?:jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/;

module.exports = async function handler(req, res) {
  if (handleCors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ message: 'Method not allowed' });

  const admin = await requireAdmin(req, res);
  if (!admin) return;

  let body = req.body;
  if (!body || typeof body === 'string') {
    try { body = body ? JSON.parse(body) : {}; } catch (_) { body = {}; }
  }

  try {
    const full = resolveStudioOpts({ brand: body.brand, aspect: body.aspect, media: 'image', logoVariant: body.logoVariant });
    const key = String(body.template || '');
    const tpl = getTemplate(full.brand, key);
    if (!tpl) return res.status(400).json({ message: '알 수 없는 틀', code: 'bad_template' });

    const want = Math.max(120, Math.min(MAX_W, Math.round(Number(body.previewW) || MAX_W)));
    const W = want, H = Math.round(full.H * (want / full.W));

    let base = null;
    if (tpl.needsPhoto && typeof body.photo === 'string' && body.photo.length <= MAX_PHOTO_CHARS) {
      const m = DATA_URL.exec(body.photo);
      if (m) base = Buffer.from(m[1], 'base64');
    }

    /* 로고가 틀의 일부인 것(PAP 카드)은 덮개에 로고를 같이 그린다 — 굽기와 같은 로고 파일(우리 사이트의 것)을
       같은 함수로 받는다. 못 받으면 로고 없이 그린다: 미리보기가 로고 하나 때문에 통째로 실패하지 않게. */
    let logoRaw = null;
    /* withLogo: 영상 장 — 화면이 영상 위에 로고를 따로 그리지 못하니, 로고가 있는 틀은 덮개에 같이 그려 달라고 한다. */
    const withLogo = body.withLogo === true && !!tpl.logo;
    if ((tpl.logo === 'overlay' || withLogo) && body.logoEnabled !== false) {
      try { logoRaw = await require('../../_lib/instaComposite').getRawLogo(full.logoUrl); }
      catch (e) { console.error('[studio/page-preview] 로고 받기 실패:', e.message); }
    }

    /* 둘째 사진(분할 배치의 아래 사진) — 틀의 칸 표에 type: 'photo' 로 적힌 칸만 받는다. */
    const photos = {};
    if (tpl.needsPhoto && body.photos && typeof body.photos === 'object') {
      for (const f of tpl.fields.filter((x) => x.type === 'photo')) {
        const v = body.photos[f.key];
        if (typeof v !== 'string' || v.length > MAX_PHOTO_CHARS) continue;
        const m2 = DATA_URL.exec(v);
        if (m2) photos[f.key] = Buffer.from(m2[1], 'base64');
      }
    }

    /* 글 꾸미기(style) — 칸마다 얹는 덮어쓰기. boxes: 칸이 차지한 자리(미리보기 px) — 화면이 글을 손으로 끌 때 어디를 잡았는지 안다. */
    const boxes = {};
    const png = await renderOverlay({
      brand: full.brand, template: key, W, H, base, logoRaw, photos, withLogo,
      /* 분할은 화면이 앉히지 않은 사진을 보낸다 — 확대 · 이동 값으로 서버가 칸에 앉힌다. */
      adj: clampAdj(body.adj, full),
      text: (body.text && typeof body.text === 'object') ? body.text : {},
      style: (body.style && typeof body.style === 'object') ? body.style : null, boxes,
    });
    const r1 = (v) => Math.round(v * 10) / 10;
    Object.keys(boxes).forEach((k) => { const b = boxes[k]; boxes[k] = { x: r1(b.x), y: r1(b.y), w: r1(b.w), h: r1(b.h) }; });
    return res.status(200).json({ png: 'data:image/png;base64,' + png.toString('base64'), w: W, h: H, boxes });
  } catch (err) {
    console.error('[studio/page-preview] error:', err);
    return res.status(500).json({ message: '미리보기 실패', code: 'page_preview_failed' });
  }
};
