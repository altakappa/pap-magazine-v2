/**
 * 윤철이 스도쿠 검사.
 *
 * 도메니코 (2027-01-01): "스도쿠 게임도 만들어줘" → 앱 링크를 주며
 *   "스도쿠 게임은 이런식으로 만들어주고 햄토리는 윤철이 얼굴로 바꿔줘"
 *   그 앱은 숫자 스도쿠가 아니라 색 구역 퍼즐(흔히 퀸즈, 스타 배틀)이다. 놀이 방식만 따르고 그림과 화면은 새로 만들었다.
 *
 * 지키려는 약속:
 *   1) 규칙: 가로줄·세로줄·색 구역마다 윤철이 한 명, 윤철이끼리는 대각선으로도 붙지 않는다.
 *   2) 내는 문제는 답이 딱 하나다. 이 검사는 게임의 풀이 코드를 믿지 않고, 여기서 따로 만든 풀이로 다시 센다.
 *   3) 색 구역은 끊어지지 않은 한 덩어리다.
 *   4) 오늘의 문제는 같은 날짜면 어느 기기에서나 같은 문제다 (시계에 따라 달라지지 않는다).
 *   5) 틀린 자리에 놓으면 하트가 줄고 3번이면 끝. 다 풀어야 순위표에 올린다.
 *   6) 순위는 인스타 아이디로, 20등까지, sudoku_scores 표에. 게임방에 카드가 있다.
 *
 * Run with `node tests/yc-sudoku.test.js` (wired into `npm test`).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const R = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
let pass = 0, fail = 0;
function t(name, ok) { if (ok) { pass++; } else { fail++; console.error('  ✗ ' + name); } }

const h = R('frontend/yc-sudoku.html');
const games = R('frontend/yc-games.html');
const pkg = R('package.json');
const js = (h.match(/<script>([\s\S]*?)<\/script>/) || [])[1] || '';
t('화면 안의 코드가 문법 오류 없이 읽힌다', (() => { try { new Function(js); return js.length > 5000; } catch (e) { return false; } })());

const logic = h.slice(h.indexOf('/*LOGIC-START*/'), h.indexOf('/*LOGIC-END*/'));
const QN = new Function(logic + ';return QN')();

// 게임 코드와 상관없이 따로 만든 풀이: 칸마다 "놓는다/안 놓는다"를 정해 가며 규칙을 직접 확인해 답을 2개까지 센다.
function independentCount(n, reg) {
  const placed = []; let found = 0;
  const ok = (y, x) => placed.every(([py, px]) => py !== y && px !== x && reg[py * n + px] !== reg[y * n + x] && !(Math.abs(py - y) <= 1 && Math.abs(px - x) <= 1));
  (function rec(y) { if (found >= 2) return; if (y === n) { found++; return; }
    for (let x = 0; x < n; x++) if (ok(y, x)) { placed.push([y, x]); rec(y + 1); placed.pop(); if (found >= 2) return; } })(0);
  return found;
}
function oneBlob(n, reg, g) { const idx = []; reg.forEach((v, i) => { if (v === g) idx.push(i); }); if (!idx.length) return false;
  const seen = new Set([idx[0]]), q = [idx[0]];
  while (q.length) { const i = q.pop(), y = Math.floor(i / n), x = i % n;
    [[y - 1, x], [y + 1, x], [y, x - 1], [y, x + 1]].forEach(([a, b]) => { if (a < 0 || b < 0 || a >= n || b >= n) return; const j = a * n + b; if (reg[j] === g && !seen.has(j)) { seen.add(j); q.push(j); } }); }
  return seen.size === idx.length; }

