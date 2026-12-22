/**
 * 서브미션 패션 필름 → PAP 로고 · 유튜브 · 필름 페이지 (2026-12-22)
 *
 * 도메니코: "에디토리얼 발행을 누르면 너가 비디오를 다운받아서 비디오의 가장 앞에 PAP 로고를 2초간 떴다가 사라지게
 *           삽입하고 유튜브에 크레딧과 설명과 함께 올린다음에 다시 그걸 미러링해서 웹사이트 필름페이지에 올려주면돼"
 *   선택: 처리 = 맥미니, 로고 = 영상 위 겹치기, 공개 = 바로 공개
 * 지키는 것:
 *   1. 링크 풀기(filmLink) — Dropbox·Drive·Swisstransfer·WeTransfer, 안 되는 건 사람에게(manual)
 *   2. 유튜브 설명에 크레딧과 화보 링크, 대시 문자 없음 / 필름 행은 바로 공개 + 화보와 연결
 *   3. 발행 순간 대기열에 한 번만, 예약 발행이면 공개 시각 이후
 *   4. 서버 창구: 맥미니 비밀값 없으면 401, 유튜브 열쇠는 밖으로 안 나간다(세션 주소만)
 *   5. 맥미니 스크립트: 처음 2초 로고(0.4초 나타남, 1.6초부터 사라짐), 이미 올린 영상은 다시 안 올림
 *   6. 새 크론 없음(크론 예산), 설치 파일은 비밀값을 화면에 안 띄운다
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const Module = require('module');
const ROOT = path.join(__dirname, '..');
const R = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
function t(n, c, d) { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n); if (d) console.log('     ', d); } }

(async () => {
  console.log('\n=== 1. 링크 풀기 ===');
  const L = require('../api/_lib/filmLink');
  let r = await L.resolve('https://www.dropbox.com/scl/fi/abc/film.mp4?rlkey=xyz&dl=0');
  t('Dropbox → dl=1', r.ok && /dl=1$/.test(r.url) && /rlkey=xyz/.test(r.url), JSON.stringify(r));
  r = await L.resolve('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQ/view?usp=sharing');
  t('구글 드라이브 파일 → 직접 받기 주소(confirm=t)', r.ok && r.url === 'https://drive.usercontent.google.com/download?id=1AbCdEfGhIjKlMnOpQ&export=download&confirm=t');
  r = await L.resolve('https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQ');
  t('구글 드라이브 폴더 → 사람에게', !r.ok);
  r = await L.resolve('https://vimeo.com/12345');
  t('비메오·유튜브 재생 링크 → 사람에게', !r.ok && r.provider === 'stream');
  r = await L.resolve('javascript:alert(1)');
  t('링크가 아니면 거절', !r.ok);
  const stFetch = async (url) => ({ ok: true, status: 200, json: async () => ({ data: { downloadHost: 'dl-7.swisstransfer.com', container: { files: [
    { UUID: 'f-small', fileName: 'notes.pdf', fileSizeInBytes: 10 },
    { UUID: 'f-film', fileName: 'THE CARRIER.mov', fileSizeInBytes: 900000000 },
    { UUID: 'f-teaser', fileName: 'teaser.mp4', fileSizeInBytes: 5000000 } ] } } }) });
  r = await L.resolve('https://www.swisstransfer.com/d/0b6f2c1e-1111-4222-8333-944455556666', stFetch);
  t('Swisstransfer → 가장 큰 영상 파일 주소', r.ok && r.url === 'https://dl-7.swisstransfer.com/api/download/0b6f2c1e-1111-4222-8333-944455556666/f-film' && r.name === 'THE CARRIER.mov', JSON.stringify(r));
  r = await L.resolve('https://www.swisstransfer.com/d/0b6f2c1e-1111-4222-8333-944455556666', async () => ({ ok: false, status: 401, json: async () => ({}) }));
  t('Swisstransfer 비밀번호 링크 → 사람에게', !r.ok && /비밀번호/.test(r.reason));
  let wtBody = null;
  const wtFetch = async (url, o) => {
    if (/we\.tl/.test(url)) return { status: 301, headers: { get: (k) => (k === 'location' ? 'https://wetransfer.com/downloads/tid123/hash456' : null) } };
    wtBody = { url, body: JSON.parse(o.body) };
    return { ok: true, status: 200, json: async () => ({ direct_link: 'https://download.wetransfer.com/x.zip' }) };
  };
  r = await L.resolve('https://we.tl/t-AbC', wtFetch);
  t('WeTransfer 짧은 링크 → 풀고 direct_link', r.ok && r.url === 'https://download.wetransfer.com/x.zip' && /transfers\/tid123\/download$/.test(wtBody.url) && wtBody.body.security_hash === 'hash456', JSON.stringify({ r, wtBody }));

  console.log('\n=== 2. 유튜브 설명 · 필름 행 ===');
  const F = require('../api/_lib/filmJobs');
  const ed = { id: 'ed-1', title: 'The carrier', slug: 'the-carrier', description: '<p>A film about weight.</p>', tags: ['Fashion'],
    credits: [{ name: 'Yufan Feng', roles: ['Photographer', 'Director'], instagram: 'yufan' }, { name: 'Ann Lee', roles: ['Model'], instagram: '@ann.lee' }] };
  const m = F.youtubeMeta(ed);
  t('제목: 화보 제목 + PAP Magazine Fashion Film (100자 이하)', m.title === 'The carrier | PAP Magazine Fashion Film' && m.title.length <= 100);
  t('설명에 크레딧(역할: 이름 (@아이디))', /CREDITS\nPhotographer, Director: Yufan Feng \(@yufan\)\nModel: Ann Lee \(@ann\.lee\)/.test(m.description), m.description);
  t('설명에 화보 링크', m.description.includes('https://www.pap-magazine.com/en/editorial/the-carrier'));
  t('설명에 대시 문자(—, –) 없음 (도메니코 글쓰기 규칙)', !/[—–]/.test(m.description + m.title));
  t('HTML 태그는 지운다', !/<p>/.test(m.description));
  const row = F.filmRow(ed, 'AbCdEfGhIjK', 'the-carrier-fashion-film');
  t('필름 행: 바로 공개 + 화보와 연결 + 크레딧 복사', row.status === 'published' && row.related_editorial_id === 'ed-1' && row.youtube_id === 'AbCdEfGhIjK' && row.credits.length === 2 && row.categories.includes('Editorial'));
  t('videoUrlOf: 서브미션 description.videoUrl 만, http(s) 만', F.videoUrlOf({ description: JSON.stringify({ videoUrl: ' https://we.tl/x ' }) }) === 'https://we.tl/x' && F.videoUrlOf({ description: '{"videoUrl":"ftp://x"}' }) === '' && F.videoUrlOf(null) === '');

  console.log('\n=== 3. 발행 순간 대기열 ===');
  const inserted = [];
  const fakeDb = (sub, insErr) => ({ from: (tbl) => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: sub }) }) }),
    insert: async (rowx) => { if (insErr) return { error: insErr }; inserted.push({ tbl, row: rowx }); return { error: null }; },
  }) });
  const warn = console.warn; const log = console.log; console.warn = () => {}; console.log = () => {};
  const a1 = await F.enqueueForEditorial(fakeDb({ id: 's1', description: '{}' }), { id: 'e1', source_submission_id: 's1' });
  const a2 = await F.enqueueForEditorial(fakeDb(null), { id: 'e2' });
  const future = new Date(Date.now() + 86400000).toISOString();
  const a3 = await F.enqueueForEditorial(fakeDb({ id: 's3', description: JSON.stringify({ videoUrl: 'https://we.tl/abc' }) }), { id: 'e3', title: 'X', source_submission_id: 's3', scheduled_publish_at: future });
  const a4 = await F.enqueueForEditorial(fakeDb({ id: 's4', description: JSON.stringify({ videoUrl: 'https://we.tl/abc' }) }, { code: '23505', message: 'dup' }), { id: 'e4', source_submission_id: 's4' });
  console.warn = warn; console.log = log;
  t('영상 링크 없으면 넣지 않는다', !a1.queued && a1.reason === 'no_video');
  t('서브미션에서 온 화보가 아니면 넣지 않는다', !a2.queued);
  t('영상 링크 있으면 film_jobs 에 한 줄, 예약 발행이면 not_before = 예약 시각', a3.queued && inserted.length === 1 && inserted[0].tbl === 'film_jobs' && inserted[0].row.not_before === future && inserted[0].row.source_url === 'https://we.tl/abc');
  t('다시 발행해도 한 번만 (unique 충돌은 exists)', !a4.queued && a4.reason === 'exists');
  const idj = R('api/editorials/[id].js');
  t('에디토리얼 PUT: 처음 공개될 때 텔레그램 다음에 대기열에 넣는다 (실패해도 발행 계속)',
    /if \(becomingPublished\) \{[\s\S]{0,400}await dispatchTelegramEditorial\(data\);[\s\S]{0,400}await sendEditorialLiveMail\([^\n]*\n[\s\S]{0,600}try \{ await require\('\.\.\/_lib\/filmJobs'\)\.enqueueForEditorial\(supabaseAdmin, data\); \}\s*catch/.test(idj));

  console.log('\n=== 4. 서버 창구 ===');
  const stubs = {
    '../_lib/supabase': { supabaseAdmin: { from: () => { throw new Error('db should not be touched'); } } },
    '../_lib/cors': { handleCors: () => false },
    '../_lib/auth': { requireAdmin: async (req, res) => { res.status(401).json({ error: 'admin' }); return null; } },
  };
  const orig = Module.prototype.require;
  Module.prototype.require = function (n) { if (Object.prototype.hasOwnProperty.call(stubs, n)) return stubs[n]; return orig.apply(this, arguments); };
  delete require.cache[require.resolve('../api/films/worker.js')];
  const handler = require('../api/films/worker.js');
  Module.prototype.require = orig;
  const mk = () => { const o = { code: 0, body: null, status(c) { o.code = c; return o; }, json(b) { o.body = b; return o; }, setHeader() {} }; return o; };
  process.env.FILM_WORKER_SECRET = 'sek-123';
  let res = mk(); await handler({ method: 'GET', query: { action: 'next' }, headers: {} }, res);
  t('비밀값 없이 next → 401 (DB 안 건드림)', res.code === 401);
  res = mk(); await handler({ method: 'GET', query: { action: 'next' }, headers: { authorization: 'Bearer wrong' } }, res);
  t('틀린 비밀값 → 401', res.code === 401);
  res = mk(); await handler({ method: 'GET', query: {}, headers: { authorization: 'Bearer sek-123' } }, res);
  t('관리자 목록은 맥미니 비밀값으로 못 본다', res.code === 401 && res.body && res.body.error === 'admin');
  const ws = R('api/films/worker.js');
  t('유튜브 세션은 public, 맥미니에는 session_url 만 준다(열쇠 안 줌)', /privacyStatus: 'public'/.test(ws) && /body: \{ session_url: loc \}/.test(ws) && !/access_token|token: token/.test(ws.replace(/getAccessToken/g, '')));
  t('링크 못 풀면 manual + 텔레그램', /status: 'manual', last_error: r\.reason/.test(ws) && /손으로 받아야/.test(ws));
  t('3번 실패하면 failed + 텔레그램, 그 전엔 다시 queued', /final \? 'failed' : 'queued'/.test(ws) && /MAX_ATTEMPTS = 3/.test(ws));
  t('공개 안 된 화보는 처리 안 함', /ed\.status !== 'published'/.test(ws));
  t('예약 시각 전에는 안 내준다', /j\.not_before && Date\.parse\(j\.not_before\) > now\.getTime\(\)/.test(ws));
  const vj = JSON.parse(R('vercel.json'));
  t('vercel.json: 창구 함수 등록, 새 크론 없음', vj.functions['api/films/worker.js'] && !(vj.crons || []).some((c) => /films/.test(c.path)));

  console.log('\n=== 5. 맥미니 스크립트 ===');
  const sh = R('tools/pap-film-worker.sh');
  let syntaxOk = true; try { execFileSync('bash', ['-n', path.join(ROOT, 'tools/pap-film-worker.sh')]); } catch (_) { syntaxOk = false; }
  t('bash 문법 통과', syntaxOk);
  t('로고: 0.4초 나타남, 1.6초부터 0.4초 사라짐, 2초 뒤 본 영상 그대로', /-loop 1 -t 2 -i "\$LOGO"/.test(sh) && /fade=t=in:st=0:d=0\.4:alpha=1,fade=t=out:st=1\.6:d=0\.4:alpha=1/.test(sh) && /overlay=\(W-w\)\/2:\(H-h\)\/2:eof_action=pass/.test(sh));
  t('로고는 사이트의 흰 PAP 로고', /pap-logo-white\.png/.test(sh) && fs.existsSync(path.join(ROOT, 'frontend/pap-logo-white.png')));
  t('소리는 살린다(있으면), 화질 CRF 17', /-map '0:a\?'/.test(sh) && /CRF="\$\{PAP_FILM_CRF:-17\}"/.test(sh));
  t('한 번에 하나(잠금)', /mkdir "\$LOCK"/.test(sh));
  t('이미 올린 영상 번호가 있으면 다시 안 올린다(중복 업로드 방지)', /echo "\$VID" > "\$D\/youtube_id"/.test(sh) && /if \[ -s "\$D\/youtube_id" \]/.test(sh));
  t('업로드가 끊기면 받은 데까지 묻고 이어서', /Content-Range: bytes \*\/\$BYTES/.test(sh));
  const inst = R('tools/pap-film-worker-install.sh');
  t('설치 파일: 비밀값은 클립보드로만(화면 출력 없음), 10분 주기', /pbcopy/.test(inst) && !/echo "\$\(grep '\^FILM_WORKER_SECRET/.test(inst) && /<integer>600<\/integer>/.test(inst) && /openssl rand -hex 32/.test(inst));

  console.log(`\npassed: ${pass}   failed: ${fail}`);
  if (fail) process.exit(1);
  console.log('✅ film-pipeline passed');
})().catch((e) => { console.error(e); process.exit(1); });
