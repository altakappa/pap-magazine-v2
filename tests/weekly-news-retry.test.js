/*
 * weekly-news-retry.test.js  (2026-12-14)
 *
 * 도메니코: "매주 월요일에 업데이트되는 뉴스는 잘 전송이 안되는것 같은데 맞나?"
 * 확인: 12/14 호가 안 나갔다. 모델이 낸 JSON 이 구조부터 깨졌고(항목 사이 쉼표 누락),
 * 크론은 한 번 묻고 끝이라 그 주 뉴스레터가 통째로 사라졌다. 그 전 11주는 전부 나갔지만
 * 13주 중 10주가 "복구해서 겨우 통과"였다.
 *
 * 이 테스트가 지키는 것:
 *   ① 실패하면 다시 묻는다 (최대 3번). 몇 번째에 됐는지 돌려준다
 *   ② 시간이 모자라면 더 묻지 않는다 (함수 상한을 넘기면 아무것도 못 남긴다)
 *   ③ 열쇠·잔액 같은 4xx 는 다시 묻지 않는다 (알림만 세 번 울린다)
 *   ④ 주간 뉴스 크론이 실제로 이 장치를 쓴다. 영어 번역도 한 번 더 묻는다
 *   ⑤ 다시 물어서 됐으면 기록(note)에 남는다 — 조용히 고치지 않는다
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } }
const { askAgain, retryableModelError } = require(path.join(ROOT, 'api/_lib/askAgain'));
const { parseJsonObject } = require(path.join(ROOT, 'api/_lib/jsonRepair'));

(async () => {
  console.log('\n[1] 다시 묻기');
  let calls = 0;
  let r = await askAgain(3, async () => { calls++; return 'ok'; });
  ok(r.value === 'ok' && r.attempts === 1 && calls === 1, '처음에 되면 한 번만 묻는다');

  calls = 0;
  r = await askAgain(3, async (n) => { calls++; if (n < 3) throw new Error('깨진 JSON'); return { n }; });
  ok(r.value.n === 3 && r.attempts === 3 && calls === 3, '두 번 실패해도 세 번째에 되면 성공 (몇 번째인지 돌려준다)');

  calls = 0; let threw = null;
  try { await askAgain(3, async (n) => { calls++; throw new Error('실패 ' + n); }); } catch (e) { threw = e; }
  ok(calls === 3 && threw && threw.message === '실패 3', '세 번 다 실패하면 마지막 오류를 그대로 던진다 (성공한 척하지 않는다)');

  calls = 0; threw = null;
  try { await askAgain(3, async () => { calls++; throw new Error('x'); }, { budgetOk: () => false }); } catch (e) { threw = e; }
  ok(calls === 1 && !!threw, '시간이 모자라면 더 묻지 않는다');

  calls = 0; threw = null;
  try { await askAgain(3, async () => { calls++; throw new Error('Claude 401'); }, { shouldRetry: retryableModelError }); } catch (e) { threw = e; }
  ok(calls === 1 && threw.message === 'Claude 401', '열쇠 오류(401)는 다시 묻지 않는다');

  const fails = [];
  await askAgain(3, async (n) => { if (n === 1) throw new Error('a'); return 1; }, { onFail: (n, e) => fails.push(n + ':' + e.message) });
  ok(fails.join() === '1:a', '실패할 때마다 기록할 기회를 준다');
  r = await askAgain(0, async () => 'v');
  ok(r.attempts === 1, '횟수가 이상해도 최소 한 번은 묻는다');

  console.log('\n[2] 다시 물어도 되는 오류인가');
  ok(retryableModelError(new Error('Claude 객체 파싱 실패 (제어문자·따옴표 복구도 실패)')) === true, 'JSON 파싱 실패는 다시 묻는다');
  ok(retryableModelError(new Error('마스터 큐레이션 검증 실패 (items=7)')) === true, '항목 수 미달은 다시 묻는다');
  ok(retryableModelError(new Error('Claude 529')) === true && retryableModelError(new Error('Claude 500')) === true, '서버 과부하(5xx)는 다시 묻는다');
  ok(retryableModelError(new Error('Claude 429')) === true, '잠깐 막힘(429)은 다시 묻는다');
  ok(retryableModelError(new Error('Claude 400')) === false && retryableModelError(new Error('Claude 401')) === false
    && retryableModelError(new Error('Claude 402')) === false, '요청 모양·열쇠·잔액(4xx)은 다시 묻지 않는다');
  ok(retryableModelError(new Error('The operation was aborted due to timeout')) === true, '시간 초과는 다시 묻는다');

  console.log('\n[3] 12/14 에 실제로 깨진 모양');
  /* 항목 사이 쉼표가 빠진 응답. 복구 계단은 이런 구조 파손을 고치지 않는다(고치면 창작이다).
     그래서 다시 묻는 것 말고는 길이 없다. */
  const broken = '{"subject":"PAP 이주의 뉴스","newsItems":[{"title":"가","summary":"나","category":"ART","url":"https://a/b","image":""}{"title":"다","summary":"라","category":"ART","url":"https://a/c","image":""}]}';
  let parseErr = null;
  try { parseJsonObject(broken, 'Claude'); } catch (e) { parseErr = e; }
  ok(!!parseErr, '쉼표 빠진 응답은 복구 계단을 거쳐도 실패한다');
  ok(parseErr && retryableModelError(parseErr) === true, '그 실패는 "다시 묻기" 대상이다');
  calls = 0;
  r = await askAgain(3, async (n) => { calls++; return parseJsonObject(n === 1 ? broken : broken.replace('}{', '},{'), 'Claude').value; }, { shouldRetry: retryableModelError });
  ok(r.attempts === 2 && r.value.newsItems.length === 2, '같은 사고가 나도 두 번째 응답이 멀쩡하면 뉴스레터가 만들어진다');

  console.log('\n[4] 크론 배선');
  const wn = fs.readFileSync(path.join(ROOT, 'api/cron/weekly-news.js'), 'utf8');
  ok(/require\('\.\.\/_lib\/askAgain'\)/.test(wn), '주간 뉴스 크론이 askAgain 을 불러온다');
  ok(/askAgain\(3, async \(\) => \{[\s\S]{0,200}claude\(MASTER_SYSTEM/.test(wn), '마스터 큐레이션을 최대 3번 묻는다');
  ok(/마스터 큐레이션 검증 실패[\s\S]{0,400}budgetOk: \(\) => masterBudget\(\) >= 20000/.test(wn), '항목 수 검증 실패도 다시 묻고, 시간 여유를 본다');
  ok(/shouldRetry: retryableModelError/.test(wn), '4xx 는 다시 묻지 않는다');
  ok(!/const master = await claude\(MASTER_SYSTEM/.test(wn), '한 번 묻고 끝나는 옛 호출이 남아 있지 않다');
  ok(/if \(!i18n\.en && msLeft\(\) - SLACK_MS >= 25000\)[\s\S]{0,200}translateSystem\('en'\)/.test(wn), '영어 번역이 빠지면 한 번 더 묻는다');
  ok(wn.indexOf("translateSystem('en'), masterJson") < wn.indexOf("throw new Error('영어 번역 실패"), '영어 재시도가 "발송 중단" 판정보다 먼저다');
  ok(/큐레이션 ' \+ masterAttempts \+ '번째 시도에 성공/.test(wn) && /영어 번역 다시 물음/.test(wn), '다시 물어서 됐으면 기록(note)에 남는다');
  ok(/lastRepair = 'none'; masterAttempts = 1; enRetried = false;/.test(wn), '회차마다 표시를 초기화한다 (지난 회차 표시가 새지 않는다)');
  ok(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8').includes('node tests/weekly-news-retry.test.js'), 'npm test 에 이 테스트가 들어 있다');

  console.log(`\npassed: ${pass}   failed: ${fail}`);
  if (fail) { console.log('❌ weekly-news-retry tests FAILED'); process.exit(1); }
  console.log('✅ weekly-news-retry tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