t('판 크기: 쉬움 5, 보통 7, 어려움 9, 오늘의 문제 8', QN.SIZE.easy === 5 && QN.SIZE.normal === 7 && QN.SIZE.hard === 9 && QN.SIZE.daily === 8);
for (const lv of ['easy', 'normal', 'daily', 'hard']) {
  const n = QN.SIZE[lv]; let made = true, uniq = true, solOk = true, blobs = true, all = true;
  for (let i = 0; i < 6; i++) { const g = QN.make(n, QN.rng(1000 + i * 17 + n)); if (!g) { made = false; continue; }
    if (independentCount(n, g.reg) !== 1) uniq = false;
    if (!QN.valid(n, g.reg, g.sol)) solOk = false;
    for (let k = 0; k < n; k++) if (!oneBlob(n, g.reg, k)) blobs = false;
    if (g.reg.length !== n * n || g.reg.some(v => !(v >= 0 && v < n))) all = false; }
  t(lv + ': 문제가 만들어진다', made);
  t(lv + ': 답이 딱 하나다 (따로 만든 풀이로 다시 셈)', uniq);
  t(lv + ': 게임이 가진 답이 규칙에 맞다', solOk);
  t(lv + ': 색 구역이 모두 한 덩어리이고 판을 빈틈없이 채운다', blobs && all);
}
t('규칙 확인: 대각선으로 붙은 자리는 틀린 것으로 본다', (() => { const n = 5, reg = []; for (let i = 0; i < 25; i++) reg.push(Math.floor(i / 5)); return QN.valid(n, reg, [0, 2, 4, 1, 3]) && !QN.valid(n, reg, [0, 1, 3, 2, 4]); })());
t('규칙 확인: 같은 색 구역에 두 명이면 틀린 것으로 본다', (() => { const n = 5, reg = new Array(25).fill(0).map((_, i) => i % 5); reg[0 * 5 + 0] = 2; return !QN.valid(n, reg, [0, 2, 4, 1, 3]); })());
t('오늘의 문제: 같은 날짜면 언제 만들어도 같은 문제', (() => { const k = QN.dayKey(new Date(2027, 0, 1)); const a = QN.make(8, QN.rng(k)), b = QN.make(8, QN.rng(k)); return JSON.stringify(a.reg) === JSON.stringify(b.reg) && JSON.stringify(a.sol) === JSON.stringify(b.sol); })());
t('오늘의 문제: 날짜가 다르면 다른 문제', JSON.stringify(QN.make(8, QN.rng(QN.dayKey(new Date(2027, 0, 1)))).reg) !== JSON.stringify(QN.make(8, QN.rng(QN.dayKey(new Date(2027, 0, 2)))).reg));
t('문제 만들기가 시계를 보지 않는다 (기기가 느려도 같은 문제)', !/Date\.now|performance\.now/.test(logic));

t('점수: 빨리 풀수록 높다', QN.score(7, 40, 0, 0) > QN.score(7, 120, 0, 0));
t('점수: 판이 클수록 높다', QN.score(9, 60, 0, 0) > QN.score(7, 60, 0, 0) && QN.score(7, 60, 0, 0) > QN.score(5, 60, 0, 0));
t('점수: 실수와 힌트는 깎는다', QN.score(7, 30, 1, 0) === QN.score(7, 30, 0, 0) - 150 && QN.score(7, 30, 0, 1) === QN.score(7, 30, 0, 0) - 200);
t('점수: 아무리 늦어도 다 풀면 100점은 받는다', QN.score(5, 99999, 2, 3) === 100);
t('별: 실수·힌트 없이 기준 시간 안이면 3개, 하나씩까지는 2개, 그 밖은 1개', QN.stars(7, QN.par(7), 0, 0) === 3 && QN.stars(7, QN.par(7) + 1, 0, 0) === 2 && QN.stars(7, 10, 1, 1) === 2 && QN.stars(7, 10, 2, 0) === 1 && QN.stars(7, 10, 0, 2) === 1);
t('스테이지가 올라갈수록 판이 커진다 (5칸에서 9칸까지)', QN.stageSize(1) === 5 && QN.stageSize(4) === 6 && QN.stageSize(9) === 7 && QN.stageSize(17) === 8 && QN.stageSize(29) === 9 && QN.stageSize(500) === 9);
t('스테이지 문제는 번호가 같으면 누구에게나 같은 판이다', (() => { const a = QN.make(QN.stageSize(12), QN.rng(770000 + 12)), b = QN.make(QN.stageSize(12), QN.rng(770000 + 12)); return JSON.stringify(a.reg) === JSON.stringify(b.reg) && h.includes('QN.rng(770000+stageNo)'); })());
t('스테이지 1~40 이 모두 만들어지고 답이 하나다', (() => { for (let s = 1; s <= 40; s++) { const n = QN.stageSize(s), g = QN.make(n, QN.rng(770000 + s)); if (!g || independentCount(n, g.reg) !== 1) return false; } return true; })());

