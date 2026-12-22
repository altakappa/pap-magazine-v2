/**
 * POST /api/admin/studio/translate — 국문 제목을 영문으로 (2026-12-09 신설)
 *
 * 도메니코: "한글로 타이틀을 쓰면 영어로 자동으로 번역해서 써줘"
 *
 * 화면이 국문 제목 타자를 멈추면 여기에 맡기고, 돌아온 영문을 영문 칸에 넣는다.
 * 사람이 영문 칸을 직접 고치면 화면은 더 이상 덮어쓰지 않는다 — 번역은 초안이다.
 * 번역은 PAP 영문 에디터의 문체로 다시 쓰는 studioTranslate 가 한다(2026-12-22 — 처음에는 사이트의 댓글용 번역기를
 * 그대로 썼는데 직역투였고 이름 · 브랜드 표기가 어긋났다). 그쪽이 안 되면 예전 번역기로 넘어간다.
 *
 * 아무것도 저장하지 않는다. 번역기가 실패하면 원문을 돌려주는데, 그걸 영문 칸에 넣으면
 * 영문 자리에 한글이 찍힌다 — 한글이 남아 있으면 실패로 보고 빈 값을 준다.
 */
'use strict';

const { requireAdmin } = require('../../_lib/auth');
const { handleCors } = require('../../_lib/cors');
const { translateStudio } = require('../../_lib/studioTranslate');

const MAX_CHARS = 300;          // 제목 칸 상한(brandLayout.resolveText)과 같다
const MAX_BODY = 1200;          // 속지 본문 상한(pageTemplates.clean)과 같다
const HANGUL = /[ᄀ-ᇿ㄰-㆏가-힯]/;

module.exports = async function handler(req, res) {
  if (handleCors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ message: 'Method not allowed' });

  const admin = await requireAdmin(req, res);
  if (!admin) return;

  let body = req.body;
  if (!body || typeof body === 'string') {
    try { body = body ? JSON.parse(body) : {}; } catch (_) { body = {}; }
  }

  /* 줄바꿈은 국문의 것이다 — 영문은 서버가 제 폭에 맞춰 다시 나눈다. 한 줄로 이어 보낸다. */
  /* multiline: 속지 본문 — 문단 나눔(줄바꿈)은 글의 것이라 지킨다. 줄 안의 공백만 정리한다. */
  const multi = body.multiline === true;
  const squash = (v) => (multi
    ? String(v).replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/[ \t]+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim()
    : String(v).replace(/\s+/g, ' ').trim());
  const LIMIT = multi ? MAX_BODY : MAX_CHARS;
  const text = squash(body.text == null ? '' : body.text).slice(0, LIMIT);
  if (!text) return res.status(200).json({ en: '' });
  if (!HANGUL.test(text)) return res.status(200).json({ en: text });      // 이미 영문이면 그대로

  try {
    const tr = await translateStudio(text, { multiline: multi });
    const raw = squash(tr.en || '');
    /* 제목은 번역기가 따옴표로 싸서 주기도 한다 — 벗긴다. 본문은 따옴표로 시작하는 글일 수 있어 두고 본다. */
    const out = multi ? raw : raw.replace(/^["'“”‘’]+|["'“”‘’]+$/g, '');
    if (!out || HANGUL.test(out)) return res.status(200).json({ en: '', failed: true });
    /* engine: 어느 번역기가 답했는지('claude' · 'fallback') — 번역이 이상할 때 가려 보려고 같이 내려 준다. */
    return res.status(200).json({ en: out.slice(0, LIMIT), engine: tr.engine });
  } catch (err) {
    console.error('[studio/translate] error:', err && err.message);
    return res.status(200).json({ en: '', failed: true });
  }
};
