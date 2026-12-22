/**
 * 서브미션 영상 링크 → 맥미니가 curl 로 바로 받을 수 있는 주소 (2026-12-22)
 *
 * 왜 서버에서 푸나:
 *   Swisstransfer · WeTransfer 링크는 파일이 아니라 '다운로드 버튼이 있는 웹페이지'다.
 *   맥미니 쪽은 bash + curl 뿐이라 JSON 을 다루기 어렵고, 고칠 일이 생기면 여기(테스트 있음)서 고치는 게 싸다.
 *   받는 주소는 보통 몇 분~몇 시간 뒤 만료되므로 맥미니가 일감을 가져가는 순간(action=next)에 푼다.
 *
 * 돌려주는 것: { ok:true, url, provider, name?, bytes? }  또는  { ok:false, provider, reason }
 *   ok:false 는 '사람이 손으로 받아야 함'(manual) 이다. 비공개 링크·비밀번호·지원 안 하는 사이트 등.
 */
'use strict';

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36';
const VIDEO_RE = /\.(mp4|mov|m4v|mxf|avi|mkv|webm|prores)$/i;

function provider(u) {
  const h = u.hostname.replace(/^www\./, '').toLowerCase();
  if (/(^|\.)dropbox\.com$|(^|\.)dropboxusercontent\.com$/.test(h)) return 'dropbox';
  if (h === 'drive.google.com' || h === 'drive.usercontent.google.com' || h === 'docs.google.com') return 'gdrive';
  if (h === 'swisstransfer.com') return 'swisstransfer';
  if (h === 'wetransfer.com' || h === 'we.tl' || /\.wetransfer\.com$/.test(h)) return 'wetransfer';
  if (/youtube\.com$|youtu\.be$|vimeo\.com$/.test(h)) return 'stream';
  if (VIDEO_RE.test(u.pathname)) return 'direct';
  return 'unknown';
}

function dropbox(u) {
  const x = new URL(u.toString());
  x.searchParams.delete('dl');
  x.searchParams.set('dl', '1');
  return { ok: true, provider: 'dropbox', url: x.toString() };
}

function gdrive(u) {
  let id = '';
  const m = u.pathname.match(/\/file\/d\/([A-Za-z0-9_-]{10,})/);
  if (m) id = m[1];
  if (!id) id = u.searchParams.get('id') || '';
  if (!/^[A-Za-z0-9_-]{10,}$/.test(id)) return { ok: false, provider: 'gdrive', reason: '구글 드라이브 파일 링크가 아님(폴더 링크는 지원 안 함)' };
  // confirm=t — 큰 파일의 '바이러스 검사 못 함' 확인 화면을 건너뛴다
  return { ok: true, provider: 'gdrive', url: 'https://drive.usercontent.google.com/download?id=' + id + '&export=download&confirm=t' };
}

function pickVideo(files) {
  const list = (files || []).filter(Boolean);
  const vids = list.filter((f) => VIDEO_RE.test(String(f.name || '')));
  const pool = vids.length ? vids : list;
  return pool.slice().sort((a, b) => (b.bytes || 0) - (a.bytes || 0))[0] || null;
}

async function swisstransfer(u, fetchImpl) {
  const m = u.pathname.match(/\/d\/([0-9a-f-]{36})/i);
  if (!m) return { ok: false, provider: 'swisstransfer', reason: 'Swisstransfer 링크 모양이 아님' };
  const link = m[1];
  const r = await fetchImpl('https://www.swisstransfer.com/api/links/' + link, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
  if (r.status === 401 || r.status === 403) return { ok: false, provider: 'swisstransfer', reason: '비밀번호가 걸린 링크' };
  if (r.status === 404) return { ok: false, provider: 'swisstransfer', reason: '링크가 만료됐거나 없음' };
  const j = await r.json().catch(() => null);
  const d = (j && (j.data || j)) || {};
  const c = d.container || {};
  const host = d.downloadHost || c.downloadHost || '';
  const files = (c.files || d.files || []).map((f) => ({ id: f.UUID || f.uuid || f.id, name: f.fileName || f.name, bytes: Number(f.fileSizeInBytes || f.receivedSizeInBytes || f.size || 0) }));
  const f = pickVideo(files);
  if (!r.ok || !host || !f || !f.id) return { ok: false, provider: 'swisstransfer', reason: 'Swisstransfer 응답 해석 실패 (HTTP ' + r.status + ')' };
  return { ok: true, provider: 'swisstransfer', url: 'https://' + String(host).replace(/^https?:\/\//, '') + '/api/download/' + link + '/' + f.id, name: f.name, bytes: f.bytes };
}

async function wetransfer(u, fetchImpl) {
  let full = u;
  if (u.hostname === 'we.tl') {
    const r0 = await fetchImpl(u.toString(), { redirect: 'manual', headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15000) });
    const loc = r0.headers && r0.headers.get && r0.headers.get('location');
    if (!loc) return { ok: false, provider: 'wetransfer', reason: '짧은 링크를 풀지 못함' };
    full = new URL(loc, u);
  }
  // /downloads/<transfer_id>/<security_hash>  또는  /downloads/<transfer_id>/<recipient_id>/<security_hash>
  const parts = full.pathname.split('/').filter(Boolean);
  const i = parts.indexOf('downloads');
  if (i < 0 || parts.length < i + 3) return { ok: false, provider: 'wetransfer', reason: 'WeTransfer 링크 모양이 아님' };
  const transferId = parts[i + 1];
  const hash = parts[parts.length - 1];
  const recipient = parts.length === i + 4 ? parts[i + 2] : undefined;
  const body = { security_hash: hash, intent: 'entire_transfer' };
  if (recipient) body.recipient_id = recipient;
  const r = await fetchImpl('https://wetransfer.com/api/v4/transfers/' + transferId + '/download', {
    method: 'POST',
    headers: { 'User-Agent': UA, 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j || !j.direct_link) return { ok: false, provider: 'wetransfer', reason: (j && (j.message || j.error)) || ('WeTransfer 응답 실패 HTTP ' + r.status + ' — 만료됐을 수 있음') };
  return { ok: true, provider: 'wetransfer', url: j.direct_link };
}

async function resolve(raw, fetchImpl) {
  const f = fetchImpl || fetch;
  let u;
  try { u = new URL(String(raw || '').trim()); } catch (_) { return { ok: false, provider: 'invalid', reason: '링크가 아님' }; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return { ok: false, provider: 'invalid', reason: '링크가 아님' };
  const p = provider(u);
  try {
    if (p === 'dropbox') return dropbox(u);
    if (p === 'gdrive') return gdrive(u);
    if (p === 'swisstransfer') return await swisstransfer(u, f);
    if (p === 'wetransfer') return await wetransfer(u, f);
    if (p === 'direct') return { ok: true, provider: 'direct', url: u.toString() };
    if (p === 'stream') return { ok: false, provider: 'stream', reason: '유튜브·비메오 재생 링크는 원본 파일이 아님 — 원본 다운로드 링크 필요' };
    return { ok: false, provider: 'unknown', reason: '지원하지 않는 사이트 (' + u.hostname + ')' };
  } catch (e) {
    return { ok: false, provider: p, reason: '링크 풀기 실패: ' + String((e && e.message) || e).slice(0, 200) };
  }
}

module.exports = { resolve, provider, pickVideo, VIDEO_RE };
