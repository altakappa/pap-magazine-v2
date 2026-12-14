/**
 * POST /api/admin/studio/text-preview — 미리보기용 글자 레이어 (2026-12-08 신설)
 *
 * 화면이 타자를 멈추면 이 엔드포인트에 조판을 맡기고, 돌아온 투명 PNG 를
 * 캔버스에 얹어 보여 준다.
 *
 * 왜 브라우저에서 직접 안 그리나:
 *   글자를 브라우저에서 그리려면 폰트 파일(Pretendard·Inter, 2.2MB)을 또 한 벌
 *   웹폰트로 두어야 한다. 파일이 두 벌이 되는 것보다, 줄바꿈이 **서버와 달라지는
 *   것**이 더 큰 문제다 — 캔버스의 자간·낱말 끊기는 opentype.js 의 글자 단위
 *   계산과 미세하게 다르고, 그러면 화면에서 두 줄이던 제목이 결과물에서 세 줄이
 *   된다. 같은 코드가 그린 그림을 받아 쓰면 그 어긋남이 아예 없다.
 *
 * 결과물을 만들지도, 저장하지도 않는다 — 바이트를 그대로 돌려줄 뿐이다.
 */
'use strict';

const { requireAdmin } = require('../../_lib/auth');
const { handleCors } = require('../../_lib/cors');
const { resolveStudioOpts } = require('../../_lib/brandLayout');
const { textLayerPng } = require('../../_lib/textLayer');

/* 미리보기는 화면 폭이면 충분하다. 크게 받을수록 느려지기만 한다. */
const MAX_W = 720;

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
    /* 매체를 그대로 넘긴다 — PAP 9:16 은 사진(커버)과 영상(본문)의 글자 자리가
       다르다. 예전처럼 'image' 로 고정하면 영상 미리보기가 결과물과 어긋난다. */
    const full = resolveStudioOpts({ ...body, media: body.media === 'video' ? 'video' : 'image' });
    if (!full.text || !full.text.enabled) return res.status(200).json({ png: null });

    /* 조판 수치는 전부 폭(W) 비율이라, 좁은 캔버스로 다시 풀면 같은 그림이
       그대로 작아진다. 그래서 비율만 맞춰 다시 계산한다. */
    const want = Math.max(120, Math.min(MAX_W, Math.round(Number(body.previewW) || MAX_W)));
    const k = want / full.W;
    const W = Math.round(full.W * k), H = Math.round(full.H * k);
    /* boxes: 칸(ko · en)이 차지한 자리(미리보기 px) — 화면이 제목을 손으로 끌 때 어디를 잡았는지 안다.
       dx · dy 는 글 꾸미기의 옮김(brandLayout.resolveText 가 결과물 px 로 넣는다) — 같이 줄인다. */
    const boxes = {};
    const blocks = full.text.blocks.map((b) => ({
      ...b,
      x: b.x * k, px: b.px * k, lead: b.lead * k, maxW: b.maxW * k, baseline: b.baseline * k,
      dx: (Number(b.dx) || 0) * k, dy: (Number(b.dy) || 0) * k, sink: boxes,
    }));

    const shadow = full.text.shadow ? { opacity: full.text.shadow.opacity, sigma: full.text.shadow.sigma * k } : null;
    const png = await textLayerPng({ W, H, blocks, shadow });
    const r1 = (v) => Math.round(v * 10) / 10;
    Object.keys(boxes).forEach((n) => { const b = boxes[n]; boxes[n] = { x: r1(b.x), y: r1(b.y), w: r1(b.w), h: r1(b.h) }; });
    return res.status(200).json({
      png: png ? 'data:image/png;base64,' + png.toString('base64') : null,
      w: W, h: H, boxes,
    });
  } catch (err) {
    console.error('[studio/text-preview] error:', err);
    return res.status(500).json({ message: '글자 미리보기 실패', code: 'text_preview_failed' });
  }
};
