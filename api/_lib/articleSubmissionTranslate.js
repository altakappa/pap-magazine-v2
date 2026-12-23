/**
 * 아티클 기고 수락 시 한국어·영어 번역 (2026-12-23)
 *
 * 도메니코 "2번 고쳐줘": 일본어·중국어 등으로 쓴 기고는 수락해도 바로 게시되지 않고 초안으로 남았다.
 * 사이트의 모든 발행 기사는 한국어 칸(content)과 영어 칸(content_en)을 **둘 다** 가진다
 * (2026-12-23 실측: 발행 3,892편 중 content_en 빈 기사 0편). 다른 7개 언어 번역(seo_translations)은
 * backfill-translations 크론이 content_en(없으면 content)을 원문으로 삼아 만든다.
 * 그래서 수락하는 순간 빠진 칸(한국어·영어)을 채워야 게시할 수 있다.
 *   · 한국어 원문 → 영어만 번역
 *   · 영어 원문   → 한국어만 번역
 *   · 그 밖(ja·zh·de·it·fr·es·ru) → 한국어·영어 둘 다 번역(동시에), 원문은 그 언어 번역 칸에 그대로 넣는다
 * 번역이 하나라도 실패하면 게시하지 않는다(호출부가 초안 + 텔레그램으로 돌린다). 돈은 번역이 끝난 뒤에 청구한다.
 */
'use strict';

/* callClaude 는 쓸 때 불러온다 — seoTranslateBackfill 은 불러오는 순간 supabase 클라이언트를 만든다. */
const { claudeModel } = require('./claudeModel');

const LANG_EN = { ko: 'Korean', en: 'English', ja: 'Japanese', zh: 'Simplified Chinese', de: 'German',
  it: 'Italian', fr: 'French', es: 'Spanish', ru: 'Russian' };

function buildPrompt(src, fromLang, toLang) {
  return [
    'You are the translation desk of PAP Magazine, an art-driven fashion, beauty and culture magazine.',
    'Translate the article below from ' + LANG_EN[fromLang] + ' into ' + LANG_EN[toLang] + '.',
    'Rules:',
    '- Translate everything faithfully. Do not shorten, summarise, add or comment.',
    '- Keep every paragraph. Paragraphs are separated by one blank line; keep the same breaks.',
    '- Plain text only. No HTML, no Markdown, no headings that are not in the original.',
    '- Keep brand names, people names, collection names and Instagram handles exactly as written.',
    '- Never use long dashes (—, –, ―, ㅡ). Use a comma or a full stop instead.',
    '- Write in a natural magazine voice for ' + LANG_EN[toLang] + ' readers.',
    'Reply in exactly this format and nothing else:',
    '<<<TITLE>>>',
    '(translated title)',
    '<<<SUBTITLE>>>',
    '(translated subtitle, or leave empty if there is none)',
    '<<<BODY>>>',
    '(translated body)',
    '<<<END>>>',
    '',
    '<<<TITLE>>>',
    String(src.title || ''),
    '<<<SUBTITLE>>>',
    String(src.subtitle || ''),
    '<<<BODY>>>',
    String(src.body || ''),
    '<<<END>>>',
  ].join('\n');
}

/** 응답을 칸으로 나눈다. 모양이 틀리면 null. */
function parseReply(text) {
  const s = String(text || '');
  const m = s.match(/<<<TITLE>>>\s*([\s\S]*?)\s*<<<SUBTITLE>>>\s*([\s\S]*?)\s*<<<BODY>>>\s*([\s\S]*?)\s*<<<END>>>/);
  if (!m) return null;
  const title = m[1].trim(), subtitle = m[2].trim(), body = m[3].trim();
  if (!title || !body) return null;
  return { title, subtitle, body };
}

/** 번역이 원문보다 지나치게 짧으면(잘림·요약) 쓰지 않는다. 글자 체계가 달라 넉넉히 잡는다. */
function plausibleLength(srcBody, outBody) {
  const a = String(srcBody || '').replace(/\s+/g, '').length;
  const b = String(outBody || '').replace(/\s+/g, '').length;
  if (!a) return !!b;
  return b >= a * 0.25;
}

async function translateOne(src, fromLang, toLang, opts) {
  const o = opts || {};
  const call = o.callClaude || require('./seoTranslateBackfill').callClaude;
  const r = await call(buildPrompt(src, fromLang, toLang), o.maxTokens || 16000,
    claudeModel(process.env.ARTICLE_SUBMISSION_TRANSLATE_MODEL), o.timeoutMs || 200000);
  if (!r || r.stopReason === 'max_tokens') throw new Error('translation_truncated');
  const p = parseReply(r.text);
  if (!p) throw new Error('translation_unparsed');
  if (!plausibleLength(src.body, p.body)) throw new Error('translation_too_short');
  return p;
}

/**
 * @param {{title, subtitle, body, body_lang}} sub  (긴 줄표 제거 전 원문이어도 된다. 호출부가 다시 지운다)
 * @returns {Promise<{ko:{title,subtitle,body}, en:{title,subtitle,body}, original:{lang,title,subtitle,body}|null}>}
 */
async function translateForPublish(sub, opts) {
  const lang = String(sub.body_lang || '');
  if (!LANG_EN[lang]) throw new Error('unknown_lang');
  const src = { title: sub.title, subtitle: sub.subtitle || '', body: sub.body };
  const [ko, en] = await Promise.all([
    lang === 'ko' ? Promise.resolve(src) : translateOne(src, lang, 'ko', opts),
    lang === 'en' ? Promise.resolve(src) : translateOne(src, lang, 'en', opts),
  ]);
  return { ko, en, original: (lang === 'ko' || lang === 'en') ? null : Object.assign({ lang }, src) };
}

module.exports = { translateForPublish, translateOne, buildPrompt, parseReply, plausibleLength, LANG_EN };
