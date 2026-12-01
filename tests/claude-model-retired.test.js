/**
 * Claude 모델 은퇴 대응 회귀 (2026-12-01).
 * claude-sonnet-4-5 가 2026-11-30 은퇴 → 404. 기본값을 한 곳(claudeModel)으로 모으고
 * env 에 은퇴 이름이 남아 있어도 후속 모델로 바꿔 부르는지 본다.
 */
'use strict';
const fs = require('fs');
const path = require('path');
let pass = 0, fail = 0;
const t = (name, ok, extra) => { if (ok) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name); if (extra !== undefined) console.log('      ' + JSON.stringify(extra)); } };

const { claudeModel, DEFAULT_CLAUDE_MODEL } = require('../api/_lib/claudeModel');

console.log('\n=== ① 기본값과 은퇴 이름 ===');
t('기본값은 claude-sonnet-5-5', DEFAULT_CLAUDE_MODEL === 'claude-sonnet-5-5');
t('빈 값이면 기본값', claudeModel() === 'claude-sonnet-5-5' && claudeModel('') === 'claude-sonnet-5-5' && claudeModel('  ') === 'claude-sonnet-5-5');
t('env 에 남은 claude-sonnet-4-5 는 후속으로', claudeModel('claude-sonnet-4-5') === 'claude-sonnet-5-5');
t('날짜 붙은 은퇴 이름도 후속으로', claudeModel('claude-sonnet-4-5-20250929') === 'claude-sonnet-5-5');
t('살아 있는 다른 모델은 그대로', claudeModel('claude-haiku-4-5-20251001') === 'claude-haiku-4-5-20251001');
t('앞뒤 공백은 지운다', claudeModel(' claude-sonnet-5 ') === 'claude-sonnet-5');

console.log('\n=== ② api 아래에 은퇴 모델 기본값이 코드로 남지 않았다 ===');
const offenders = [];
(function walk(d) {
  for (const n of fs.readdirSync(d)) {
    const p = path.join(d, n);
    const st = fs.statSync(p);
    if (st.isDirectory()) { if (n !== 'node_modules') walk(p); continue; }
    if (!/\.js$/.test(n) || p.endsWith(path.join('_lib', 'claudeModel.js'))) continue;
    fs.readFileSync(p, 'utf8').split('\n').forEach((line, i) => {
      const code = line.replace(/\/\/.*$/, '');
      if (/^\s*\*/.test(line)) return; // 블록 주석 줄
      if (/['"]claude-sonnet-4-5(-\d+)?['"]/.test(code)) offenders.push(p + ':' + (i + 1));
    });
  }
})(path.join(__dirname, '..', 'api'));
t('은퇴 모델 문자열 0곳', offenders.length === 0, offenders);

console.log('\n=== ③ 바꾼 파일은 claudeModel 을 실제로 require 한다 ===');
const users = [];
(function walk(d) {
  for (const n of fs.readdirSync(d)) {
    const p = path.join(d, n);
    if (fs.statSync(p).isDirectory()) { walk(p); continue; }
    if (!/\.js$/.test(n)) continue;
    const s = fs.readFileSync(p, 'utf8');
    if (/claudeModel\(/.test(s) && !p.endsWith(path.join('_lib', 'claudeModel.js'))) users.push({ p, s });
  }
})(path.join(__dirname, '..', 'api'));
t('사용처가 30곳 이상', users.length >= 30, users.length);
const badReq = users.filter(u => {
  const m = u.s.match(/require\('([^']*claudeModel)'\)/);
  if (!m) return true;
  return path.resolve(path.dirname(u.p), m[1]) !== path.resolve(__dirname, '..', 'api', '_lib', 'claudeModel');
}).map(u => u.p);
t('require 경로가 전부 api/_lib/claudeModel 로 맞다', badReq.length === 0, badReq);

console.log(`\npassed: ${pass}   failed: ${fail}`);
if (fail) process.exit(1);
console.log('✓ claude-model-retired tests passed');
