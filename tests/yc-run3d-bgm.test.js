'use strict';
/**
 * 윤철이 달리기: 배경 음악이 끊기지 않는다 (2026-12-30 도메니코 "게임 중간에 노래가 끊겨").
 *
 * 실측: yc-jelly-jump.mp3 는 88.3초인데 끝의 2.85초가 빈 소리다. <audio loop> 는 그 빈 소리까지 돌려서
 * 한 바퀴(약 88초)마다 3초쯤 노래가 비었다. 또 차·비행기 때 <audio> 의 playbackRate 를 바꾸면
 * 브라우저가 음높이를 지키려고 소리를 잘라 붙여 폰에서 뚝뚝 끊겨 들린다.
 * 고친 방식: 음악을 WebAudio 로 풀어 빈 소리를 잘라 낸 구간만 이음매 없이 돌린다.
 * 브라우저에서 잰 값: 이음매의 빈 소리 최대 0.02초, 속도를 바꿀 때 빈 소리 0.
 *
 * Run with `node tests/yc-run3d-bgm.test.js` (wired into `npm test`).
 */
const fs = require('fs');
const path = require('path');
const R = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let pass = 0, fail = 0;
function t(n, ok, x) { if (ok) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x ? '  — ' + x : '')); } }

console.log('\n=== 윤철이 달리기 배경 음악 ===');
const h = R('frontend/yc-run3d.html');
t('음악을 WebAudio 버퍼로 돌린다 (loop)', /createBufferSource\(\)/.test(h) && /s\.loop=true;s\.loopStart=M\.a;s\.loopEnd=M\.b/.test(h));
t('앞뒤 빈 소리를 잘라 loop 구간을 정한다', /Math\.abs\(d\[i\]\)<\.004/.test(h) && /Math\.abs\(d\[j\]\)<\.004/.test(h) && /M\.b=\(j\+1\)\/b\.sampleRate/.test(h));
t('<audio> 의 playbackRate 를 게임 중에 바꾸지 않는다', !/bgm\.playbackRate/.test(h) && !/\.el\.playbackRate/.test(h));
t('속도는 버퍼 소스에서 부드럽게 바꾼다', /playbackRate\.setTargetAtTime\(r,actx\.currentTime,\.12\)/.test(h) && /M\.setRate\(flying\?1\.3:riding\|\|\(play&&P\.rage>0\)\?1\.18:1\)/.test(h));
t('효과음과 음악이 같은 AudioContext 를 쓴다', /function beep\([^)]*\)\{if\(!sound\)return;try\{if\(!actxGet\(\)\)return;/.test(h) && (h.match(/new AC\(\)/g) || []).length === 1);
t('멈췄다 다시 틀면 이어서 나온다 (위치 기억)', /pause\(\)\{M\.on=false;if\(M\.src\)\{M\.sync\(\)/.test(h) && /s\.start\(0,M\.a\+M\.pos%\(M\.b-M\.a\)\)/.test(h));
t('소스를 겹쳐 틀지 않는다', /start\(\)\{if\(M\.src\|\|!M\.buf\)return;/.test(h));
t('아이폰 무음 스위치: audioSession 이 있으면 playback 으로', /navigator\.audioSession\)navigator\.audioSession\.type='playback'/.test(h));
t('풀기에 실패하면 예전 <audio> 로 튼다', /\.catch\(\(\)=>\{M\.wa=false;if\(M\.on\)M\.play\(\)\}\)/.test(h));
t('죽을 때·음소거·화면이 가려질 때 멈춘다', (h.match(/M\.pause\(\)/g) || []).length >= 3);
const mp3 = fs.statSync(path.join(__dirname, '..', 'frontend/yc-jelly-jump.mp3'));
t('음악 파일이 그대로 있다', mp3.size > 100000);
const pkg = R('package.json');
t('npm test 에 이 테스트가 묶여 있다', pkg.includes('node tests/yc-run3d-bgm.test.js'));
console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
