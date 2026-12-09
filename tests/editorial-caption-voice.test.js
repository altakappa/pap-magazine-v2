/**
 * 에디토리얼 인스타 캡션 한국어: 은유 + 명사형 종결 (2026-12-09 도메니코)
 * "그녀는 물에서 균열을 찾는다" 가 아니라 "물에서 균열을 찾는 그녀".
 * 실제 함수를 가짜 API 위에서 돌려 모델에게 가는 지시문을 확인한다.
 */
'use strict';
const path = require('path');
const fs = require('fs');
const ROOT = path.join(__dirname, '..');
const P = (f) => path.join(ROOT, f);
let pass = 0, fail = 0;
function t(n, c, d) { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n, d || ''); } }

const k = require.resolve(P('api/_lib/aiCreditWatch.js'));
require.cache[k] = { id: k, loaded: true, exports: { reportAiResponse: async () => ({}), reportAiParseFailure: async () => ({}) } };
process.env.ANTHROPIC_API_KEY = 'test-key';
const SENT = [];
global.fetch = async (url, opts) => {
  SENT.push(JSON.parse(opts.body));
  return { ok: true, status: 200, json: async () => ({ content: [{ type: 'text', text: '{"kr":"물에서 균열을 찾는 그녀","en":"e","it":"i","hook":"균열을 찾는 그녀","moodTag":"아방가르드"}' }] }) };
};
const V = require(P('api/_lib/papVoice.js'));
const { generateEditorialDescriptions } = require(P('api/_lib/editorialAi.js'));

(async () => {
  t('규칙: 은유', /은유적으로 쓴다/.test(V.EDITORIAL_CAPTION_KO));
  t('규칙: "~다."로 닫지 않는다', /"~다\."로 닫지 않는다/.test(V.EDITORIAL_CAPTION_KO));
  t('규칙: 도메니코 예시 그대로', /좋은 예: "물에서 균열을 찾는 그녀\."/.test(V.EDITORIAL_CAPTION_KO));
  t('규칙: 지어내기 금지는 유지', /없는 사실은 지어내지 않는다/.test(V.EDITORIAL_CAPTION_KO));
  t('규칙(2차): 설명은 하나의 문장, 마침표로 끊지 않음', /설명은 하나의 문장으로 쓴다\. 마침표로 끊지 말고/.test(V.EDITORIAL_CAPTION_KO));
  t('규칙(2차): 토막 예시는 나쁜 예, 한 문장 예시는 좋은 예', /나쁜 예\(토막\)/.test(V.EDITORIAL_CAPTION_KO) && /좋은 예\(한 문장\)/.test(V.EDITORIAL_CAPTION_KO));
  t('규칙(2차): 짧은 구로 끊으라는 옛 지시가 없다', !/3~5개의 짧은 구로 끊는다/.test(V.EDITORIAL_CAPTION_KO));
  t('훅: 명사형 종결, "~다" 예시는 나쁜 예로만', /never with "~다"/.test(V.EDITORIAL_CAPTION_HOOK) && /Bad: "인류가 사라진 지구에, 여왕이 내려왔다\."/.test(V.EDITORIAL_CAPTION_HOOK));

  await generateEditorialDescriptions({ title: 'Narcise', artistStatement: 'Inspired by the myth of Narcissus.', imageUrls: [] });
  const sys = (SENT[0] && SENT[0].system) || '';
  t('승인 번역 지시문에 캡션 문체가 들어간다', sys.indexOf(V.EDITORIAL_CAPTION_KO) !== -1);
  t('승인 번역 지시문에 새 훅 규칙', sys.indexOf(V.EDITORIAL_CAPTION_HOOK) !== -1);
  t('한국어 칸은 번역이 아니라 캡션으로 다시 쓰라고 한다', /Korean \(kr\) slot is not a translation/.test(sys));
  t('옛 훅 예시("~내려왔다")를 좋은 예로 주지 않는다', !/Good example: "인류가 사라진 지구에, 여왕이 내려왔다\."/.test(sys));

  const src = fs.readFileSync(P('api/_lib/editorialAi.js'), 'utf8');
  t('사진만 보고 쓰는 짧은 설명(캡션용)에도 적용', /\.\.\.\(longForm \? \[\] : \['', papVoice\.EDITORIAL_CAPTION_KO\]\)/.test(src));
  t('웹 본문 백필(longForm)은 그대로', /longForm\s*\n?\s*\? 'Also write "hook"/.test(src));

  console.log(`\neditorial-caption-voice: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
