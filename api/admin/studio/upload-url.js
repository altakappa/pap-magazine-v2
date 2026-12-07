/**
 * POST /api/admin/studio/upload-url  — 인스타 스튜디오 임시 업로드 (2026-12-07 신설)
 *
 * 브라우저가 Supabase Storage 로 **직접** PUT 할 서명 URL 을 내준다.
 * 왜 직접인가: Vercel 함수 요청 본문 상한이 4.5MB 다. 폰에서 찍은 사진 한 장도
 * 그걸 넘기고 영상은 말할 것도 없다. api/submissions/upload-url.js 가 쓰는
 * 것과 같은 수법이다.
 *
 * 버킷은 'pap-temp' — 공개이고 MIME·용량 제한이 없다. 합성 전 원본을 잠깐
 * 두는 자리라서 여기를 쓴다(결과물은 render.js 가 'media' 로 올린다).
 * ⚠️ 원본이 공개 URL 로 잠깐 열린다. 게시 전 비공개 소재를 올릴 일이 있으면
 *    그때 비공개 버킷 + 서명 읽기 URL 로 바꿀 것 — 지금 쓰임(곧 인스타에 올릴
 *    사진·영상)에는 과한 비용이다.
 */
'use strict';

const path = require('path');
const { supabaseAdmin } = require('../../_lib/supabase');
const { requireAdmin } = require('../../_lib/auth');
const { handleCors } = require('../../_lib/cors');
const { rateLimit, RATE_LIMITS } = require('../../_lib/rateLimit');

const BUCKET = 'pap-temp';
const PREFIX = 'studio';
const MAX_FILES = 10;                         // igPublish.publishPhotos 가 10장에서 자른다
const MAX_IMAGE_BYTES = 40 * 1024 * 1024;     // 폰 원본 + HEIC 여유
const MAX_VIDEO_BYTES = 300 * 1024 * 1024;

/* HEIC 를 받는 이유: 아이폰 기본 포맷이다. sharp 가 libheif 없이 못 읽는 빌드도
   있어서, render.js 는 읽기 실패를 사람이 읽을 수 있는 코드로 돌려준다. */
const IMAGE_MIME = {
  'image/jpeg': '.jpg', 'image/jpg': '.jpg', 'image/png': '.png',
  'image/webp': '.webp', 'image/heic': '.heic', 'image/heif': '.heif',
};
const VIDEO_MIME = {
  'video/mp4': '.mp4', 'video/quicktime': '.mov',
};
const MIME_CANONICAL = { 'image/jpg': 'image/jpeg' };

function kindOf(type) {
  if (IMAGE_MIME[type]) return 'image';
  if (VIDEO_MIME[type]) return 'video';
  return null;
}
function extFor(type, name) {
  const raw = path.extname(String(name || '')).toLowerCase();
  const m = raw.match(/^\.([a-z0-9]{1,8})$/);
  return m ? '.' + m[1] : (IMAGE_MIME[type] || VIDEO_MIME[type] || '');
}

module.exports = async function handler(req, res) {
  if (handleCors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ message: 'Method not allowed' });
  if (rateLimit(req, res, RATE_LIMITS.upload)) return;

  const admin = await requireAdmin(req, res);
  if (!admin) return;

  let body = req.body;
  if (!body || typeof body === 'string') {
    try { body = body ? JSON.parse(body) : {}; } catch (_) { body = {}; }
  }
  const files = Array.isArray(body.files) ? body.files : [];
  if (!files.length) return res.status(400).json({ message: '파일이 없습니다', code: 'no_files' });
  if (files.length > MAX_FILES) {
    return res.status(400).json({
      message: '한 번에 ' + MAX_FILES + '개까지입니다', code: 'too_many_files', max: MAX_FILES,
    });
  }

  for (let i = 0; i < files.length; i++) {
    const f = files[i] || {};
    const type = String(f.type || '').toLowerCase();
    const size = Number(f.size) || 0;
    const kind = kindOf(type);
    if (!kind) {
      console.error('[studio/upload-url] 지원하지 않는 형식', JSON.stringify(type), 'idx=', i);
      return res.status(400).json({
        message: (i + 1) + '번째 파일: 지원하지 않는 형식입니다 (' + type + ')',
        code: 'unsupported_type', index: i + 1,
        allowed: [...Object.keys(IMAGE_MIME), ...Object.keys(VIDEO_MIME)],
      });
    }
    const max = kind === 'video' ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
    if (size <= 0 || size > max) {
      return res.status(400).json({
        message: (i + 1) + '번째 파일이 너무 큽니다 (최대 ' + Math.round(max / 1048576) + 'MB)',
        code: 'file_too_large', index: i + 1, maxBytes: max,
      });
    }
  }

  let safeId = String(admin.id || '').replace(/[^a-zA-Z0-9_-]/g, '') || 'admin';
  const uploads = [];
  try {
    for (const f of files) {
      const type = String(f.type).toLowerCase();
      const storagePath = PREFIX + '/' + safeId + '/' + Date.now() + '_'
        + Math.random().toString(36).slice(2, 10) + extFor(type, f.name);
      if (!/^[A-Za-z0-9/_.-]+$/.test(storagePath)) {
        return res.status(400).json({ message: '안전하지 않은 저장 경로', code: 'unsafe_path' });
      }
      const { data, error } = await supabaseAdmin.storage.from(BUCKET).createSignedUploadUrl(storagePath);
      if (error || !data) {
        console.error('[studio/upload-url] createSignedUploadUrl 실패:', error);
        return res.status(500).json({ message: '업로드 URL 발급 실패', code: 'signed_url_failed' });
      }
      uploads.push({
        path: storagePath,
        signedUrl: data.signedUrl,
        token: data.token,
        kind: kindOf(type),
        contentType: MIME_CANONICAL[type] || type,
      });
    }
    return res.status(200).json({ uploads, bucket: BUCKET });
  } catch (err) {
    console.error('[studio/upload-url] error:', err);
    return res.status(500).json({ message: '업로드 URL 발급 실패', code: 'signed_url_failed' });
  }
};
