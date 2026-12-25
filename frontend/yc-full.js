/* 윤철이 게임: 전체화면 버튼 (2026-12-26)
   도메니코 "전체화면모드는 안되나?" → "전부 다 되게".
   - 안드로이드·컴퓨터: 버튼을 누르면 진짜 전체화면(Fullscreen API).
   - 아이폰 사파리: 애플이 웹페이지 전체화면을 막아 뒀다. 버튼을 누르면 "홈 화면에 추가" 방법을 알려 준다.
   - 홈 화면 아이콘으로 연 경우·앱스토어 앱: 이미 꽉 찬 화면이라 버튼을 숨긴다. */
(function(){
'use strict';
var d=document,el=d.documentElement;
function inApp(){try{return !!window.Capacitor||navigator.standalone===true||matchMedia('(display-mode: standalone)').matches||matchMedia('(display-mode: fullscreen)').matches}catch(e){return false}}
var installed=inApp();   // 처음 한 번만 본다(전체화면에 들어가면 display-mode 가 바뀌어서)
function can(){return !!((el.requestFullscreen||el.webkitRequestFullscreen)&&(d.fullscreenEnabled||d.webkitFullscreenEnabled))}
function on(){return !!(d.fullscreenElement||d.webkitFullscreenElement)}
function isIOS(){return /iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1)}
var timer=0;
function toast(host,text){host=host||d.body;var o=d.getElementById('ycf');if(o)o.remove();clearTimeout(timer);
  var t=d.createElement('div');t.id='ycf';t.textContent=text;
  t.style.cssText='position:'+(host===d.body?'fixed':'absolute')+';left:50%;bottom:64px;transform:translateX(-50%);z-index:60;width:max-content;max-width:min(86%,320px);box-sizing:border-box;background:rgba(29,43,58,.94);color:#fff;font:700 13px/1.55 -apple-system,"Apple SD Gothic Neo","Noto Sans KR",system-ui,sans-serif;padding:10px 14px;border-radius:12px;text-align:center;box-shadow:0 4px 16px rgba(0,0,0,.35)';
  t.addEventListener('click',function(){t.remove()});host.appendChild(t);timer=setTimeout(function(){t.remove()},7000)}
function attach(btn,host){if(!btn)return;
  if(installed){btn.hidden=true;return}
  btn.hidden=false;
  if(can()){var label=function(){btn.textContent=on()?'전체화면 끝':'전체화면'};label();
    btn.addEventListener('click',function(){try{
      if(on())(d.exitFullscreen||d.webkitExitFullscreen).call(d);
      else{var p=(el.requestFullscreen||el.webkitRequestFullscreen).call(el,{navigationUI:'hide'});if(p&&p.catch)p.catch(function(){})}}catch(e){}});
    d.addEventListener('fullscreenchange',label);d.addEventListener('webkitfullscreenchange',label);return}
  btn.textContent='전체화면';
  btn.addEventListener('click',function(){toast(host,isIOS()
    ?'아이폰은 사파리에서 공유 버튼(네모에 위 화살표)을 누르고 "홈 화면에 추가"를 하면 전체화면이 돼.'
    :'이 브라우저는 전체화면이 안 돼. 메뉴에서 "홈 화면에 추가"를 해봐.')})}
window.YCFull={attach:attach,toast:toast,installed:installed};
})();
