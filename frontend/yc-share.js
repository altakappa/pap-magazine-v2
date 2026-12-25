/* 윤철이 게임: 점수 자랑 카드 (2026-12-26)
   도메니코 "점수를 저장하면 인스타그램 스토리에 점수를 자랑할 수 있게".
   - 웹사이트는 인스타그램에 직접 글을 올릴 수 없다(인스타그램이 막아 둠). 그래서 스토리 크기(1080x1920) 그림을 만들고
     폰의 '공유' 창을 연다. 거기서 Instagram → 스토리를 고르면 된다.
   - 공유 창이 없는 기기(PC 등)는 그림을 보여 주고 저장하게 한다.
   - 공유 창은 '누른 바로 그 순간'에만 열 수 있어서, 그림은 점수 저장 직후 미리 만들어 둔다(prepare). */
(function(){
'use strict';
var W=1080,H=1920,FONT='-apple-system,"Apple SD Gothic Neo","Noto Sans KR","Malgun Gothic",system-ui,sans-serif';
var ready=null,seq=0;
function loadImg(src){return new Promise(function(res){if(!src)return res(null);var i=new Image();i.onload=function(){res(i)};i.onerror=function(){res(null)};i.src=src})}
function rr(c,x,y,w,h,r){c.beginPath();c.moveTo(x+r,y);c.arcTo(x+w,y,x+w,y+h,r);c.arcTo(x+w,y+h,x,y+h,r);c.arcTo(x,y+h,x,y,r);c.arcTo(x,y,x+w,y,r);c.closePath()}
function fit(c,s,size,max,weight){do{c.font=(weight||900)+' '+size+'px '+FONT;if(c.measureText(s).width<=max)break;size-=4}while(size>24);return size}
function txt(c,s,x,y,size,fill,stroke,lw,weight){c.font=(weight||900)+' '+size+'px '+FONT;c.textAlign='center';c.textBaseline='alphabetic';c.lineJoin='round';
  if(stroke){c.strokeStyle=stroke;c.lineWidth=lw;c.strokeText(s,x,y)}c.fillStyle=fill;c.fillText(s,x,y)}
function pill(c,s,cx,cy,size,bg,fg,padX){c.font='900 '+size+'px '+FONT;var w=c.measureText(s).width+(padX||56)*2,h=size*1.75;
  c.fillStyle=bg;rr(c,cx-w/2,cy-h/2,w,h,h/2);c.fill();c.fillStyle=fg;c.textAlign='center';c.textBaseline='middle';c.fillText(s,cx,cy+size*.04);c.textBaseline='alphabetic'}
function num(n){return String(Math.floor(n)).replace(/\B(?=(\d{3})+(?!\d))/g,',')}
/* 두 카드가 같이 쓰는 글자 자리 (인스타그램이 위 250, 아래 250쯤을 버튼으로 가려서 그 안쪽에만 쓴다) */
function words(c,o,ink,light){
  var name=String(o.name||'').slice(0,31);   // 인스타그램 아이디는 @ 포함 31자까지
  txt(c,'PAP MAGAZINE',W/2,250,38,ink,null,0,800);
  txt(c,o.title,W/2,345,fit(c,o.title,96,960),light,ink,18);
  txt(c,(name?name+'의 ':'내 ')+'최고 기록',W/2,432,fit(c,(name?name+'의 ':'내 ')+'최고 기록',50,900,800),ink,null,0,800);
  var s=num(o.score)+'점';txt(c,s,W/2,680,fit(c,s,250,940),light,ink,24);
  if(o.rank>0)pill(c,'전체 '+o.rank+'위',W/2,790,54,o.game==='slap'?ink:'#e0522f','#fff');
  txt(c,'너는 몇 점? 도전해봐!',W/2,1610,66,light,ink,14);
  pill(c,'pap-magazine.com/yc-games.html',W/2,1690,40,ink,'#fff',40);
}
function drawJelly(c,o,face){
  var g=c.createLinearGradient(0,0,0,1300);g.addColorStop(0,'#63b8ff');g.addColorStop(.6,'#bfe4ff');g.addColorStop(1,'#ffe9c4');c.fillStyle=g;c.fillRect(0,0,W,H);
  c.fillStyle='#ffe07a';c.beginPath();c.arc(905,900,80,0,7);c.fill();
  c.fillStyle='rgba(255,255,255,.9)';[[170,560,120,44],[250,530,90,50],[150,880,100,36],[225,862,64,36]].forEach(function(q){c.beginPath();c.ellipse(q[0],q[1],q[2],q[3],0,0,7);c.fill()});
  function pyr(x0,x1,ax,ay,a,b){c.fillStyle=a;c.beginPath();c.moveTo(x0,1300);c.lineTo(ax,ay);c.lineTo(x1,1300);c.fill();c.fillStyle=b;c.beginPath();c.moveTo(ax,ay);c.lineTo(x1,1300);c.lineTo(ax+(x1-ax)*.25,1300);c.fill()}
  pyr(-80,520,220,930,'#ecc893','#d4aa72');pyr(520,1180,860,980,'#f0d09d','#dab47c');
  g=c.createLinearGradient(0,1300,0,H);g.addColorStop(0,'#f9dca8');g.addColorStop(1,'#eab873');c.fillStyle=g;c.fillRect(0,1300,W,H-1300);
  c.fillStyle='rgba(255,255,255,.28)';c.fillRect(0,1470,W,70);
  c.fillStyle='rgba(90,60,30,.25)';c.beginPath();c.ellipse(540,1530,250,34,0,0,7);c.fill();
  // 선인장
  function cac(x,y,k){c.fillStyle='#3f9b57';rr(c,x-26*k,y-150*k,52*k,150*k,26*k);c.fill();rr(c,x-66*k,y-110*k,30*k,62*k,15*k);c.fill();c.fillRect(x-66*k,y-70*k,50*k,22*k);rr(c,x+36*k,y-130*k,30*k,62*k,15*k);c.fill();c.fillRect(x+16*k,y-92*k,50*k,22*k)}
  cac(150,1500,1.25);cac(950,1480,1);
  // 젤리 몸통 + 얼굴
  g=c.createRadialGradient(480,1320,20,540,1370,260);g.addColorStop(0,'#fff1dc');g.addColorStop(.45,'#f5cf9f');g.addColorStop(1,'#dba36a');
  c.fillStyle=g;c.beginPath();c.ellipse(540,1370,225,165,0,0,7);c.fill();
  c.fillStyle='#d99a61';c.beginPath();c.ellipse(450,1525,58,24,0,0,7);c.fill();c.beginPath();c.ellipse(630,1525,58,24,0,0,7);c.fill();
  if(face){var fw=370,fh=fw*face.naturalHeight/face.naturalWidth;c.drawImage(face,540-fw/2,1330-fh,fw,fh)}
  words(c,o,'#1d2b3a','#ffffff');
}
function drawSlap(c,o,face){
  c.fillStyle='#ff8fc0';c.fillRect(0,0,W,H);
  var g=c.createRadialGradient(540,900,100,540,900,1100);g.addColorStop(0,'rgba(255,255,255,.35)');g.addColorStop(1,'rgba(255,255,255,0)');c.fillStyle=g;c.fillRect(0,0,W,H);
  c.save();c.fillStyle='rgba(255,255,255,.22)';c.font='900 120px '+FONT;c.textAlign='center';
  [[150,560,-.25,'짝!'],[930,500,.2,'철썩!'],[120,1280,.18,'퍽!'],[960,1500,-.15,'짝!'],[200,1800,-.1,'찰싹!'],[900,1830,.12,'아야!']].forEach(function(q){c.save();c.translate(q[0],q[1]);c.rotate(q[2]);c.fillText(q[3],0,0);c.restore()});c.restore();
  // 사진 액자
  c.save();c.translate(540,1185);c.rotate(-.06);
  c.fillStyle='#2a1320';rr(c,-322,-300,644,644,46);c.fill();           // 그림자
  rr(c,-330,-330,660,660,46);c.fillStyle='#2a1320';c.fill();
  c.save();rr(c,-316,-316,632,632,34);c.clip();
  if(face){var sw=Math.min(face.naturalWidth,face.naturalHeight)*.86,sx=Math.max(0,Math.min(face.naturalWidth-sw,face.naturalWidth*.52-sw/2)),sy=Math.max(0,Math.min(face.naturalHeight-sw,face.naturalHeight*.305-sw*.46));
    c.drawImage(face,sx,sy,sw,sw,-316,-316,632,632)}else{c.fillStyle='#fff3f8';c.fillRect(-316,-316,632,632)}
  c.restore();c.restore();
  c.save();c.translate(835,930);c.rotate(.2);txt(c,'찰싹!',0,0,120,'#ffe44d','#2a1320',20);c.restore();
  words(c,o,'#2a1320','#ffffff');
}
function render(o){return loadImg(o.face).then(function(face){
  var cv=document.createElement('canvas');cv.width=W;cv.height=H;var c=cv.getContext('2d');
  (o.game==='slap'?drawSlap:drawJelly)(c,o,face);
  return new Promise(function(res){cv.toBlob(function(b){res(b)},'image/jpeg',.9)})})}
/* 점수를 저장한 직후에 부른다. 그림을 미리 만들어 둔다. */
function prepare(o){var my=++seq;ready=null;
  return render(o).then(function(b){if(my!==seq||!b)return null;
    var f=null;try{f=new File([b],'yooncheol-score.jpg',{type:'image/jpeg'})}catch(e){}
    if(ready&&ready.url)try{URL.revokeObjectURL(ready.url)}catch(e){}
    ready={blob:b,file:f,url:URL.createObjectURL(b)};return ready}).catch(function(){return null})}
function preview(host,r){host=host||document.body;var old=document.getElementById('ycs');if(old)old.remove();
  var d=document.createElement('div');d.id='ycs';d.style.cssText='position:absolute;inset:0;z-index:50;background:rgba(20,12,24,.92);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:14px;box-sizing:border-box;touch-action:auto;font-family:'+FONT;
  if(host===document.body)d.style.position='fixed';
  var im=document.createElement('img');im.src=r.url;im.alt='점수 자랑 카드';im.style.cssText='max-width:100%;max-height:62%;border-radius:14px;box-shadow:0 6px 24px rgba(0,0,0,.5);-webkit-touch-callout:default;user-select:auto;-webkit-user-select:auto';
  var p=document.createElement('p');p.textContent='이 그림을 저장해서 인스타그램 스토리에 올려줘. 폰에서는 그림을 길게 눌러도 저장돼.';p.style.cssText='margin:0;color:#fff;font-size:14px;font-weight:700;text-align:center;line-height:1.5;max-width:320px';
  var row=document.createElement('div');row.style.cssText='display:flex;gap:8px';
  var a=document.createElement('a');a.href=r.url;a.download='yooncheol-score.jpg';a.textContent='그림 저장';a.style.cssText='font-size:16px;font-weight:900;color:#fff;text-decoration:none;background:linear-gradient(90deg,#f58529,#dd2a7b,#8134af);padding:10px 18px;border-radius:999px';
  var x=document.createElement('button');x.type='button';x.textContent='닫기';x.style.cssText='font-size:16px;font-weight:900;color:#2a1320;background:#fff;border:0;padding:10px 18px;border-radius:999px';
  x.addEventListener('click',function(){d.remove()});
  row.appendChild(a);row.appendChild(x);d.appendChild(im);d.appendChild(p);d.appendChild(row);host.appendChild(d);return 'preview'}
/* 버튼을 누른 그 순간에 부른다. 돌려주는 값: shared(공유 창에서 보냄) / cancel(닫음) / preview(그림 보여 줌) / wait(아직 만드는 중) */
function go(host){var r=ready;if(!r)return Promise.resolve('wait');
  var ok=false;try{ok=!!(r.file&&navigator.share&&navigator.canShare&&navigator.canShare({files:[r.file]}))}catch(e){}
  if(!ok)return Promise.resolve(preview(host,r));
  return navigator.share({files:[r.file]}).then(function(){return 'shared'},function(e){return e&&e.name==='AbortError'?'cancel':preview(host,r)})}
window.YCShare={prepare:prepare,go:go,isReady:function(){return !!ready},_render:render};
})();
