/**
 * 윤철이를 찾아라 (숨은그림 찾기) 게임 화면 검사.
 *
 * 도메니코 (2026-12-31): "정윤철 숨은그림 찾기 게임 만들어줘"
 *   고른 것: 수많은 윤철이 속에서 목표 윤철이 찾기 / 지금 3D 캐릭터 재사용 / 다른 게임과 똑같이(게임방, 순위, 자랑).
 *
 * 지키려는 약속:
 *   1) 새 그림 파일을 만들지 않고 달리기 게임의 3D 몸(yc-jelly-char.glb)과 표정 그림을 그대로 쓴다.
 *   2) 목표와 윗옷, 바지, 표정이 모두 같은 윤철이는 한 판에 한 명뿐이다.
 *   3) 윤철이가 작아지는 판에서는 표정만 다른 가짜를 넣지 않는다 (작은 얼굴은 구별이 안 돼 억울하다).
 *   4) 순위는 인스타 아이디로, 20등까지, 다른 게임과 같은 서버의 find_scores 표에.
 *   5) 게임방 첫 화면에 카드가 있다.
 *
 * 도메니코 (2027-01-01): "왼쪽위에 윤철이 표정이 알아보기 힘들어. 재미요소를 극대화해줘"
 *   6) 목표 카드에 얼굴만 크게 확대한 칸이 있고, 판이 시작될 때 목표를 가운데에 크게 보여 준다.
 *   7) 재미 장치: 연속 배수, 말풍선, 걷는 판·정전 판·물구나무 판, PAP 로고, 힌트, 윗사람 따라잡기, 끝나면 정답 보여 주기.
 *   8) 정전 판에서 어두운 곳을 눌렀다고 틀린 것으로 치지 않는다 (불빛만 옮긴다).
 *
 * Run with `node tests/yc-find.test.js` (wired into `npm test`).
 */
'use strict';
const fs = require('fs');
const path = require('path');
const R = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
let pass = 0, fail = 0;
function t(name, ok) { if (ok) { pass++; } else { fail++; console.error('  ✗ ' + name); } }

const h = R('frontend/yc-find.html');
const games = R('frontend/yc-games.html');
const pkg = R('package.json');
const js = (h.match(/<script>([\s\S]*?)<\/script>/) || [])[1] || '';

