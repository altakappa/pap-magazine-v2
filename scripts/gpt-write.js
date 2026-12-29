#!/usr/bin/env node
/**
 * ChatGPT 에게 글을 맡긴다 (2026-12-29, 도메니코 "웹사이트 보도자료 기사는 챗지피티가 써줘").
 *
 * 쓰는 법 (저장소 폴더에서):
 *   node scripts/gpt-write.js --system <지시문 파일> --user <재료 파일> --out <받을 파일> [--max-tokens 6000]
 *
 * 하는 일: 두 파일을 읽어 https://www.pap-magazine.com/api/admin/gpt-write 로 보내고,
 * ChatGPT 가 쓴 글을 --out 파일에 적는다. 화면에는 한 줄 요약만 찍는다.
 * .env.local 의 SUPABASE_SERVICE_ROLE_KEY 를 읽어 인증에만 쓴다. 값은 어디에도 찍지 않는다.
 *
 * 끝나는 값: 0 = ChatGPT 가 썼다. 2 = 못 썼다(이유를 한 줄 찍는다). 호출한 쪽은 2 일 때 스스로 글을 쓰지 말고
 * 저장소 CLAUDE.md 「보도자료 기사 글은 ChatGPT 가 쓴다」 의 실패 규칙을 따른다.
 */
'use strict';
const fs = require('fs');
const path = require('path');

function arg(name) { const i = process.argv.indexOf('--' + name); return i > -1 ? process.argv[i + 1] : ''; }
function fail(msg) { console.log('gpt-write: 실패 · ' + msg); process.exit(2); }

(async () => {
  const sysFile = arg('system'), userFile = arg('user'), outFile = arg('out');
  if (!userFile || !outFile) fail('--user 와 --out 은 꼭 있어야 한다');
  let key = '';
  try {
    const env = fs.readFileSync(path.join(__dirname, '..', '.env.local'), 'utf8');
    const m = env.match(/^SUPABASE_SERVICE_ROLE_KEY=(.*)$/m);
    key = m ? m[1].trim().replace(/^["']|["']$/g, '') : '';
  } catch (_) { /* 아래에서 처리 */ }
  if (!key) fail('.env.local 에 SUPABASE_SERVICE_ROLE_KEY 가 없다');
  const body = {
    system: sysFile ? fs.readFileSync(sysFile, 'utf8') : '',
    user: fs.readFileSync(userFile, 'utf8'),
    max_tokens: Number(arg('max-tokens')) || 6000,
  };
  const base = process.env.GPT_WRITE_BASE || 'https://www.pap-magazine.com';
  const url = base + '/api/admin/gpt-write';
  let status = 0, j = {};
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(115000),
    });
    status = r.status;
    j = await r.json().catch(() => ({}));
  } catch (e) {
    /* 맥 미니의 원격 셸은 바깥으로 나갈 때 프록시를 거친다. node 의 fetch 는 그 프록시를 타지 않아
       "fetch failed" 로 죽는다(2026-12-29 첫 시험). curl 은 프록시를 탄다. 그래서 연결이 안 되면 curl 로 다시 보낸다.
       키는 명령줄에 싣지 않는다(프로세스 목록에 보인다). curl 설정을 표준 입력(-K -)으로 넘긴다. */
    const { spawnSync } = require('child_process');
    const tmp = outFile + '.req.json';
    fs.writeFileSync(tmp, JSON.stringify(body));
    const c = spawnSync('curl', ['-sS', '-m', '115', '-X', 'POST', '-H', 'Content-Type: application/json', '-K', '-',
      '--data-binary', '@' + tmp, '-w', '\n%{http_code}', url],
      { input: 'header = "Authorization: Bearer ' + key + '"\n', encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    try { fs.renameSync(tmp, tmp + '.sent'); } catch (_) { /* 지우지는 않는다 */ }
    if (c.status !== 0) fail('연결 실패: fetch 도 curl 도 안 됨 (curl ' + c.status + ') ' + String(c.stderr || '').slice(0, 160));
    const out = String(c.stdout || '');
    const cut = out.lastIndexOf('\n');
    status = Number(out.slice(cut + 1)) || 0;
    try { j = JSON.parse(out.slice(0, cut)); } catch (_) { j = {}; }
  }
  if (status !== 200 || j.writer !== 'openai' || typeof j.text !== 'string' || !j.text.trim()) {
    fail('HTTP ' + status + ' ' + String(j.error || '') + ' ' + String(j.detail || '').slice(0, 200));
  }
  fs.writeFileSync(outFile, j.text);
  console.log('gpt-write: ok · writer=openai · model=' + j.model + ' · ' + j.ms + 'ms · stop=' + j.stop + ' · ' + j.text.length + '자 → ' + outFile);
})().catch((e) => fail(String((e && e.message) || e).slice(0, 200)));
