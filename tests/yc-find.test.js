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
t('목표 윤철이가 가려지면 앞의 윤철이를 옆으로 민다', h.includes('b1=tgt.y+sh*.8') && h.includes('s.x=left?L:R'));
t('틀리면 3초가 줄고, 맞히면 시간이 늘어난다', h.includes('timeL-=3') && h.includes('timeL=Math.min(TMAX,timeL+'));
t('화면 크기에 맞춰 그림판이 꽉 찬다 (2배로 커져 잘리던 것 방지)', h.includes('#g{position:fixed;left:0;top:0;width:100%;height:100%'));
t('순위표는 find_scores 표, 20등까지, 인스타 아이디만', h.includes('/rest/v1/find_scores') && h.includes('rows.length>=20') && h.includes('function igId('));
t('한 기기 한 줄로 저장한다 (더 낮은 점수로 덮어쓰지 않는 서버 규칙과 짝)', h.includes("SB+'?on_conflict=pid'") && h.includes('resolution=merge-duplicates'));
t('순위표의 아이디를 누르면 그 인스타로 간다', h.includes("'https://www.instagram.com/'+ig+'/'"));
t('스토리 자랑과 전체화면이 다른 게임과 같은 부품을 쓴다', h.includes('/yc-share.js?v=2') && h.includes('/yc-full.js') && h.includes("YCShare.prepare({game:'find'"));
t('끝 화면: 다시하기, 스토리 자랑, 그 아래 @pap_magazine', h.includes('다시하기') && h.includes('스토리 자랑') && h.indexOf('id="share"') < h.indexOf('id="pap"') && h.includes('https://www.instagram.com/pap_magazine/'));
t('음악은 달리기와 같은 방식(빈 소리 없이 반복)', h.includes('createBufferSource') && h.includes('loopEnd') && h.includes('yc-jelly-jump.mp3'));
t('검색에 안 잡히게 해 둔다 (다른 게임과 같게)', h.includes('<meta name="robots" content="noindex,nofollow">'));
t('게임방에 카드가 있고 순위 1~3등을 보여 준다', games.includes('href="/yc-find.html"') && games.includes('id="topFind"') && games.includes("top3('find_scores','topFind')"));
t('게임방 카드는 새 그림 파일 없이 달리기 게임의 표정 그림만 쓴다', games.includes('.art.find') && /\.art\.find \.p i\{[^}]*url\(\/yc-run3d-faces\.webp\)/.test(games));
t('npm test 에 이 테스트가 묶여 있다', pkg.includes('node tests/yc-find.test.js'));

console.log(`\nyc-find: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
