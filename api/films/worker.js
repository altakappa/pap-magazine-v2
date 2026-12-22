/**
 * /api/films/worker — 서브미션 패션 필름 처리 창구 (2026-12-22)
 *
 * 맥미니 tools/pap-film-worker.sh 가 10분마다 부른다. 무거운 일(내려받기 · 로고 겹치기 · 업로드)은 전부 맥미니가 한다.
 * 서버는 세 가지만 한다:
 *   ① 일감 나눠 주기(next) — 제출자 링크를 바로 받을 수 있는 주소로 풀어서 준다(api/_lib/filmLink.js)
 *   ② 유튜브 업로드 세션 만들기(session) — 유튜브 열쇠는 서버 밖으로 안 나간다. 맥미니는 이 한 번짜리 주소에 파일만 민다.
 *   ③ 끝 처리(done) — films 에 바로 공개 등록(화보와 연결) + 텔레그램 알림
 *
 * 인증
 *   맥미니: Authorization: Bearer <FILM_WORKER_SECRET>   (설치 파일이 만든 값을 도메니코가 Vercel 에 넣는다)
 *   관리자: 로그인 세션 — action=status(목록) · enqueue(이미 발행된 화보를 손으로 넣기) · retry(실패한 것 다시)
 *
 * 실패
 *   링크를 풀 수 없으면(비밀번호·만료·지원 안 하는 사이트) status=manual + 텔레그램 → 사람이 받는다.
 *   맥미니 처리 실패는 3번까지 다시 시도하고, 그 뒤엔 failed + 텔레그램.
 */
'use strict';

const { supabaseAdmin } = require('../_lib/supabase');
const { handleCors } = require('../_lib/cors');
const { bearerOk } = require('../_lib/secretCompare');
const { requireAdmin } = require('../_lib/auth');
const { resolve } = require('../_lib/filmLink');
const { youtubeMeta, filmRow, enqueueForEditorial } = require('../_lib/filmJobs');

const MAX_ATTEMPTS = 3;
const STALE_MS = 3 * 3600 * 1000;   // 맥미니가 가져가고 3시간 넘게 소식이 없으면 다시 내준다
const UPLOAD_URL = 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status';

function tg(text) {
  try { return require('../_lib/telegram').sendTextToTelegramSafe(text); } catch (_) { return null; }
}

async function patch(id, fields) {
  return supabaseAdmin.from('film_jobs').update(Object.assign({ updated_at: new Date().toISOString() }, fields)).eq('id', id);
}

async function loadEditorial(id) {
  const { data } = await supabaseAdmin.from('editorials')
    .select('id, title, slug, status, description, description_en, credits, tags, scheduled_publish_at, source_submission_id')
    .eq('id', id).maybeSingle();
  return data || null;
}

/** 다음 일감. 링크를 못 푸는 건 manual 로 돌리고 다음 것을 본다(한 번에 최대 5개). */
async function next(worker) {
  const now = new Date();
  const { data: rows, error } = await supabaseAdmin.from('film_jobs')
    .select('*')
    .in('status', ['queued', 'claimed', 'uploading'])
    .order('created_at', { ascending: true })
    .limit(20);
  if (error) throw error;
  const ready = (rows || []).filter((j) => {
    if (j.not_before && Date.parse(j.not_before) > now.getTime()) return false;
    if (j.status === 'queued') return true;
    return j.attempts < MAX_ATTEMPTS && (!j.claimed_at || now.getTime() - Date.parse(j.claimed_at) > STALE_MS);
  }).slice(0, 5);
  for (const j of ready) {
    const ed = await loadEditorial(j.editorial_id);
    if (!ed || ed.status !== 'published') {
      await patch(j.id, { status: 'manual', last_error: '화보가 공개 상태가 아님 (' + (ed ? ed.status : '없음') + ')' });
      continue;
    }
    const r = await resolve(j.source_url);
    if (!r.ok) {
      await patch(j.id, { status: 'manual', last_error: r.reason, stage: 'resolve' });
      await tg('🎬 패션 필름 자동 처리 불가 — 손으로 받아야 합니다\n' + ed.title + '\n사유: ' + r.reason + '\n링크: ' + j.source_url);
      continue;
    }
    // 낙관적 잠금: 그 사이 다른 실행이 가져갔으면 건너뛴다
    const { data: got } = await supabaseAdmin.from('film_jobs')
      .update({ status: 'claimed', claimed_at: now.toISOString(), worker: String(worker || 'mac').slice(0, 60), attempts: (j.attempts || 0) + 1, stage: 'download', last_error: null, updated_at: now.toISOString() })
      .eq('id', j.id).eq('status', j.status).select('id');
    if (!got || !got.length) continue;
    return { id: j.id, title: ed.title, slug: ed.slug, url: r.url, provider: r.provider, name: r.name || null, bytes: r.bytes || null, attempt: (j.attempts || 0) + 1 };
  }
  return null;
}

