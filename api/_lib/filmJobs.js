/**
 * 서브미션 패션 필름 대기열 (2026-12-22) — supabase_migrations/201_film_jobs.sql
 *
 * 도메니코: "에디토리얼 발행을 누르면 너가 비디오를 다운받아서 비디오의 가장 앞에 PAP 로고를 2초간 떴다가
 *           사라지게 삽입하고 유튜브에 크레딧과 설명과 함께 올린다음에 다시 그걸 미러링해서 웹사이트 필름페이지에
 *           올려주면돼"   (처리: 맥미니 · 로고: 영상 위 겹치기 · 바로 공개)
 *
 * 여기 있는 것:
 *   enqueueForEditorial(ed)  — 발행 순간 한 줄 넣기. 서브미션 description.videoUrl 이 없으면 아무것도 안 한다.
 *   youtubeMeta(ed)          — 유튜브 제목·설명(크레딧 포함)·태그
 *   filmRow(ed, videoId)     — films 에 넣을 행(바로 published, related_editorial_id 로 화보와 연결)
 * 실패해도 발행을 막지 않는다. 부르는 쪽이 try/catch 하지만 여기서도 던지지 않는다.
 */
'use strict';

const SITE = 'https://www.pap-magazine.com';

function videoUrlOf(sub) {
  if (!sub) return '';
  let d = {};
  try { d = typeof sub.description === 'string' ? JSON.parse(sub.description || '{}') : (sub.description || {}); } catch (_) { d = {}; }
  const v = String((d && d.videoUrl) || '').trim();
  return /^https?:\/\//i.test(v) ? v : '';
}

async function enqueueForEditorial(db, ed) {
  try {
    if (!ed || !ed.id || !ed.source_submission_id) return { queued: false, reason: 'no_submission' };
    const { data: sub } = await db.from('submissions').select('id, description').eq('id', ed.source_submission_id).maybeSingle();
    const url = videoUrlOf(sub);
    if (!url) return { queued: false, reason: 'no_video' };
    const nb = ed.scheduled_publish_at && Date.parse(ed.scheduled_publish_at) > Date.now() ? ed.scheduled_publish_at : null;
    const { error } = await db.from('film_jobs').insert({ editorial_id: ed.id, submission_id: ed.source_submission_id, source_url: url, not_before: nb });
    if (error) {
      if (error.code === '23505') return { queued: false, reason: 'exists' };   // 다시 발행해도 한 번만
      console.warn('[film-jobs] 대기열 넣기 실패:', error.message);
      return { queued: false, reason: 'insert_failed' };
    }
    console.log('[film-jobs] 대기열 추가:', ed.title, nb ? '(예약 ' + nb + ' 이후)' : '');
    return { queued: true };
  } catch (e) {
    console.warn('[film-jobs] enqueue 오류:', e && e.message);
    return { queued: false, reason: 'error' };
  }
}

function creditLines(credits) {
  const out = [];
  (Array.isArray(credits) ? credits : []).forEach((c) => {
    if (!c) return;
    const roles = (Array.isArray(c.roles) ? c.roles : [c.role]).filter(Boolean).join(', ');
    const name = String(c.name || '').trim();
    const ig = String(c.instagram || '').trim().replace(/\s+/g, '');
    if (!name && !ig) return;
    const handle = ig ? (ig.startsWith('@') ? ig : '@' + ig) : '';
    out.push((roles ? roles + ': ' : '') + (name || handle) + (name && handle ? ' (' + handle + ')' : ''));
  });
  return out;
}

function plain(s) {
  // 태그 지우기는 공용 규칙(api/_lib/stripHtml.js)을 쓴다. 손으로 쓴 /<[^>]*>/ 는 'a < b' 같은 글을 같이 지운다.
  const { stripHtml } = require('./stripHtml');
  return String(stripHtml(String(s || ''), '\n') || '').replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, '‹').replace(/&gt;/g, '›').replace(/&amp;/g, '&').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}

function youtubeMeta(ed) {
  const title = String(ed.title || 'Untitled').replace(/[<>]/g, '').trim();
  const fullTitle = (title + ' | PAP Magazine Fashion Film').slice(0, 100);
  const about = plain(ed.description_en || ed.description).slice(0, 1500);
  const credits = creditLines(ed.credits);
  const link = SITE + '/en/editorial/' + encodeURIComponent(ed.slug || ed.id);
  const parts = [];
  parts.push(title.toUpperCase() + ', a fashion film for PAP Magazine.');
  if (about) parts.push(about);
  if (credits.length) parts.push('CREDITS\n' + credits.join('\n'));
  parts.push('See the full editorial: ' + link);
  parts.push('PAP Magazine. Fashion, beauty, art and culture.\nhttps://www.pap-magazine.com\nInstagram: @pap_magazine');
  parts.push('#PAPMagazine #FashionFilm #Editorial');
  const description = parts.join('\n\n').replace(/[<>]/g, '').slice(0, 4900);
  const tags = ['PAP Magazine', 'fashion film', 'editorial', title].concat(
    creditLines(ed.credits).slice(0, 8).map((l) => l.replace(/^[^:]*:\s*/, '').replace(/\s*\(.*\)$/, ''))
  ).filter(Boolean).slice(0, 15);
  return { title: fullTitle, description, tags, categoryId: '24', defaultLanguage: 'en' };
}

function filmRow(ed, videoId, slug) {
  const genre = (Array.isArray(ed.tags) ? ed.tags : []).map((t) => String(t).toLowerCase());
  const cats = genre.includes('beauty') ? ['Beauty', 'Editorial'] : ['Fashion', 'Editorial'];
  return {
    title: String(ed.title || 'Untitled').slice(0, 200),
    slug: slug || null,
    youtube_id: videoId,
    thumbnail_url: 'https://i.ytimg.com/vi/' + videoId + '/hqdefault.jpg',
    published_date: new Date().toISOString().slice(0, 10),
    categories: cats,
    tags: [String(ed.title || '').slice(0, 60), 'fashion film'].filter(Boolean),
    credits: Array.isArray(ed.credits) ? ed.credits : [],
    status: 'published',
    related_editorial_id: ed.id,
    description: ed.description || null,
    description_en: ed.description_en || null,
    created_by: null,
    updated_by: null,
  };
}

module.exports = { enqueueForEditorial, youtubeMeta, filmRow, creditLines, videoUrlOf };
