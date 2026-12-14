/*
 * ig-handle-names.test.js  (2026-12-14)
 *
 * 도메니코: "근데 왜 이렇게 적게 올리고 있어?" → "전부진행"
 * models.com 에 올릴 화보가 적은 가장 큰 이유는 이름이었다. 옛 화보 크레딧은 인스타 아이디를
 * 붙여 쓴 표기라 실명 검색이 안 된다(대상 4,246개). 크론이 표시 이름을 받아 표에 적는다.
 *
 * 이 테스트가 지키는 것:
 *   ① 아이디는 검사를 통과한 것만 API 주소에 들어간다 (끼워 넣기 방지)
 *   ② 한도 오류·토큰 오류·못 찾음·일반 오류를 가른다
 *   ③ 사용량 머리글이 문턱을 넘으면 안다
 *   ④ 표시 이름에서 직함·이모지를 떼고, 사람 이름인지 가른다
 *   ⑤ 크론이 양보한다: 한 회차 상한이 작고, 한도·토큰 문제면 멈추며 그 아이디를 실패로 치지 않는다
 *   ⑥ 크론이 예약돼 있고(시간당 2번 이하) CRON_SECRET 으로 막혀 있다
 *   ⑦ 표는 RLS 가 켜져 있다 (서비스 롤만 읽고 쓴다)
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } }
const N = require(path.join(ROOT, 'api/_lib/igHandleNames'));

function fakeRes(status, body, headers) {
  return {
    ok: status >= 200 && status < 300, status,
    headers: { get: (k) => (headers || {})[String(k).toLowerCase()] || null },
    json: async () => body,
  };
}

(async () => {
  console.log('\n[1] 아이디 검사');
  ok(N.normalizeHandle('@LeoWhicher') === 'leowhicher', '@ 를 떼고 소문자로 만든다');
  ok(N.normalizeHandle(' alec.buca ') === 'alec.buca', '점·공백 처리');
  ok(N.normalizeHandle('Zuzu Valla') === '', '공백이 든 값은 아이디가 아니다');
  ok(N.normalizeHandle('a){media}') === '', '괄호·중괄호가 든 값은 버린다');
  ok(N.normalizeHandle('x'.repeat(31)) === '', '31자 이상은 버린다');
  ok(N.normalizeHandle(null) === '' && N.normalizeHandle(undefined) === '', '빈 값에 안 죽는다');
  ok(N.isValidIgUsername('p_kazmierowski') && !N.isValidIgUsername('P_K') && !N.isValidIgUsername(''), '규칙에 맞는 것만 통과');

  console.log('\n[2] 오류 가르기');
  ok(N.classifyDiscoveryError({ code: 4, message: '(#4) Application request limit reached' }) === 'rate_limit', 'code 4 는 한도');
  ok(N.classifyDiscoveryError({ code: 17 }) === 'rate_limit' && N.classifyDiscoveryError({ code: 80002 }) === 'rate_limit', '17·80002 도 한도');
  ok(N.classifyDiscoveryError({ code: 1, message: 'Too many calls' }) === 'rate_limit', '문구로도 한도를 안다');
  ok(N.classifyDiscoveryError({ code: 190, message: 'expired' }) === 'auth', 'code 190 은 토큰 문제');
  ok(N.classifyDiscoveryError({ code: 110, error_subcode: 2207013, message: 'Invalid user id' }) === 'not_found', 'code 110 은 못 찾음');
  ok(N.classifyDiscoveryError({ code: 100, message: 'The user with username: x cannot be found' }) === 'not_found', '문구로도 못 찾음을 안다');
  ok(N.classifyDiscoveryError({ code: 2, message: 'temporary' }) === 'error', '나머지는 일반 오류');
  ok(N.classifyDiscoveryError(null, 500) === 'error', '오류 본문이 없어도 안 죽는다');

  console.log('\n[3] 사용량 머리글');
  ok(N.usageTooHigh('{"call_count":51,"total_cputime":2,"total_time":3}', 50) === true, '51% 는 넘었다');
  ok(N.usageTooHigh('{"call_count":10,"total_cputime":2,"total_time":60}', 50) === true, '세 값 중 하나만 넘어도 넘은 것');
  ok(N.usageTooHigh('{"call_count":10,"total_cputime":2,"total_time":3}', 50) === false, '10% 는 안 넘었다');
  ok(N.usageTooHigh('{"178":[{"type":"instagram","call_count":70,"total_cputime":1,"total_time":1}]}', 50) === true, 'BUC 모양도 읽는다');
  ok(N.usageTooHigh('', 50) === false && N.usageTooHigh(null, 50) === false && N.usageTooHigh('garbage', 50) === false, '없거나 깨진 머리글은 false');

  console.log('\n[4] 표시 이름 다듬기');
  ok(N.cleanDisplayName('Leo Whicher | Photographer') === 'Leo Whicher', '직함 꼬리를 뗀다');
  ok(N.cleanDisplayName('Photographer | Leo Whicher') === 'Leo Whicher', '직함이 앞에 와도 이름을 고른다');
  ok(N.cleanDisplayName('\u{1F4F8} Thomas Pigeon') === 'Thomas Pigeon', '이모지를 뗀다');
  ok(N.cleanDisplayName('\u{1D4DB}\u{1D502}\u{1D4FC}\u{1D4EA} \u{1D4E3}\u{1D4F1}\u{1D4F2}\u{1D4EE}\u{1D4EF}\u{1D4EF}\u{1D4FB}\u{1D502}') === 'Lysa Thieffry', '꾸밈 글꼴을 편다');
  ok(N.cleanDisplayName('Sung Jip Hong (홍성집)') === 'Sung Jip Hong', '괄호 안 병기를 뗀다');
  ok(N.cleanDisplayName('') === '' && N.cleanDisplayName(null) === '', '빈 값에 안 죽는다');
  ok(N.looksLikeRealName('Leo Whicher') && N.looksLikeRealName('Zoë Müller-Smith') && N.looksLikeRealName("Sean O'Brien"), '사람 이름은 통과');
  ok(!N.looksLikeRealName('NOMZOA') && !N.looksLikeRealName('Leo'), '한 단어는 탈락');
  ok(!N.looksLikeRealName('alxp studio') && !N.looksLikeRealName('Thomas Pigeon Photo') && !N.looksLikeRealName('Kate Makeup Artist'), '직함·가게 말이 섞이면 탈락');
  ok(!N.looksLikeRealName('김민수') && !N.looksLikeRealName('a b c d e'), '라틴 문자 2~4 단어만');

  console.log('\n[5] 한 명 묻기 (가짜 fetch)');
  const keep = { t: process.env.IG_ACCESS_TOKEN, u: process.env.IG_USER_ID };
  process.env.IG_ACCESS_TOKEN = 'test-token'; process.env.IG_USER_ID = '1';
  let seenUrl = '';
  let r = await N.fetchIgDisplayName('leowhicher', { fetchImpl: async (u) => { seenUrl = u; return fakeRes(200, { business_discovery: { username: 'leowhicher', name: 'Leo Whicher' } }); } });
  ok(r.kind === 'ok' && r.name === 'Leo Whicher' && r.usageHigh === false, '이름을 돌려준다');
  ok(/business_discovery\.username\(leowhicher\)%7Busername%2Cname%7D/.test(seenUrl), '이름만 묻는다 (게시물은 안 받는다. 호출이 가볍다)');
  let called = 0;
  r = await N.fetchIgDisplayName('a){media}', { fetchImpl: async () => { called++; return fakeRes(200, {}); } });
  ok(r.kind === 'not_found' && called === 0, '검사에 떨어진 아이디는 API 를 부르지 않는다');
  r = await N.fetchIgDisplayName('x', { fetchImpl: async () => fakeRes(400, { error: { code: 4, message: 'Application request limit reached' } }) });
  ok(r.kind === 'rate_limit', '한도 오류를 알린다');
  r = await N.fetchIgDisplayName('x', { fetchImpl: async () => fakeRes(400, { error: { code: 110, error_subcode: 2207013, message: 'Invalid user id' } }) });
  ok(r.kind === 'not_found', '못 찾음을 알린다');
  r = await N.fetchIgDisplayName('x', { fetchImpl: async () => fakeRes(200, { business_discovery: { name: 'A B' } }, { 'x-app-usage': '{"call_count":80,"total_cputime":1,"total_time":1}' }) });
  ok(r.kind === 'ok' && r.usageHigh === true, '답은 받되 사용량이 높다고 알린다');
  r = await N.fetchIgDisplayName('x', { fetchImpl: async () => { const e = new Error('t'); e.name = 'TimeoutError'; throw e; } });
  ok(r.kind === 'error' && !/test-token/.test(JSON.stringify(r)), '시간 초과에 안 죽고, 토큰이 결과에 새지 않는다');
  r = await N.fetchIgDisplayName('x', { fetchImpl: async () => fakeRes(200, { business_discovery: {} }) });
  ok(r.kind === 'ok' && r.name === '', '이름이 없는 계정은 빈 문자열');
  delete process.env.IG_ACCESS_TOKEN;
  r = await N.fetchIgDisplayName('x', { fetchImpl: async () => { called += 100; return fakeRes(200, {}); } });
  ok(r.kind === 'auth' && called === 0, '토큰이 없으면 부르지 않는다');
  if (keep.t === undefined) delete process.env.IG_ACCESS_TOKEN; else process.env.IG_ACCESS_TOKEN = keep.t;
  if (keep.u === undefined) delete process.env.IG_USER_ID; else process.env.IG_USER_ID = keep.u;

  console.log('\n[6] 크론 계약 (소스)');
  const cron = fs.readFileSync(path.join(ROOT, 'api/cron/ig-handle-names.js'), 'utf8');
  const code = cron.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
  const per = Number((code.match(/const PER_RUN = (\d+)/) || [])[1]);
  ok(per >= 1 && per <= 15, '한 회차 상한이 15 이하다 (지금 ' + per + ')');
  ok(/withCronGuard\('ig-handle-names'/.test(code), '가드 이름이 크론 경로와 같다');
  ok(/process\.env\.CRON_SECRET/.test(code) && /status\(401\)/.test(code) && /safeEqual\(/.test(code), 'CRON_SECRET 으로 막혀 있다');
  ok(/res\.locals\s*=\s*res\.locals\s*\|\|/.test(code), '공책(res.locals)을 먼저 만든다');
  ok(/r\.kind === 'rate_limit' \|\| r\.kind === 'auth'\) \{ stopped = r\.kind; break; \}/.test(code), '한도·토큰 문제면 그 자리에서 멈춘다');
  const stopAt = code.indexOf("stopped = r.kind; break;");
  const firstUpdateAfterFetch = code.indexOf('let patch;');
  ok(stopAt > 0 && firstUpdateAfterFetch > stopAt, '멈출 때 그 아이디를 고쳐 쓰지 않는다 (실패로 치지 않는다)');
  ok(/if \(r\.usageHigh\) \{ stopped = 'usage'; break; \}/.test(code), '사용량이 높으면 멈춘다');
  ok(/\.eq\('status', 'pending'\)/.test(code) && /\.limit\(PER_RUN\)/.test(code), 'pending 만, 상한만큼만 꺼낸다');
  ok(/attempts >= MAX_ATTEMPTS \? 'error' : 'pending'/.test(code), '일반 오류는 상한까지만 다시 묻는다');
  ok(!/remaining\s*:/.test(code), 'remaining 을 숫자로 신고하지 않는다 (양보가 정상인 크론이라 거짓 경보가 된다)');
  ok(!/access_token|IG_ACCESS_TOKEN/.test(code), '크론은 토큰을 직접 만지지 않는다 (헬퍼만 쓴다)');

  console.log('\n[7] 예약과 표');
  const vercel = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
  const mine = (vercel.crons || []).filter((c) => c.path === '/api/cron/ig-handle-names');
  ok(mine.length === 1, 'vercel.json 에 한 번만 예약돼 있다');
  const minuteField = mine.length ? String(mine[0].schedule).split(' ')[0] : '*';
  ok(/^\d+(,\d+)?$/.test(minuteField), '시간당 2번 이하로 돈다 (지금 분 필드: ' + minuteField + ')');
  const pkg = fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8');
  ok(pkg.includes('node tests/ig-handle-names.test.js'), '이 테스트가 npm test 에 들어 있다');
  const sql = fs.readFileSync(path.join(ROOT, 'supabase_migrations/199_ig_handle_names.sql'), 'utf8');
  ok(/CREATE TABLE IF NOT EXISTS public\.ig_handle_names/.test(sql), '표를 만든다 (다시 돌려도 안전)');
  ok(/ALTER TABLE public\.ig_handle_names ENABLE ROW LEVEL SECURITY/.test(sql) && !/CREATE POLICY/i.test(sql), 'RLS 를 켜고 정책을 두지 않는다');
  ok(/ON CONFLICT \(handle\) DO NOTHING/.test(sql), '씨앗은 있는 행을 덮지 않는다');
  ok(!/\b(DROP|DELETE|TRUNCATE)\b/i.test(sql.replace(/--.*$/gm, '')), '지우는 문장이 없다');

  console.log('\npassed: ' + pass + '   failed: ' + fail);
  if (fail) process.exit(1);
  console.log('✓ ig-handle-names tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
