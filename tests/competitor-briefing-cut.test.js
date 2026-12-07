/**
 * 경쟁사 브리핑 응답이 잘린 날 (2026-12-07)
 * competitor-watch 가 12/2 부터 "배열 파싱 실패" 로 하루 1~8회 죽었다.
 * 온전한 항목은 살리고, 하나도 없으면 여전히 실패하는지 본다.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

let pass = 0, fail = 0;
function t(n, c, d) { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n); if (d) console.log('     ', d); } }

const { parseJsonArray } = require('../api/_lib/jsonRepair');
const { salvageBriefing } = require('../api/_lib/competitorBriefing');

/* 모델은 줄바꿈을 넣어 예쁘게 찍는다. 12/7 실측 오류의 "line 23 column 101" 이 그 증거다
   (항목 하나가 9줄: 둘이 온전하고 셋째의 keywords 줄이 23번째 줄). */
function obj(title, src) {
  return '  {\n    "title": "' + title + '",\n    "angle": "각도 설명",\n    "keywords": ["크리스 에반스 내한", "마블 내한 패션"],\n'
    + '    "source": "' + src + '",\n    "link": "https://www.instagram.com/p/X/",\n    "score": 4.2,\n    "reason": "반응 검증"\n  }';
}
const A = obj('어벤져스 둠스데이 내한', 'eyesmag');
const B = obj('태연 팬싸 니트 카디건', 'hipkr_');
// 12/7 21:07 실측 모양: 둘은 온전, 셋째가 keywords 뒤 어딘가에서 끊긴다(바깥 ] 없음)
const CUT = '[\n' + A + ',\n' + B + ',\n  {\n    "title": "현혹 스틸컷",\n    "angle": "의상 스타일링",\n'
  + '    "keywords": ["현혹 원작 웹툰", "수지 김선호 케미", "디즈니플러스 신작 드라마"],\n    "source": "dailyfashion_news",\n    "link": "https://www.instagram.com/p/C/",\n    "sco';
// 12/7 17:07 실측 모양: 하나만 온전, 둘째가 끊긴다 ("line 14")
const CUT1 = '[\n' + A + ',\n  {\n    "title": "마블 내한 패션",\n    "angle": "각도",\n    "keywords": ["크리스 헴스워스 내한", "마블 내한 패션"],\n    "source": "fastpapermag",\n    "li';

console.log('\n[1] 12/7 실측 모양: 지금까지는 통째로 죽었다');
let threw = '';
try { parseJsonArray(CUT, 'competitor-watch'); } catch (e) { threw = String(e.message); }
t('parseJsonArray 는 던진다', /배열 파싱 실패/.test(threw), threw.slice(0, 80));
t('오류 문구와 줄 번호가 실측과 같다 (line 23)', /Expected ',' or '}' after property value/.test(threw) && /line 23 /.test(threw), threw.slice(0, 170));
let threw1 = '';
try { parseJsonArray(CUT1, 'competitor-watch'); } catch (e) { threw1 = String(e.message); }
t('하나만 온전한 모양도 실측과 같다 (line 14)', /line 14 /.test(threw1), threw1.slice(0, 170));

console.log('\n[2] 온전한 항목만 건진다');
const s1 = salvageBriefing(CUT);
t('앞의 두 건을 살림', Array.isArray(s1) && s1.length === 2, JSON.stringify(s1));
t('내용이 그대로', s1 && s1[0].title === '어벤져스 둠스데이 내한' && s1[1].source === 'hipkr_' && s1[0].keywords.length === 2 && s1[1].reason === '반응 검증');
t('잘린 셋째 항목은 지어내지 않고 버림', s1 && !s1.some((x) => /현혹/.test(x.title)));
const s1b = salvageBriefing(CUT1);
t('하나만 온전하면 하나', s1b && s1b.length === 1 && s1b[0].source === 'eyesmag');
const s2 = salvageBriefing('분석 결과입니다.\n```json\n[\n' + A + ',\n' + B + ',\n  {\n    "title": "다",\n    "angle": "각');
t('머리말과 코드펜스가 붙어도 살림', s2 && s2.length === 2);

console.log('\n[3] 살릴 것이 없으면 null (부르는 쪽이 그대로 실패)');
t('첫 항목부터 잘림', salvageBriefing('[\n  {\n    "title": "현혹",\n    "angle": "각도",\n    "keywords": ["a", "b"],\n    "source": "x",\n    "li') === null);
t('빈 글', salvageBriefing('') === null && salvageBriefing(null) === null);
t('title 없는 객체만 있으면 null', salvageBriefing('[{"angle":"x","keywords":["a"]},{"title":"  "},{"x":[1],"y":"z","li') === null);
t('title 있는 것만 고름', (salvageBriefing('[{"angle":"x"},\n' + A + ',\n{"title":"끊김","keywords":["a"],"sou') || []).length === 1);

console.log('\n[4] 멀쩡한 응답은 종전 길 그대로');
const ok = parseJsonArray('[\n' + A + ',\n' + B + '\n]', 'competitor-watch');
t('정상 배열은 복구 없이 통과', ok.repaired === 'none' && ok.value.length === 2);
t('빈 배열', parseJsonArray('[]', 'competitor-watch').value.length === 0);

console.log('\n[5] 크론 배선');
const cw = fs.readFileSync(path.join(ROOT, 'api/cron/competitor-watch.js'), 'utf8');
t('라이브러리를 부름', cw.includes("require('../_lib/competitorBriefing')") && cw.includes('salvageBriefing(text)'));
t('먼저 종전 계단(parseJsonArray)을 탄다', /try \{\s*\n\s*parsed = parseJsonArray\(text, 'competitor-watch'\);/.test(cw));
t('못 건지면 원래 오류를 던진다', /if \(!saved\) throw e;/.test(cw));
t('건진 건수와 stop_reason 을 note 에 남긴다', cw.includes("'잘림·' + saved.length + '건만 살림·stop='") && cw.includes('j.stop_reason'));
t('max_tokens 3500', /max_tokens: 3500, messages/.test(cw) && !/max_tokens: 1800/.test(cw));
t('광고주 알림은 브리핑보다 앞에서 돈다 (브리핑이 죽어도 산다)', cw.indexOf('runAdWatch({') < cw.indexOf('salvageBriefing(text)'));
const pkg = fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8');
t('npm test 에 등록', pkg.includes('node tests/competitor-briefing-cut.test.js'));

console.log('\n결과: ' + pass + ' 통과 / ' + fail + ' 실패');
process.exit(fail ? 1 : 0);
