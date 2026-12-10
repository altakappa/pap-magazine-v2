/**
 * POST /api/admin/studio/publish  — 인스타 게시 (2026-12-07 신설)
 *
 * ⚠️ 이 파일은 **사람이 버튼을 눌렀을 때만** 불린다. 스스로 게시하는 경로는
 *    없고, 어떤 크론도 이 파일을 부르지 않는다. CLAUDE.md 절대 규칙
 *    "발행·전송·삭제는 사람이 한다" 는 그대로다 — igPublish.js 머리말과 같은 입장.
 *
 * 브랜드별 게시 권한:
 *   PAP      → IG_USER_ID / IG_ACCESS_TOKEN 이 이 계정(@pap_magazine)이라 게시 가능
 *   Pepperit → 토큰 없음. 도메니코 2026-12-07 "게시는 에디터가 직접" →
 *              여기서 막고, 화면은 다운로드 버튼만 보여 준다.
 *
 * 인스타 컨테이너는 **공개 HTTPS URL** 을 요구한다(바이트 업로드 불가). 그래서
 * render.js 가 'media' 버킷에 올려 둔 URL(media/insta-studio/out/)만 받는다. 아무 URL 을 받으면 우리
 * 계정으로 외부 이미지를 게시하는 길이 열린다.
 */
'use strict';

const { requireAdmin } = require('../../_lib/auth');
const { handleCors } = require('../../_lib/cors');
const { canPublish, getBrand } = require('../../_lib/brandLayout');
const igPublish = require('../../_lib/igPublish');
const { sendTextToTelegramSafe } = require('../../_lib/telegram');

const MAX_URLS = 10;
const MAX_CAPTION = 2200;   // 인스타 캡션 상한

/* 우리 Storage 의 결과물만. render.js 가 쓰는 경로(insta-studio/out/…)와 같아야 한다. */
function isOurOutput(u) {
  const s = String(u || '');
  if (!/^https:\/\//.test(s)) return false;
  return /^https:\/\/[a-z0-9-]+\.supabase\.co\/storage\/v1\/object\/public\/media\/insta-studio\/out\/[A-Za-z0-9_.-]+$/.test(s);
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

  const brandKey = String(body.brand || '').toLowerCase();
  const brand = getBrand(brandKey);
  if (!brand) return res.status(400).json({ message: '알 수 없는 브랜드', code: 'unknown_brand' });

  if (!canPublish(brandKey)) {
    /* 거절이지 오류가 아니다 — 화면이 이 문구를 그대로 보여 준다. */
    return res.status(400).json({
      message: brand.label + ' 계정(' + brand.igAccount + ')은 아직 게시 연결이 없어요. '
        + '결과물을 내려받아 인스타 앱에서 직접 올려 주세요.',
      code: 'brand_publish_unavailable',
      brand: brandKey,
    });
  }

  if (!igPublish.isConfigured()) {
    console.error('[studio/publish] IG_USER_ID / IG_ACCESS_TOKEN 미설정');
    return res.status(500).json({ message: '인스타 연결이 설정되지 않았습니다', code: 'ig_not_configured' });
  }

  const media = body.media === 'video' ? 'video' : 'image';
  const urls = (Array.isArray(body.urls) ? body.urls : []).filter(Boolean).slice(0, MAX_URLS);
  if (!urls.length) return res.status(400).json({ message: '게시할 결과물이 없습니다', code: 'no_urls' });

  for (const u of urls) {
    if (!isOurOutput(u)) {
      console.error('[studio/publish] 거절된 URL:', String(u).slice(0, 160));
      return res.status(400).json({ message: '우리 결과물이 아닌 주소입니다', code: 'foreign_url' });
    }
  }
  const coverUrl = body.coverUrl && isOurOutput(body.coverUrl) ? body.coverUrl : '';
  /* 사진 없이 구운 투명 PNG(render.js 의 bare)는 게시하지 않는다(2026-12-10): 다른 편집 앱에서 얹어 쓰려고 만든 그림이다.
     render.js 가 그 결과물 이름에 'bare' 를 단다(<시각>_bare<난수>.png). 확장자로 가르지 않는다 — 사진을 축소해 가장자리가
     남은 보통 결과물도 PNG 다. 화면은 게시 단추를 감추지만 여기서도 막는다. */
  const isBare = (u) => /\/[0-9]{13}_bare[a-z0-9]*\.png(?:$|\?)/i.test(String(u));
  if (urls.some(isBare) || isBare(coverUrl)) {
    return res.status(400).json({ message: '투명 PNG 는 게시할 수 없습니다. 내려받아 쓰세요.', code: 'png_not_publishable' });
  }

  const caption = String(body.caption || '').slice(0, MAX_CAPTION);

  try {
    /* 영상이 하나라도 섞인 묶음은 따로 올린다. 무엇이 영상인지는 화면의 말이 아니라
       **주소의 확장자**로 본다 — 우리 결과물은 영상이면 .mp4 다(render.js putOutput). */
    const kinds = urls.map((u) => (/\.mp4$/i.test(u) ? 'video' : 'image'));
    const hasVideo = kinds.indexOf('video') >= 0;
    let mediaId;
    if (media === 'video' && urls.length === 1) mediaId = await igPublish.publishReel(urls[0], caption, coverUrl);
    else if (hasVideo && urls.length === 1) mediaId = await igPublish.publishReel(urls[0], caption, coverUrl);
    else if (hasVideo) mediaId = await igPublish.publishCarousel(urls.map((u, k) => ({ type: kinds[k], url: u })), caption);
    else mediaId = await igPublish.publishPhotos(urls, caption);
    const what = hasVideo ? (urls.length === 1 ? '릴스' : '묶음 ' + urls.length + '개(영상 ' + kinds.filter((k) => k === 'video').length + ')') : urls.length + '장';

    const permalink = await igPublish.permalinkOf(mediaId);

    /* 게시는 되돌릴 수 없는 일이다 — 누가 언제 무엇을 올렸는지 기록을 남긴다. */
    await sendTextToTelegramSafe(
      '📤 스튜디오에서 인스타 게시\n'
      + brand.label + ' ' + brand.igAccount + ' · ' + what
      + '\n' + (permalink || 'media_id=' + mediaId)
      + '\nby ' + (admin.email || admin.id)
    );

    return res.status(200).json({ ok: true, mediaId, permalink, media, count: urls.length });
  } catch (err) {
    /* Meta 오류는 사람이 고쳐야 하는 것이 많다(권한 누락·영상 규격). 그래서
       igPublish.graphError 가 다듬어 준 문구를 그대로 전달한다 — 토큰은
       거기서 이미 제거된다. */
    const msg = String((err && err.message) || '').slice(0, 400);
    console.error('[studio/publish] 게시 실패:', msg);
    await sendTextToTelegramSafe('🚨 스튜디오 게시 실패\n' + brand.label + '\n' + msg);
    return res.status(502).json({ message: msg || '게시에 실패했습니다', code: 'ig_publish_failed' });
  }
};