t('화면 안의 코드가 문법 오류 없이 읽힌다', (() => { try { new Function(js); return js.length > 5000; } catch (e) { return false; } })());
t('달리기 게임의 3D 몸 파일을 그대로 쓴다', h.includes("fetch('/yc-jelly-char.glb") && fs.existsSync(path.join(__dirname, '..', 'frontend/yc-jelly-char.glb')));
t('달리기 게임의 표정 그림을 그대로 쓴다', h.includes("loadImg('/yc-run3d-faces.webp')") && fs.existsSync(path.join(__dirname, '..', 'frontend/yc-run3d-faces.webp')));
t('three.js 없이 이 화면에서 직접 그린다 (무거운 파일을 안 받는다)', !h.includes('yc-three') && h.includes("getContext('webgl'"));
t('3D 를 못 그리는 기기에서는 멈추지 않고 안내를 보여 준다', h.includes('이 기기에서는 윤철이를 그릴 수 없어'));
t('윗옷 9색, 바지 4색, 표정 5개', /const COLORS=\[null(,'#[0-9a-f]{6}'){8}\]/.test(h) && /PANTS=\[null(,'#[0-9a-f]{6}'){3}\]/.test(h) && h.includes('NF=5'));
t('목표와 셋 다 같은 가짜는 만들지 않고, 작은 판에서는 표정만 다른 가짜도 만들지 않는다', h.includes('while(c===tc&&p===tp&&(f===tf||!big))'));
t('목표 윤철이가 가려지면 앞의 윤철이를 옆으로 민다 (물구나무 선 목표도)', h.includes('b1=tgt.y+sh*(tgt.up?1:.8)') && h.includes('s.x=left?L:R'));
t('틀리면 3초가 줄고, 맞히면 시간이 늘어난다', h.includes('timeL-=3') && h.includes('timeL=Math.min(TMAX,timeL+'));
t('화면 크기에 맞춰 그림판이 꽉 찬다 (2배로 커져 잘리던 것 방지)', h.includes('#g{position:fixed;left:0;top:0;width:100%;height:100%'));
t('순위표는 find_scores 표, 20등까지, 인스타 아이디만', h.includes('/rest/v1/find_scores') && h.includes('rows.length>=20') && h.includes('function igId('));
t('한 기기 한 줄로 저장한다 (더 낮은 점수로 덮어쓰지 않는 서버 규칙과 짝)', h.includes("SB+'?on_conflict=pid'") && h.includes('resolution=merge-duplicates'));
t('순위표의 아이디를 누르면 그 인스타로 간다', h.includes("'https://www.instagram.com/'+ig+'/'"));
t('스토리 자랑과 전체화면이 다른 게임과 같은 부품을 쓴다', h.includes('/yc-share.js?v=2') && h.includes('/yc-full.js') && h.includes("YCShare.prepare({game:'find'"));
t('끝 화면: 다시하기, 스토리 자랑, 그 아래 @pap_magazine', h.includes('다시하기') && h.includes('스토리 자랑') && h.indexOf('id="share"') < h.indexOf('id="pap"') && h.includes('https://www.instagram.com/pap_magazine/'));
t('배경음악은 가사를 살린 새 노래 파일을 쓴다 (달리기·젤리 점프 노래와 다른 파일)', h.includes("fetch('/yc-find-song.mp3')") && !h.includes('yc-jelly-jump.mp3') && fs.existsSync(path.join(__dirname, '..', 'frontend/yc-find-song.mp3')));
t('노래는 끝의 빈 소리를 잘라 끊김 없이 반복한다', h.includes('createBufferSource') && h.includes('s.loopStart=M.a;s.loopEnd=M.b'));
t('노래 속도를 바꾸지 않는다 (목소리 높이가 변하지 않게)', !/M\.setRate\(/.test(h.replace('setRate(r){', '')));
t('노래 파일은 1.5MB 아래다', fs.statSync(path.join(__dirname, '..', 'frontend/yc-find-song.mp3')).size < 1.5 * 1024 * 1024);
t('시작 화면에 윤철이 영상이 소리 없이 반복된다 (아이폰에서 전체화면으로 튀지 않게)', /<video id="hero"[^>]*autoplay muted loop playsinline/.test(h) && fs.existsSync(path.join(__dirname, '..', 'frontend/yc-find-hero.mp4')) && fs.existsSync(path.join(__dirname, '..', 'frontend/yc-find-hero.jpg')));
t('시작 화면 영상은 1MB 아래다 (휴대폰 데이터 아끼기)', fs.statSync(path.join(__dirname, '..', 'frontend/yc-find-hero.mp4')).size < 1024 * 1024);
t('게임이 시작되면 영상을 멈춘다', /function start\(\)\{heroOn\(false\)/.test(h));
t('검색에 안 잡히게 해 둔다 (다른 게임과 같게)', h.includes('<meta name="robots" content="noindex,nofollow">'));
t('게임방에 카드가 있고 순위 1~3등을 보여 준다', games.includes('href="/yc-find.html"') && games.includes('id="topFind"') && games.includes("top3('find_scores','topFind')"));
t('게임방 카드는 새 그림 파일 없이 달리기 게임의 표정 그림만 쓴다', games.includes('.art.find') && /\.art\.find \.p i\{[^}]*url\(\/yc-run3d-faces\.webp\)/.test(games));
t('목표 카드: 얼굴 확대 칸과 온몸 칸을 따로 그린다', h.includes('drawHead(g,tgt.c,tgt.f,0,0,168)') && h.includes('drawYc(g,tgt.c,tgt.p,tgt.f,168,0,120,168)'));
t('얼굴 확대 그림은 3D 몸에서 얼굴만 따로 크게 찍는다 (작은 그림을 늘리지 않는다)', h.includes('HEAD=shot(HRECT,HS*2,HS*2,HS,HS)'));
t('판이 시작될 때 가운데 안내판을 보여 주고 그동안 시간은 안 간다', h.includes("ph='poster'") && /if\(ph==='poster'\)\{pt-=dt;/.test(h) && /else\{timeL-=dt;roundT\+=dt;/.test(h));
t('목표 카드를 누르면 크게 다시 본다', h.includes("$('tg').addEventListener('pointerdown'"));
t('연속으로 맞히면 점수 배수가 붙고 틀리면 끊긴다', h.includes('mult=1+Math.min(streak,8)*.25') && /function miss\(s\)\{[^}]*streak=0/.test(h));
t('틀리면 그 윤철이가 말풍선으로 대답한다', h.includes('bubbles.push({s,txt:LINES[rnd(LINES.length)]'));
t('걷는 판, 정전 판, 물구나무 판이 있다', h.includes('function modeOf(l)') && h.includes("w:'🚶") && h.includes("d:'🔦") && h.includes("u:'🙃"));
t('처음 세 판은 보통 판이다 (규칙을 익히는 동안 변칙 없음)', (() => { const m = h.match(/function modeOf\(l\)\{[^\n]*\}/); if (!m) return false; const f = new Function(m[0] + ';return modeOf'); const g = f(); return g(1) === 'n' && g(2) === 'n' && g(3) === 'n' && g(4) === 'w' && g(5) === 'd' && g(7) === 'u'; })());
t('정전 판: 어두운 곳을 누르면 불빛만 옮기고, 불빛 안을 톡 쳐야 고른다', h.includes('if(!inL){light.x=x;light.y=y}return}') && h.includes("if(mode==='d'&&p.inL&&!p.moved&&performance.now()-p.t<450)sel(p.x,p.y)"));
t('PAP 로고를 누르면 시간과 점수를 주고 연속은 안 끊긴다', /gotLogo\+\+;timeL=Math\.min\(TMAX,timeL\+3\);score\+=100/.test(h) && fs.existsSync(path.join(__dirname, '..', 'frontend/yc-run3d-logo.webp')));
t('돋보기 힌트: 목표가 그 동그라미 안에 있다', h.includes("$('hint').addEventListener('click'") && h.includes('hintX=tgt.x+sw/2+(Math.random()-.5)*hintR*1.1'));
t('순위표의 바로 윗사람까지 몇 점 남았는지 보여 준다', h.includes('function updRival(check)') && h.includes('rivals=lastRows.filter(v=>!v.me)'));
t('시간이 끝나면 어디 있었는지 보여 주고 나서 끝 화면', h.includes("ph='reveal'") && /else if\(ph==='reveal'\)\{pt\+=dt;if\(pt>=1\.6\)over\(\)\}/.test(h));
t('내 최고 기록을 기기에 기억한다 (순위표가 안 돼도)', h.includes("localStorage.setItem('find-best'"));
t('그림판에서 화면이 끌려 움직이지 않는다 (정전 판에서 손가락으로 비출 때)', h.includes('touch-action:none'));
t('순위표가 찌그러지지 않는다 (화면이 짧으면 내려서 본다, 줄 높이를 줄이지 않는다)', h.includes('#ov>*{flex-shrink:0}') && !/#boardList\{[^}]*max-height/.test(h));
t('순위표에 제목이 있고 내 줄은 테두리로 표시한다', h.includes('id="bt"') && /#boardList li\.me\{[^}]*outline/.test(h));
t('설명은 네 줄 목록이고, 끝 화면에서는 숨는다', (h.match(/<ul id="desc">[\s\S]*?<\/ul>/) || [''])[0].split('<li>').length === 5 && h.includes('#desc[hidden]{display:none}'));
t('npm test 에 이 테스트가 묶여 있다', pkg.includes('node tests/yc-find.test.js'));

console.log(`\nyc-find: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
