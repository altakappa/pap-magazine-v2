/**
 * llms.txt 가 robots.txt 와 다른 말을 하지 않는다 (2026-12-18)
 *
 * 왜: llms.txt 에 "robots.txt allows all user agents" 라고 적혀 있었는데, robots.txt 는
 * 9월부터 Amazonbot 과 Bytespider 를 통째로 막고 있었다. AI 에게 읽으라고 둔 안내문이
 * 사실과 달랐다. 로봇을 새로 막거나 풀 때 llms.txt 도 같이 고치게 한다.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const R = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
function t(n, c, d) { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n); if (d !== undefined) console.log('     ', typeof d === 'string' ? d : JSON.stringify(d)); } }

/* robots.txt 에서 "통째로 막힌 로봇" 을 뽑는다: User-agent 줄 묶음 뒤에 Disallow: / 가 있는 그룹. */
function fullyBlocked(robots) {
  const out = [];
  let agents = [], inRules = false;
  for (const raw of robots.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim();
    if (!line) continue;
    const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const key = m[1].toLowerCase(), val = m[2].trim();
    if (key === 'user-agent') { if (inRules) { agents = []; inRules = false; } agents.push(val); continue; }
    inRules = true;
    if (key === 'disallow' && val === '/') for (const a of agents) if (a !== '*' && out.indexOf(a) < 0) out.push(a);
  }
  return out;
}

console.log('\n[1] 뽑는 함수');
t('통째로 막힌 로봇만 뽑는다', JSON.stringify(fullyBlocked('User-agent: *\nDisallow: /admin\n\nUser-agent: A\nUser-agent: B\nDisallow: /\n\nUser-agent: C\nDisallow: /x\n')) === JSON.stringify(['A', 'B']));
t('주석 속 이름은 세지 않는다', fullyBlocked('# User-agent: Z\n# Disallow: /\nUser-agent: *\nDisallow: /admin\n').length === 0);
t('* 를 통째로 막은 것은 이름 목록에 넣지 않는다', fullyBlocked('User-agent: *\nDisallow: /\n').length === 0);

console.log('\n[2] 실제 파일');
const robots = R('frontend/robots.txt');
const llms = R('frontend/llms.txt');
const blocked = fullyBlocked(robots);
t('robots.txt 가 사이트 전체를 막지 않는다 (* 그룹에 Disallow: / 없음)', !/User-agent:\s*\*\s*\n(?:[^\n]*\n)*?Disallow:\s*\/\s*\n/.test(robots.split(/\n\s*\n/).filter((g) => /User-agent:\s*\*/.test(g)).join('\n\n') + '\n'));
if (blocked.length) {
  t('막힌 로봇이 있으면 llms.txt 가 "모든 로봇 허용"이라고 하지 않는다', !/allows all user agents/i.test(llms), blocked);
  for (const a of blocked) t('llms.txt 가 막힌 로봇을 이름으로 적는다: ' + a, llms.indexOf(a) >= 0);
} else {
  t('막힌 로봇이 없으면 llms.txt 가 막힌 로봇을 말하지 않는다', !/are blocked/i.test(llms));
}
t('llms.txt 가 적은 막힌 경로가 robots.txt 에 실제로 있다', ['/admin', '/auth', '/mypage', '/api/', '/go/'].every((p) => new RegExp('Disallow:\\s*' + p.replace(/\//g, '\\/') + '\\s*(\\n|$)').test(robots)));
t('npm test 에 등록', JSON.parse(R('package.json')).scripts.test.includes('node tests/llms-robots-consistency.test.js'));

console.log(`\npassed: ${pass}   failed: ${fail}`);
process.exit(fail ? 1 : 0);