async function session(id, bytes) {
  const { data: j } = await supabaseAdmin.from('film_jobs').select('*').eq('id', id).maybeSingle();
  if (!j) return { code: 404, body: { error: 'job not found' } };
  if (j.status !== 'claimed' && j.status !== 'uploading') return { code: 409, body: { error: 'job not claimed', status: j.status } };
  const n = Number(bytes);
  if (!Number.isFinite(n) || n < 100000) return { code: 400, body: { error: 'bytes required' } };
  const ed = await loadEditorial(j.editorial_id);
  if (!ed) return { code: 404, body: { error: 'editorial not found' } };
  const m = youtubeMeta(ed);
  const { getAccessToken } = require('../_lib/youtube');
  const token = await getAccessToken();
  const init = await fetch(UPLOAD_URL, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': 'video/mp4',
      'X-Upload-Content-Length': String(n),
    },
    body: JSON.stringify({
      snippet: { title: m.title, description: m.description, tags: m.tags, categoryId: m.categoryId, defaultLanguage: m.defaultLanguage, defaultAudioLanguage: 'zxx' },
      status: { privacyStatus: 'public', selfDeclaredMadeForKids: false },
    }),
    signal: AbortSignal.timeout(20000),
  });
  if (!init.ok) {
    const t = (await init.text().catch(() => '')).slice(0, 300);
    await patch(id, { last_error: 'upload session ' + init.status + ': ' + t, stage: 'session' });
    return { code: 502, body: { error: 'session failed', status: init.status } };
  }
  const loc = init.headers.get('location');
  if (!loc) return { code: 502, body: { error: 'no session location' } };
  await patch(id, { status: 'uploading', stage: 'upload', bytes: n });
  return { code: 200, body: { session_url: loc } };
}

async function done(id, videoId) {
  if (!/^[A-Za-z0-9_-]{11}$/.test(String(videoId || ''))) return { code: 400, body: { error: 'youtube_id required' } };
  const { data: j } = await supabaseAdmin.from('film_jobs').select('*').eq('id', id).maybeSingle();
  if (!j) return { code: 404, body: { error: 'job not found' } };
  if (j.status === 'done' && j.film_id) return { code: 200, body: { ok: true, film_id: j.film_id, already: true } };
  const ed = await loadEditorial(j.editorial_id);
  if (!ed) return { code: 404, body: { error: 'editorial not found' } };

  // 같은 영상이 이미 필름에 있으면(youtube-sync 가 먼저 주웠을 때) 그 행을 이 화보에 붙이고 공개한다
  const { data: exist } = await supabaseAdmin.from('films').select('id').eq('youtube_id', videoId).maybeSingle();
  let filmId = exist && exist.id;
  if (filmId) {
    await supabaseAdmin.from('films').update({ status: 'published', related_editorial_id: ed.id, credits: Array.isArray(ed.credits) ? ed.credits : [], updated_at: new Date().toISOString() }).eq('id', filmId);
  } else {
    let slug = null;
    try {
      const { generateAsciiSlug, ensureUniqueSlug } = require('../_lib/slug');
      const base = (generateAsciiSlug(ed.title || '') || 'film') + '-fashion-film';
      slug = await ensureUniqueSlug(supabaseAdmin, 'films', base);
    } catch (_) { /* slug 는 나중에 백필 가능 */ }
    const { data: ins, error } = await supabaseAdmin.from('films').insert(filmRow(ed, videoId, slug)).select('id, slug').single();
    if (error) {
      await patch(id, { last_error: 'films insert: ' + error.message, stage: 'film', youtube_id: videoId });
      await tg('🎬 유튜브는 올라갔는데 필름 페이지 등록 실패\n' + ed.title + '\nhttps://youtu.be/' + videoId + '\n' + error.message);
      return { code: 500, body: { error: 'film insert failed' } };
    }
    filmId = ins.id;
  }
  await patch(id, { status: 'done', stage: 'done', youtube_id: videoId, film_id: filmId, last_error: null });
  const { data: f } = await supabaseAdmin.from('films').select('slug').eq('id', filmId).maybeSingle();
  await tg('🎬 패션 필름 공개 완료\n' + ed.title + '\n유튜브: https://youtu.be/' + videoId
    + '\n필름 페이지: https://www.pap-magazine.com/film/' + encodeURIComponent((f && f.slug) || filmId));
  return { code: 200, body: { ok: true, film_id: filmId } };
}