t('틀린 자리에 놓으면 하트가 줄고 3번이면 끝난다 (밥 50그릇이 있으면 한 번 살릴 수 있다)', h.includes('MAXMISS=3') && h.includes('if(mistakes>=MAXMISS){if(!revived&&prog.rice>=50){') && h.includes('}else lose();return}') && h.includes('prog.rice-=50;saveProg();revived=true;mistakes=MAXMISS-1'));
t('한 번 누르면 바로 윤철이를 놓는다 (✕ 표시가 꺼져 있을 때)', h.includes("if(s===0||s===1)tryPlace(i);else sfx('tap')}") && h.includes('let xMode=false'));
t('✕ 표시를 켜면 누를 때 ✕가 찍히고, 찍힌 ✕를 다시 누르면 지워진다', h.includes("if(xMode){if(s===0)markX(i);else if(s===1){cell[i]=0;") && h.includes('id="xmode"'));
t('저절로 찍힌 ✕ 칸과 빨간 ✕ 칸은 눌러도 하트가 줄지 않는다', (() => { const m = h.match(/function tapCell\(i\)\{[\s\S]*?\n\$\('xmode'\)/); return !!m && (m[0].match(/tryPlace\(i\)/g) || []).length === 1 && m[0].includes('if(s===0||s===1)tryPlace(i)'); })());
t('맞게 놓으면 같은 줄·구역·둘레 칸에 ✕가 저절로 찍힌다', h.includes("if(yy===y||xx===x||reg[j]===g||(Math.abs(yy-y)<=1&&Math.abs(xx-x)<=1))cell[j]=2"));
t('손가락으로 그으면 ✕가 이어진다', h.includes("board.addEventListener('pointermove'") && h.includes('touch-action:none'));
t('오늘의 문제는 하루에 처음 푼 것만 점수로 친다', h.includes('counts=!dailyDone()') && h.includes("else if(mode==='daily'){if(counts){gained=sc;rice+=20;dailyWon()}else rice=0}"));
t('스테이지는 처음 깬 것만 점수로 친다 (같은 판을 되풀이해 점수를 불릴 수 없다)', h.includes('counts=!prog.stars[stageNo]') && h.includes("if(!old){gained=sc;if(stageNo===prog.stage)prog.stage=stageNo+1}"));
t('연습 판은 점수가 없다', h.includes('else{g=QN.make(arg||7);counts=false}'));
t('풀던 판을 기기에 저장하고 이어서 푼다', h.includes("localStorage.setItem('sudoku-save'") && h.includes('id="cont"') && h.includes('function resume()'));
t('못 푼 판은 점수를 주지 않고 순위표에도 올리지 않는다', h.includes('if(saving||score<=0)return') && /function lose\(\)\{st='over';M\.pause\(\);clearSave\(\);gained=0/.test(h) && h.includes('if(won&&gained>0)submitScore();else loadBoard()'));
t('윤철이 얼굴은 머리만 오려 낸 그림을 쓴다', h.includes('url(/yc-sudoku-heads.webp)') && fs.existsSync(path.join(__dirname, '..', 'frontend/yc-sudoku-heads.webp')) && fs.statSync(path.join(__dirname, '..', 'frontend/yc-sudoku-heads.webp')).size < 100 * 1024);
t('판 위의 윤철이는 동그라미 틀이 없고 둥둥 떠 있다', (() => { const m = h.match(/\.c \.yc\{[^}]*\}\n\.c \.yc b\{[^}]*\}/); return !!m && !/border-radius|border:/.test(m[0]) && m[0].includes('animation:float'); })());
t('얼굴 그림은 목 없이 얼굴만이다 (한 칸이 160x170, 다섯 표정이 한 줄)', h.includes('aspect-ratio:160/170') && h.includes('/500% 100% no-repeat'));
t('배경 노래: 도메니코가 준 노래 파일을 끊김 없이 반복한다 (2MB 아래)', h.includes("fetch('/yc-sudoku-song.mp3')") && h.includes('s.loopStart=M.a;s.loopEnd=M.b') && fs.existsSync(path.join(__dirname, '..', 'frontend/yc-sudoku-song.mp3')) && fs.statSync(path.join(__dirname, '..', 'frontend/yc-sudoku-song.mp3')).size < 2 * 1024 * 1024);
t('노래는 푸는 동안만 나오고, 끝나거나 메뉴로 가거나 화면을 떠나면 멈춘다', h.includes("st='over';M.pause();clearSave();newAch=[]") && /function lose\(\)\{st='over';M\.pause\(\)/.test(h) && h.includes("st='menu';M.pause();menu()") && h.includes('if(document.hidden){save();M.pause()}else musicOn()'));
t('소리 끄기 버튼이 노래도 끈다', h.includes("if(sound)musicOn();else M.pause()"));
t('움직임을 줄이는 설정을 켠 기기에서는 떠다니지 않는다', h.includes('@media (prefers-reduced-motion:reduce){.c .yc b,#face,#pic{animation:none}}'));
t('참고한 앱의 이름이나 캐릭터 말을 화면에 쓰지 않는다', !/hamdoku|hamster|햄스터|햄토리 /i.test(h.replace(/\/\*[\s\S]*?\*\//g, '')));
t('순위표는 sudoku_scores 표, 20등까지, 인스타 아이디만', h.includes('/rest/v1/sudoku_scores') && h.includes('rows.length>=20') && h.includes('function igId('));
t('순위표가 찌그러지지 않는다', h.includes('#ov>*{flex-shrink:0}'));
t('스토리 자랑과 전체화면이 다른 게임과 같은 부품을 쓴다', h.includes('/yc-share.js?v=2') && h.includes('/yc-full.js') && h.includes("YCShare.prepare({game:'sudoku'"));
t('검색에 안 잡히게 해 둔다', h.includes('<meta name="robots" content="noindex,nofollow">'));
t('게임방에 카드가 있고 순위 1~3등을 보여 준다', games.includes('href="/yc-sudoku.html"') && games.includes('id="topSudoku"') && games.includes("top3('sudoku_scores','topSudoku')"));
t('게임방은 한 줄에 카드 두 개, 아주 좁은 화면에서만 하나', games.includes('.cards{display:grid;grid-template-columns:1fr 1fr') && games.includes('@media (max-width:339px){.cards{grid-template-columns:1fr}}') && (games.match(/<a class="card"/g) || []).length === 5 && games.indexOf('<div class="cards">') < games.indexOf('<a class="card"'));
t('게임방 카드의 순위는 이름이 길어도 점수가 잘리지 않는다', games.includes('.top div span:last-child{flex:none}') && games.includes("b.textContent=(Number(v.score)||0)+'점'"));
t('연속으로 맞히면 보너스 점수가 붙고 틀리면 끊긴다', h.includes('combo++;if(combo>=2)bonus+=20*(combo-1)') && h.includes('cell[i]=4;combo=0;'));
t('힌트: 판마다 3번은 공짜, 그 뒤로는 밥 20그릇', h.includes('if(hintsLeft>0)hintsLeft--;else if(prog.rice>=20){prog.rice-=20;saveProg()}'));
t('타임어택: 3분, 틀리면 하트 대신 10초가 깎이고 힌트는 없다', h.includes('taLeft=180') && h.includes('taLeft=Math.max(0,taLeft-10)') && h.includes("if(st!=='play'||mode==='ta')return;const rows=[]"));
t('업적 12개와 칭호가 있다', (h.match(/\['[a-z0-9]+','[^']+','[^']+'\]/g) || []).length === 12 && h.includes("const TITLES=[[0,'새내기']"));
t('순위표는 쌓인 점수(누적)로 겨루고, 바로 윗사람까지 남은 점수를 보여 준다', h.includes('prog.total+=gained') && h.includes('score=prog.total') && h.includes("까지 '+(up.s-prog.total+1)+'점 남았어'") && h.includes('순위표 (누적 점수)'));
t('도전장: 깬 스테이지 번호가 담긴 링크를 보내고, 받은 사람은 그 판을 푼다', h.includes("location.origin+'/yc-sudoku.html?s='+stageNo") && h.includes("new URLSearchParams(location.search).get('s')") && h.includes("play('stage',d)"));
t('돈을 쓰게 하는 장치가 없다 (결제 관련 코드 없음)', !/paypal|portone|tosspayments|paddle|결제|구매/i.test(h));
t('숨김 표시가 어떤 모양 규칙에도 지지 않는다', h.includes('[hidden]{display:none!important}'));
t('npm test 에 이 테스트가 묶여 있다', pkg.includes('node tests/yc-sudoku.test.js'));

console.log(`\nyc-sudoku: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
