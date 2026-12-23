/**
 * 아티클 기고 글·이미지 칸 검증 — 재제출(보완 요청 후 수정)용 (2026-12-08)
 *
 * 첫 접수(api/article-submissions/index.js POST)와 **같은 규칙, 같은 code** 를 쓴다.
 * 접수 핸들러는 정적 테스트(tests/article-submission.test.js)가 소스 문장을 직접 지키고
 * 있어서 건드리지 않았다. 대신 tests/article-resubmit.test.js 가 두 경로에 같은 나쁜 입력을
 * 넣어 같은 code 가 나오는지 돌려서 확인한다. 한쪽만 바뀌면 그 테스트가 깨진다.
 *
 * 동의 3종(소셜·약관·홍보성 자진신고)은 여기서 받지 않는다 — 첫 접수 때 이미 받았고,
 * 재제출은 같은 건의 수정이다.
 */
'use strict';

const { hasDangerousHtml, cleanText, safeHttpUrl, stripControl } = require('./userHtml');
const A = require('./articleSubmission');

const BUCKET = 'submissions';

function userPathPrefix(userId) {
  const base = String(process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const safeId = String(userId || '').replace(/[^a-zA-Z0-9_-]/g, '') || 'anon';
  return `${base}/storage/v1/object/public/${BUCKET}/${safeId}/`;
}

function isOwnedUrl(url, prefix) {
  if (typeof url !== 'string' || !url) return false;
  if (!url.startsWith(prefix)) return false;
  if (url.indexOf('..') !== -1) return false;
  return true;
}

function bad(code, message, extra) { return { ok: false, code, message, extra: extra || null }; }

/**
 * @param {object} d   폼 값 (camelCase 또는 snake_case)
 * @param {string} userId
 * @returns {{ok:true, row:object, measure:object} | {ok:false, code, message, extra}}
 */
function parseArticleFields(d, userId) {
  d = d || {};
  const prefix = userPathPrefix(userId);

  const title = cleanText(d.title, A.MAX.title);
  if (!title) return bad('TITLE_REQUIRED', 'Title is required');
  const subtitle = cleanText(d.subtitle, A.MAX.subtitle);

  const topic = A.normalizeTopic(d.topic);
  if (!topic) return bad('TOPIC_INVALID', 'Choose one of the listed topics', { received: String(d.topic || '').slice(0, 60) });
  const category = A.categoryForTopic(topic);

  const bodyLang = A.normalizeBodyLang(d.bodyLang || d.body_lang);
  if (!bodyLang) return bad('BODY_LANG_INVALID', 'Articles are accepted in English, Korean, Japanese, Chinese, German, Italian, French, Spanish or Russian', { received: String(d.bodyLang || d.body_lang || '').slice(0, 20) });

  const articleBody = stripControl(d.body).slice(0, A.MAX.body);
  if (!articleBody.trim()) return bad('BODY_REQUIRED', 'Article body is required');
  if (A.hasHtmlTag(articleBody)) return bad('BODY_HTML_REJECTED', 'The body must be plain text — HTML tags are not accepted.');
  const m = A.measureBody(articleBody, bodyLang);
  if (!m.ok) {
    return bad('BODY_TOO_SHORT', 'The article is too short. Minimum ' + m.min + ' ' + m.unit + ' (you have ' + m.count + ').',
      { unit: m.unit, count: m.count, min: m.min });
  }

  const authorBio = cleanText(d.authorBio || d.author_bio, A.MAX.authorBio);
  if (!authorBio) return bad('AUTHOR_BIO_REQUIRED', 'A short author bio is required for the byline');
  const authorName = cleanText(d.authorName || d.author_name, A.MAX.authorName);
  const sources = stripControl(d.sources).slice(0, A.MAX.sources);
  if (hasDangerousHtml(sources)) return bad('SOURCES_HTML_REJECTED', 'The sources field contains markup that is not allowed.');
  for (const f of [title, subtitle, authorBio, authorName]) {
    if (hasDangerousHtml(f)) return bad('FIELD_HTML_REJECTED', 'One of the text fields contains markup that is not allowed.');
  }

  // 2026-12-23 도메니코 — "@아이디" 만. 주소는 거절. 첫 접수(index.js)와 같은 판정(igHandleFormat).
  const _ig = require('./igHandleFormat').check(d.authorInstagram || d.author_instagram || '');
  if (!_ig.ok) {
    return bad(_ig.reason === 'url' ? 'INSTAGRAM_HANDLE_FORMAT' : 'INSTAGRAM_INVALID',
      'Write the Instagram account as @handle (for example @balenciaga), not as a link. Letters, numbers, dots and underscores only.');
  }
  const authorInstagram = _ig.value ? _ig.value.slice(1) : '';
  const authorWebsite = safeHttpUrl(d.authorWebsite || d.author_website);
  if ((d.authorWebsite || d.author_website) && !authorWebsite) return bad('WEBSITE_INVALID', 'The website must be a valid http(s) address.');

  const coverUrl = typeof d.coverUrl === 'string' ? d.coverUrl.trim() : (typeof d.cover_url === 'string' ? d.cover_url.trim() : '');
  if (!coverUrl) return bad('COVER_REQUIRED', 'A cover image is required');
  if (!isOwnedUrl(coverUrl, prefix)) return bad('URL_NOT_OWNED', 'The cover image URL does not belong to this user');

  const rawImages = Array.isArray(d.imageUrls) ? d.imageUrls : (Array.isArray(d.image_urls) ? d.image_urls : []);
  if (rawImages.length > A.MAX_BODY_IMAGES) {
    return bad('TOO_MANY_IMAGES', 'Up to ' + A.MAX_BODY_IMAGES + ' body images (plus the cover).', { count: rawImages.length, max: A.MAX_BODY_IMAGES });
  }
  const imageUrls = rawImages.filter((u) => isOwnedUrl(u, prefix));
  if (imageUrls.length < rawImages.length) return bad('URL_NOT_OWNED', 'One or more image URLs do not belong to this user');

  return {
    ok: true,
    measure: m,
    row: {
      title,
      subtitle: subtitle || null,
      category,
      topic,
      body_lang: bodyLang,
      body: articleBody,
      word_count: m.count,
      sources: sources || null,
      author_bio: authorBio,
      author_name: authorName || null,
      author_instagram: authorInstagram || null,
      author_website: authorWebsite || null,
      cover_url: coverUrl,
      image_urls: imageUrls,
    },
  };
}

module.exports = { parseArticleFields, userPathPrefix, isOwnedUrl };
