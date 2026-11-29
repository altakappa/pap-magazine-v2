/**
 * 상담봇 답의 마크다운 표시 (2026-11-29 도메니코 "고쳐주고 확인해줘")
 * 실측: 영어 답 첫 줄 "# PAP Membership", "**Free, Standard, and Premium**" 이 기호째 화면에 찍혔다.
 * mdLite 를 파일에서 꺼내 실제로 돌려 본다 — 꾸밈은 되고, 위험한 건 안 된다.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const W = fs.readFileSync(path.join(__dirname, '..', 'frontend/pap-assistant.js'), 'utf8');
let pass = 0, fail = 0;
function t(n, c, d) { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n); if (d) console.log('     ', d); } }

const escSrc = W.match(/function esc\(s\) \{[\s\S]*?\n  \}/)[0];
const mdSrc = W.match(/function mdLite\(text\) \{[\s\S]*?\n  \}/)[0];
// eslint-disable-next-line no-new-func
const mdLite = new Function(escSrc + '\n' + mdSrc + '\nreturn mdLite;')();

console.log('[1] 실측 재현');
const real = '# PAP Membership\n\nPAP has three tiers: **Free, Standard, and Premium**. The free tier costs nothing.';
const r = mdLite(real);
t('# 제목 → 굵은 줄, # 기호 사라짐', r.startsWith('<strong>PAP Membership</strong>') && !/#/.test(r), r);
t('**굵게** → <strong>, 별표 사라짐', /<strong>Free, Standard, and Premium<\/strong>/.test(r) && !/\*\*/.test(r), r);

console.log('[2] 목록 · 링크');
const l = mdLite('- one\n* two\n  - three');
t('- / * 목록 → • ', l === '• one\n• two\n• three', JSON.stringify(l));
const a = mdLite('See [submission guide](https://www.pap-magazine.com/submit?a=1&b=2).');
t('[글](주소) → 앵커, & 는 이스케이프된 채로', a === 'See <a href="https://www.pap-magazine.com/submit?a=1&amp;b=2" target="_blank" rel="noopener">submission guide</a>.', a);
const b = mdLite('Visit https://www.pap-magazine.com/business.');
t('맨 주소 → 앵커, 끝 마침표는 주소 밖', b === 'Visit <a href="https://www.pap-magazine.com/business" target="_blank" rel="noopener">https://www.pap-magazine.com/business</a>.', b);
t('[글](주소) 안의 주소를 두 번 감싸지 않는다', (a.match(/<a /g) || []).length === 1);

console.log('[3] 위험한 입력');
const x1 = mdLite('<img src=x onerror=alert(1)> **hi**');
t('HTML 태그는 이스케이프 (img 태그 안 생김)', !/<img/i.test(x1) && /&lt;img/.test(x1), x1);
const x2 = mdLite('[click](javascript:alert(1))');
t('javascript: 링크는 앵커로 안 바뀐다', !/<a /.test(x2) && !/href="javascript/i.test(x2), x2);
const x3 = mdLite('[x"><script>](https://a.com)');
t('링크 글자 속 따옴표·태그도 이스케이프', !/<script/i.test(x3) && /&quot;&gt;&lt;script&gt;/.test(x3), x3);
const x4 = mdLite('**<b>bold</b>**');
t('굵게 안의 태그도 이스케이프된 채', x4 === '<strong>&lt;b&gt;bold&lt;/b&gt;</strong>', x4);
const tags = (mdLite('# T\n**b** [l](https://x.com) https://y.com <i>') .match(/<\/?([a-z]+)/gi) || []).map((s) => s.replace(/[<\/]/g, '').toLowerCase());
t('만들어지는 태그는 strong · a 뿐', tags.every((g) => g === 'strong' || g === 'a'), tags.join(','));

console.log('[4] 그대로 둘 것');
t('한국어 평문은 그대로', mdLite('멤버십은 두 가지예요.') === '멤버십은 두 가지예요.');
t('곱셈 별표 하나는 건드리지 않는다', mdLite('2 * 3 = 6') === '2 * 3 = 6');
t('빈 줄 3개 이상은 2개로', mdLite('a\n\n\n\nb') === 'a\n\nb');

const html = fs.readFileSync(path.join(__dirname, '..', 'frontend/index.html'), 'utf8');
t('캐시버스트 pap-assistant.js ≥2', (() => { const m = html.match(/pap-assistant\.js\?v=(\d+)/); return m && Number(m[1]) >= 2; })());

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
