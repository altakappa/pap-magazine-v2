/**
 * POST /api/admin/studio/transcribe — 영상의 말을 받아써 자막 줄로 (2027-01-02 신설)
 *
 * 도메니코 2027-01-02: 시간에 따라 바뀌는 자막을 "자동 받아쓰기 + 고치기" 로.
 * 화면이 올려 둔 영상의 경로를 보내면, 말을 받아써 줄마다 시작 · 끝 시간을 단 목록을 돌려준다.
 * 화면은 그 목록을 보여 주고 사람이 글과 시간을 고친다 — 받아쓰기는 초안이다.
 *
 * 우리가 올린 경로만 받는다(render.js 와 같은 규칙). 아무것도 저장하지 않는다.
 * 비용: 외부 음성 인식은 영상 길이만큼 돈이 든다 — 단추를 눌렀을 때만 부른다(자동으로 부르지 않는다).
 */
'use strict';

const { supabaseAdmin } = require('../../_lib/supabase');
const { requireAdmin } = require('../../_lib/auth');
const { handleCors } = require('../../_lib/cors');
const { transcribe } = require('../../_lib/studioSubs');

const SRC_BUCKET = 'pap-temp';
const SAFE_PATH = /^studio\/[A-Za-z0-9_-]+\/[0-9]+_[a-z0-9]+\.(?:mp4|mov)$/;
const MESSAGES = {
  stt_unavailable: '받아쓰기가 아직 연결되지 않았습니다',
  no_ffmpeg: '영상에서 소리를 꺼내지 못했습니다',
  no_audio: '이 영상에는 소리가 없습니다',
  stt_failed: '받아쓰지 못했습니다. 잠시 뒤 다시 해 주세요',
};

module.exports = async function handler(req, res) {
  if (handleCors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ message: 'Method not allowed' });

  const admin = await requireAdmin(req, res);
  if (!admin) return;

  let body = req.body;
  if (!body || typeof body === 'string') {
    try { body = body ? JSON.parse(body) : {}; } catch (_) { body = {}; }
  }
  const srcPath = String(body.path || '');
  if (!SAFE_PATH.test(srcPath)) return res.status(400).json({ message: '알 수 없는 원본 경로', code: 'bad_path' });

  let raw;
  try {
    const { data, error } = await supabaseAdmin.storage.from(SRC_BUCKET).download(srcPath);
    if (error || !data) throw new Error((error && error.message) || 'no data');
    raw = Buffer.from(await data.arrayBuffer());
  } catch (e) {
    console.error('[studio/transcribe] 원본 없음:', srcPath, e.message);
    return res.status(410).json({ message: '올린 원본을 찾지 못했습니다. 다시 올려 주세요.', code: 'source_missing' });
  }

  const out = await transcribe(raw, { language: body.language });
  if (out.code) {
    return res.status(out.code === 'no_audio' ? 200 : 502).json({ cues: [], message: MESSAGES[out.code] || MESSAGES.stt_failed, code: out.code });
  }
  return res.status(200).json({ cues: out.cues, engine: out.engine });
};
