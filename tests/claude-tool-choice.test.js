/**
 * 강제 tool_choice 금지 + 도구 응답 읽기 (2026-12-09 도메니코 "3번 고쳐줘")
 *
 * 사건: 12/01 claude-sonnet-5-5 교체 뒤 tool_choice {type:'tool'|'any'} 요청이 전부 400.
 * naver-draft-sweep 크론이 4시간마다 실패했고 기사 제목·본문·번역 제목 백필 3개도 같았다.
 * 이제 api/_lib/claudeModel.js 의 toolCallParams(auto + system 지시) 와 toolInput(도구 칸,
 * 없으면 글자 속 JSON) 를 쓴다.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const { toolCallParams, toolInput } = require(path.join(ROOT, 'api/_lib/claudeModel.js'));
let pass = 0, fail = 0;
function t(n, c, d) { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n, d || ''); } }

const TOOL = { name: 'emit_title', input_schema: { type: 'object' } };
const p = toolCallParams(TOOL);
t('tool_choice 는 auto', p.tool_choice && p.tool_choice.type === 'auto');
t('도구를 싣는다', Array.isArray(p.tools) && p.tools[0] === TOOL);
t('system 에 도구로 답하라는 지시', /calling the `emit_title` tool/.test(p.system));
t('호출부 system 이 있으면 앞에 붙인다', /^You are X\.\n\n/.test(toolCallParams(TOOL, 'You are X.').system));

t('도구 칸을 읽는다', toolInput({ content: [{ type: 'tool_use', name: 'emit_title', input: { title: 'A' } }] }, 'emit_title').title === 'A');
t('생각 칸이 앞에 와도 도구 칸을 읽는다', toolInput({ content: [{ type: 'thinking' }, { type: 'tool_use', name: 'emit_title', input: { title: 'B' } }] }, 'emit_title').title === 'B');
t('도구 대신 글자로 답해도 JSON 을 건진다', toolInput({ content: [{ type: 'text', text: 'Here:\n{"title":"C"}' }] }, 'emit_title').title === 'C');
t('아무것도 없으면 null', toolInput({ content: [{ type: 'text', text: 'sorry' }] }, 'emit_title') === null);
t('응답이 비어도 죽지 않는다', toolInput(null, 'x') === null);

/* 저장소 전체: 강제 tool_choice 가 다시 들어오지 않게 */
function walk(dir, out) {
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    if (f.name === 'node_modules' || f.name.startsWith('.')) continue;
    const p2 = path.join(dir, f.name);
    if (f.isDirectory()) walk(p2, out); else if (/\.(js|mjs|cjs)$/.test(f.name)) out.push(p2);
  }
  return out;
}
const offenders = walk(path.join(ROOT, 'api'), []).filter((f) => {
  const s = fs.readFileSync(f, 'utf8');
  return /tool_choice\s*:\s*\{\s*type\s*:\s*['"](tool|any)['"]/.test(s);
});
t('api 안에 tool_choice type tool/any 가 없다', offenders.length === 0, offenders.map((f) => path.relative(ROOT, f)).join(', '));
for (const f of ['api/admin/naver-blog-draft.js', 'api/admin/translation-title-backfill.js', 'api/admin/article-title-backfill.js', 'api/admin/article-body-backfill.js']) {
  const s = fs.readFileSync(path.join(ROOT, f), 'utf8');
  t(f + ' → toolCallParams + toolInput', /\.\.\.toolCallParams\(/.test(s) && /toolInput\(j, /.test(s));
}
console.log(`\nclaude-tool-choice: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
