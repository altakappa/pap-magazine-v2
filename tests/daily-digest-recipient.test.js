// PAP Magazine — 선점 브리핑 메일 수신자 (2026-12-15)
//
// 도메니코: "[PAP] 오늘의 선점 브리핑 … 이거 보낼 메일 하나 추가해줘 yoonchul@pap-magazine.com"
//
// [왜 DIGEST_TO 를 안 고쳤나] 그 칸은 데일리 성장 브리핑도 같이 쓴다. 거기에 주소를
// 넣으면 말하지 않은 메일까지 간다. 선점 브리핑만 전용 함수로 덧붙인다.
//
// Run with `node tests/daily-digest-recipient.test.js` (npm test 에 연결).

'use strict';

const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const MD_PATH = path.join(ROOT, 'api', '_lib', 'mdEmail.js');
const DD = fs.readFileSync(path.join(ROOT, 'api', 'cron', 'daily-digest-email.js'), 'utf8');
const DG = fs.readFileSync(path.join(ROOT, 'api', 'cron', 'daily-growth-feedback.js'), 'utf8');
const WB = fs.readFileSync(path.join(ROOT, 'api', 'cron', 'weekly-briefing.js'), 'utf8');

let passed = 0, failed = 0;
function ok(label, cond, detail) {
  if (cond) { console.log(`  ✓ ${label}`); passed++; }
  else { console.log(`  ✗ ${label}${detail ? ` — ${detail}` : ''}`); failed++; }
}
function load(env) {
  const keep = {};
  for (const k of ['DIGEST_TO', 'DAILY_DIGEST_EXTRA_TO']) { keep[k] = process.env[k]; delete process.env[k]; }
  Object.assign(process.env, env);
  delete require.cache[require.resolve(MD_PATH)];
  const m = require(MD_PATH);
  const out = { daily: m.dailyDigestRecipients(), shared: m.briefingRecipients(), weekly: m.weeklyBriefingRecipients() };
  for (const k of Object.keys(keep)) { if (keep[k] === undefined) delete process.env[k]; else process.env[k] = keep[k]; }
  return out;
}
const NEW = 'yoonchul@pap-magazine.com';

console.log('\n=== 선점 브리핑 수신자 ===');
ok('크론이 전용 함수를 쓴다', /const to = dailyDigestRecipients\(\);/.test(DD));
ok('크론이 DIGEST_TO 를 직접 읽지 않는다', !/process\.env\.DIGEST_TO/.test(DD.replace(/\/\*[\s\S]*?\*\//g, '')));

let r = load({});
ok('기본: 공용함 + 새 주소', r.daily === 'contact@pap-magazine.com, ' + NEW, r.daily);
r = load({ DIGEST_TO: 'a@pap-magazine.com, b@pap-magazine.com' });
ok('DIGEST_TO 가 있으면 기존 수신자는 그대로, 새 주소만 뒤에 붙는다', r.daily === 'a@pap-magazine.com, b@pap-magazine.com, ' + NEW, r.daily);
r = load({ DIGEST_TO: 'a@pap-magazine.com, YoonChul@pap-magazine.com' });
ok('이미 들어 있으면 두 번 보내지 않는다 (대소문자 무시)', r.daily === 'a@pap-magazine.com, YoonChul@pap-magazine.com', r.daily);
r = load({ DAILY_DIGEST_EXTRA_TO: '' });
ok('DAILY_DIGEST_EXTRA_TO 를 비우면 추가 없음', r.daily === 'contact@pap-magazine.com', r.daily);
r = load({ DAILY_DIGEST_EXTRA_TO: 'x@pap-magazine.com' });
ok('DAILY_DIGEST_EXTRA_TO 로 추가 주소를 바꿀 수 있다', r.daily === 'contact@pap-magazine.com, x@pap-magazine.com', r.daily);

console.log('\n=== 다른 메일은 안 바뀐다 ===');
r = load({});
ok('데일리 성장 브리핑(공용 함수)에는 새 주소가 없다', r.shared === 'contact@pap-magazine.com' && !r.shared.includes(NEW), r.shared);
ok('주간 브리핑에는 새 주소가 없다', !r.weekly.includes(NEW), r.weekly);
ok('데일리 성장 브리핑은 여전히 공용 함수를 쓴다', /sendEmail\(briefingRecipients\(\)/.test(DG));
ok('주간 브리핑은 여전히 전용 함수를 쓴다', /sendEmail\(weeklyBriefingRecipients\(\)/.test(WB));

console.log(`\npassed: ${passed}   failed: ${failed}`);
if (failed) { console.log('❌ daily-digest-recipient tests failed'); process.exit(1); }
console.log('✅ daily-digest-recipient tests passed');