async function fail(id, stage, msg) {
  const { data: j } = await supabaseAdmin.from('film_jobs').select('*').eq('id', id).maybeSingle();
  if (!j) return { code: 404, body: { error: 'job not found' } };
  const final = (j.attempts || 0) >= MAX_ATTEMPTS;
  const err = String(msg || 'unknown').slice(0, 500);
  await patch(id, { status: final ? 'failed' : 'queued', stage: String(stage || '').slice(0, 40), last_error: err, claimed_at: null });
  if (final) {
    const ed = await loadEditorial(j.editorial_id);
    await tg('🎬 패션 필름 처리 ' + MAX_ATTEMPTS + '번 실패 — 확인 필요\n' + ((ed && ed.title) || j.editorial_id) + '\n단계: ' + stage + '\n오류: ' + err);
  }
  return { code: 200, body: { ok: true, final } };
}

module.exports = async function handler(req, res) {
  if (handleCors(req, res)) return;
  const action = String((req.query && req.query.action) || '').trim();
  const body = (req.body && typeof req.body === 'object') ? req.body : {};
  const isWorker = bearerOk(req.headers.authorization, process.env.FILM_WORKER_SECRET);

  try {
    if (['next', 'session', 'done', 'fail', 'progress'].includes(action)) {
      if (!isWorker) return res.status(401).json({ error: 'unauthorized' });
      if (action === 'next') {
        const job = await next(req.query.worker || body.worker);
        return res.status(200).json({ job });
      }
      const id = String(body.id || req.query.id || '');
      if (!/^[0-9a-f-]{36}$/i.test(id)) return res.status(400).json({ error: 'id required' });
      if (action === 'progress') { await patch(id, { stage: String(body.stage || '').slice(0, 40) }); return res.status(200).json({ ok: true }); }
      const r = action === 'session' ? await session(id, body.bytes)
        : action === 'done' ? await done(id, body.youtube_id)
          : await fail(id, body.stage, body.error);
      return res.status(r.code).json(r.body);
    }

    // ── 관리자 ──
    const u = await requireAdmin(req, res);
    if (!u) return;
    if (action === 'enqueue') {
      const eid = String(body.editorial_id || req.query.editorial_id || '');
      const { data: ed } = await supabaseAdmin.from('editorials').select('id, title, status, source_submission_id, scheduled_publish_at').eq('id', eid).maybeSingle();
      if (!ed) return res.status(404).json({ error: 'editorial not found' });
      if (ed.status !== 'published') return res.status(409).json({ error: 'editorial not published' });
      return res.status(200).json(await enqueueForEditorial(supabaseAdmin, ed));
    }
    if (action === 'retry') {
      const id = String(body.id || req.query.id || '');
      await patch(id, { status: 'queued', attempts: 0, claimed_at: null, last_error: null });
      return res.status(200).json({ ok: true });
    }
    const { data } = await supabaseAdmin.from('film_jobs').select('*').order('created_at', { ascending: false }).limit(50);
    return res.status(200).json({ jobs: data || [] });
  } catch (e) {
    console.error('[films/worker]', action, e && e.message);
    return res.status(500).json({ error: 'internal' });
  }
};
