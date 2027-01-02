/**
 * 인스타 스튜디오 — tests/insta-studio.test.js (2026-12-07 신설)
 *
 * 도메니코: "PAP와 페퍼릿의 레이아웃을 이미지나 영상위에 얹어서 인스타그램에
 * 올리는 어플리케이션이야."
 *
 * 합성 엔진은 이미 있었다(instaComposite·videoOverlay·igPublish). 새로 생긴 것은
 * ① 브랜드 선택 ② 아무 파일 업로드 ③ 폰 화면 ④ 사람이 누르는 게시 버튼이다.
 *
 * 여기서 지키는 것:
 *   ① 로고 캐시가 브랜드를 섞지 않는다 — 고친 실제 버그다
 *   ② 로고 좌표는 한 곳에서만 계산한다 (이미지 = 영상 = 미리보기)
 *   ③ 클램프 범위가 관리자 모달과 같다
 *   ④ 페퍼릿은 게시가 막혀 있다 (토큰이 없다)
 *   ⑤ 임의 경로·외부 URL 을 받지 않는다
 *   ⑥ 자동 게시 경로가 없다 — 크론이 publish 를 부르지 않는다
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const R = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

let pass = 0, fail = 0;
function t(n, cond, d) {
  if (cond) { pass++; console.log('  ✓', n); }
  else { fail++; console.log('  ✗', n); if (d !== undefined) console.log('     ', d); }
}

const BL = require(path.join(ROOT, 'api/_lib/brandLayout.js'));
const { NUM_RANGES } = require(path.join(ROOT, 'api/_lib/instaLogoSettings.js'));
const COMP = R('api/_lib/instaComposite.js');
const RENDER = R('api/admin/studio/render.js');
const PUBLISH = R('api/admin/studio/publish.js');
const UPLOAD = R('api/admin/studio/upload-url.js');
const UI = R('frontend/insta-studio.html');

async function main() {
  console.log('\n[1] 브랜드 표');
  {
    const keys = BL.listBrands().map((b) => b.key);
    t('PAP 와 페퍼릿 둘 다 있다', keys.indexOf('pap') >= 0 && keys.indexOf('pepperit') >= 0, keys.join(','));
    t('PAP 은 게시 가능', BL.canPublish('pap') === true);
    /* 페퍼릿 계정 토큰이 없다 — 도메니코 2026-12-07 "게시는 에디터가 직접". */
    t('페퍼릿은 게시 불가', BL.canPublish('pepperit') === false);
    t('모르는 브랜드는 게시 불가', BL.canPublish('nope') === false && BL.canPublish('') === false);
    t('모르는 브랜드는 PAP 로 떨어진다', BL.resolveStudioOpts({ brand: 'nope' }).brand === 'pap');
    t('판형 넷', BL.listAspects().map((a) => a.key).join(',') === '4:5,3:4,1:1,9:16',
      BL.listAspects().map((a) => a.key).join(','));
    /* 페퍼릿 현행 메인 템플릿이 1080×1440 이라 3:4 가 필요하다. */
    t('페퍼릿 기본 판형은 3:4', BL.resolveStudioOpts({ brand: 'pepperit' }).aspect === '3:4');
    t('PAP 기본 판형은 4:5', BL.resolveStudioOpts({ brand: 'pap' }).aspect === '4:5');
  }

  console.log('\n[2] 로고 URL — 브랜드별로 다르다');
  {
    const pap = BL.logoUrl('pap'), pep = BL.logoUrl('pepperit');
    t('PAP 로고', /pap-logo-white\.png$/.test(pap), pap);
    /* 레이아웃 폴더의 마크(흰 외곽선)를 쓴다 — 웹사이트용 로고와 다른 파일이다. */
    t('페퍼릿 로고', /pepperit-mark-pink\.png$/.test(pep), pep);
    t('서로 다르다', pap !== pep);
    t('핑크 변형', /pepperit-mark-pink\.png$/.test(BL.logoUrl('pepperit', 'pink')));
    t('흰 변형은 없다 — 핑크로 돌아간다 (2026-12-11 삭제)', /pepperit-mark-pink\.png$/.test(BL.logoUrl('pepperit', 'white')));
    t('모르는 변형은 기본 로고', BL.logoUrl('pepperit', 'nope') === pep);
    t('https 절대주소', /^https:\/\//.test(pap));
  }

  console.log('\n[3] 클램프 범위가 관리자 모달과 같다');
  {
    /* 두 군데에 따로 적으면 한쪽에서 통과한 값이 다른 쪽에서 잘린다. */
    const hi = BL.resolveStudioOpts({ brand: 'pap', logoPct: 9e9, padPct: 9e9, imgScale: 9e9, offsetX: 9e9, offsetY: 9e9, logoAlpha: 9e9 });
    const lo = BL.resolveStudioOpts({ brand: 'pap', logoPct: -9e9, padPct: -9e9, imgScale: -9e9, offsetX: -9e9, offsetY: -9e9, logoAlpha: -9e9 });
    Object.keys(NUM_RANGES).forEach((k) => {
      t(k + ' 상한 = ' + NUM_RANGES[k].max, hi[k] === NUM_RANGES[k].max, hi[k]);
      t(k + ' 하한 = ' + NUM_RANGES[k].min, lo[k] === NUM_RANGES[k].min, lo[k]);
    });
    const d = BL.resolveStudioOpts({ brand: 'pap', logoPct: 'x', imgScale: null });
    t('숫자가 아니면 브랜드 기본값', d.logoPct === 15 && d.imgScale === 100, JSON.stringify(d));
  }

  console.log('\n[4] 이미지와 영상의 캔버스 크기');
  {
    const img = BL.resolveStudioOpts({ brand: 'pap', aspect: '4:5', media: 'image' });
    const vid = BL.resolveStudioOpts({ brand: 'pap', aspect: '4:5', media: 'video' });
    t('이미지는 2160×2700', img.W === 2160 && img.H === 2700);
    /* 영상을 2160 으로 재인코딩하면 함수 시간이 몇 배로 뛴다 — 인스타가 어차피 줄인다. */
    t('영상은 1080×1350', vid.W === 1080 && vid.H === 1350);
    const sq = BL.resolveStudioOpts({ aspect: '1:1' });
    t('1:1 은 정사각', sq.W === sq.H);
    const rl = BL.resolveStudioOpts({ aspect: '9:16', media: 'video' });
    t('9:16 영상은 1080×1920', rl.W === 1080 && rl.H === 1920);
    t('기본 판형은 4:5', BL.resolveStudioOpts({}).aspect === '4:5');
  }

  console.log('\n[5] 로고 캐시가 브랜드를 섞지 않는다 (고친 버그)');
  {
    /* 종전 코드는 _rawLogoPromise 하나에 담아, 처음 부른 로고가 프로세스 수명
       내내 재사용됐다. 람다 하나가 여러 요청을 처리하므로 "페퍼릿을 골랐는데
       PAP 로고" 가 들쭉날쭉 재현됐을 것이다. */
    const realFetch = global.fetch;
    const seen = [];
    /* Buffer.from(str).buffer 는 Node 의 **공용 풀 전체**를 돌려준다 — 두 로고가
       같은 풀에 들어가 바이트가 똑같아 보인다. 독립 ArrayBuffer 를 만든다. */
    const bytes = (s2) => {
      const u = new TextEncoder().encode(s2);
      return u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength);
    };
    global.fetch = async (url) => {
      seen.push(String(url));
      return { ok: true, arrayBuffer: async () => bytes('LOGO:' + url) };
    };
    try {
      delete require.cache[require.resolve(path.join(ROOT, 'api/_lib/instaComposite.js'))];
      const IC = require(path.join(ROOT, 'api/_lib/instaComposite.js'));
      const a = await IC.getRawLogo('https://x.test/pap.png');
      const b = await IC.getRawLogo('https://x.test/pepperit.png');
      const a2 = await IC.getRawLogo('https://x.test/pap.png');
      t('URL 이 다르면 바이트도 다르다', a.toString() !== b.toString(), a.toString() + ' vs ' + b.toString());
      t('페퍼릿 요청에 페퍼릿을 받는다', /pepperit/.test(b.toString()));
      t('같은 URL 은 다시 받지 않는다 (캐시)', seen.length === 2, seen.join(' '));
      t('캐시가 같은 버퍼를 돌려준다', a === a2);
    } finally {
      global.fetch = realFetch;
      delete require.cache[require.resolve(path.join(ROOT, 'api/_lib/instaComposite.js'))];
    }
    t('URL 별 Map 캐시를 쓴다', /const _logoCache = new Map\(\)/.test(COMP));
    t('단일 프라미스 캐시가 남아 있지 않다', !/let _rawLogoPromise/.test(COMP));
  }

  console.log('\n[6] 로고 좌표는 한 곳에서만 (이미지 = 영상)');
  {
    /* instaComposite 머리말이 적어 둔 사고: 텔레그램 이미지 ≠ ZIP 이미지.
       같은 규칙을 두 군데 적었기 때문이었다. 영상 오버레이가 세 번째 사본이
       되지 않게 계산은 _logoLayer 하나에만 둔다. */
    t('_logoLayer 가 있다', /async function _logoLayer\(logoRaw, L, o\)/.test(COMP));
    t('logoOverlayPng 가 _logoLayer 를 쓴다',
      /async function logoOverlayPng[\s\S]{0,400}_logoLayer\(logoRaw, L, o\)/.test(COMP));
    t('_composeBase 도 _logoLayer 를 쓴다',
      /_composeBase[\s\S]{0,2000}const logoLayer = await _logoLayer\(logoRaw, L, o\)/.test(COMP));
    /* 로고 폭·위치 식이 파일에 단 한 번만 적혀 있어야 한다. */
    t('로고 폭 식이 한 번만', (COMP.match(/L\.W \* \(o\.logoPct \/ 100\)/g) || []).length === 1);
    t('로고 상단 식이 한 번만', (COMP.match(/L\.H - logoH - padY/g) || []).length === 1);
    t('여백을 픽셀로 푸는 곳도 한 곳씩',
      (COMP.match(/const padY = /g) || []).length === 1 && (COMP.match(/const padX = /g) || []).length === 1);
    t('logoOverlayPng 를 export 한다', /logoOverlayPng,/.test(COMP));
    const IC2 = require(path.join(ROOT, 'api/_lib/instaComposite.js'));
    t('export 가 실제로 함수다', typeof IC2.logoOverlayPng === 'function');
  }

  console.log('\n[7] 미리보기와 서버가 같은 식을 쓴다');
  {
    /* 화면에서 조절한 그림과 올라가는 그림이 달라지면 이 앱은 쓸 수 없다. */
    t('서버 layout: cover-fit × imgScale',
      /Math\.max\(W \/ iw, H \/ ih\) \* \(imgScale \/ 100\)/.test(COMP));
    t('화면 layout: 같은 식',
      /Math\.max\(W\/iw, H\/ih\) \* \(\(o\.imgScale>0\?o\.imgScale:100\)\/100\)/.test(UI));
    t('화면 offset: 캔버스 비율', /\(o\.offsetX\/100\)\*W/.test(UI) && /\(o\.offsetY\/100\)\*H/.test(UI));
    t('화면 로고 폭: W × logoPct/100', /W\*\(opts\.logoPct\/100\)/.test(UI));
    t('화면 로고 자리: 앵커를 서버와 같은 규칙으로 푼다',
      /\/-left\$\/\.test\(a\) \? Math\.round\(W\*\(o\.padXPct\/100\)\)/.test(UI)
      && /\/\^top\/\.test\(a\)\s+\? Math\.round\(H\*\(o\.padPct\/100\)\)\s+: Math\.round\(H-lh-H\*\(o\.padPct\/100\)\)/.test(UI));
    /* 종전 2차(t²) 램프는 실측 곡선으로 바뀌었다 — 값 대조는 [14] 가 한다. */
    t('화면 스크림도 서버와 같은 곡선 함수를 쓴다', /peak\*scrimCurve\(t, o\.scrimKnee, o\.scrimPow\)/.test(UI) && /peak \* scrimCurve\(t, o\.scrimKnee, o\.scrimPow\)/.test(COMP));
    t('왜 같아야 하는지 주석이 있다', /미리보기와 결과물이 다르다/.test(UI));
  }

  console.log('\n[8] 게시는 사람이 누를 때만 · 브랜드 게이트');
  {
    t('publish 가 brandLayout.canPublish 를 본다', /canPublish\(brandKey\)/.test(PUBLISH));
    t('막힐 때 사람이 읽을 문구를 준다', /brand_publish_unavailable/.test(PUBLISH)
      && /내려받아 인스타 앱에서 직접 올려/.test(PUBLISH));
    t('우리 결과물 URL 만 받는다', /function isOurOutput/.test(PUBLISH)
      && /storage\\\/v1\\\/object\\\/public\\\/media\\\/insta-studio\\\/out\\\//.test(PUBLISH));
    t('요청마다 requireAdmin', /await requireAdmin\(req, res\)/.test(PUBLISH)
      && /await requireAdmin\(req, res\)/.test(RENDER)
      && /await requireAdmin\(req, res\)/.test(UPLOAD));
    t('게시 기록을 텔레그램에 남긴다', /스튜디오에서 인스타 게시/.test(PUBLISH));
    t('캡션 상한 2200', /MAX_CAPTION = 2200/.test(PUBLISH));

    /* ── 2026-12-08 점검에서 잡은 것들 ── */
    /* 릴스 게시는 인스타 인코딩을 180초까지 기다린다(igPublish.publishReel).
       기본 함수 상한 120초면 기다리다 죽는다 — 화면엔 실패로 뜨는데 릴스는
       올라갈 수 있고, 다시 누르면 두 번 올라간다. */
    {
      const v = JSON.parse(R('vercel.json'));
      const pub = v.functions['api/admin/studio/publish.js'] || {};
      const reelWait = Number((R('api/_lib/igPublish.js').match(/publishReel[\s\S]{0,700}timeoutMs: (\d+)/) || [])[1] || 0) / 1000;
      t('게시 함수 상한이 릴스 대기(' + reelWait + '초)보다 길다', reelWait > 0 && pub.maxDuration > reelWait + 30,
        'maxDuration=' + pub.maxDuration);
    }
    /* media/studio/ 는 공개 PAP STUDIO 페이지의 캠페인 이미지 자리다. */
    t('결과물을 PAP STUDIO 콘텐츠 자리에 섞지 않는다',
      /'insta-studio\/out\/'/.test(RENDER) && !/'studio\/out\/'/.test(RENDER));
    t('렌더가 쓰는 경로와 게시가 받는 경로가 같다',
      /insta-studio\/out\//.test(RENDER) && /insta-studio\\\/out\\\//.test(PUBLISH));
    /* PAP 로고 농도 — 레이아웃 원본 오버레이의 알파가 217/255 = 85.1% 다. */
    t('PAP 로고 농도는 85 (원본 실측 85.1%)', BL.BRANDS.pap.defaults.logoAlpha === 85);
    /* 변형 이름표가 파일 내용과 맞아야 한다. '검정' 이라 적고 흰 파일을 물렸던 적이 있다. */
    {
      const sharpL = require(path.join(ROOT, 'node_modules/sharp'));
      for (const b of BL.listBrands()) {
        for (const vv of b.logoVariants) {
          const { data } = await sharpL(path.join(ROOT, 'frontend' + vv.file)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
          let n = 0, r = 0, g = 0, bl = 0;
          for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 200) { n++; r += data[i]; g += data[i + 1]; bl += data[i + 2]; }
          const lum = n ? (r + g + bl) / (3 * n) : 0;
          const saysWhite = /흰/.test(vv.label), saysDark = /검정/.test(vv.label);
          t(b.key + ' "' + vv.label + '" 이름표가 파일 색과 맞다 (밝기 ' + Math.round(lum) + ')',
            (saysWhite ? lum > 240 : true) && (saysDark ? lum < 60 : true));
        }
      }
    }
    /* ⑥ 자동 게시 경로가 없어야 한다 — 크론이 이 엔드포인트를 부르면 안 된다. */
    const cronDir = path.join(ROOT, 'api/cron');
    const offenders = fs.readdirSync(cronDir)
      .filter((f) => f.endsWith('.js'))
      .filter((f) => /studio\/publish|studio\/render/.test(fs.readFileSync(path.join(cronDir, f), 'utf8')));
    t('크론이 스튜디오를 부르지 않는다', offenders.length === 0, offenders.join(','));
    t('화면이 게시 전에 되묻는다', /window\.confirm\(/.test(UI) && /올릴까요\?/.test(UI));
  }

  console.log('\n[9] 업로드·렌더 입력 검증');
  {
    t('렌더는 우리가 만든 경로만 받는다', /const SAFE_PATH = \/\^studio\\\//.test(RENDER));
    t('경로가 어긋나면 400', /code: 'bad_path'/.test(RENDER));
    t('임시 버킷은 pap-temp', /SRC_BUCKET = 'pap-temp'/.test(RENDER) && /BUCKET = 'pap-temp'/.test(UPLOAD));
    t('결과물은 media 버킷', /OUT_BUCKET = 'media'/.test(RENDER));
    t('캐러셀 상한 10 (igPublish 와 같은 수)', /MAX_ITEMS = 10/.test(RENDER) && /MAX_FILES = 10/.test(UPLOAD));
    t('영상은 한 편만', /code: 'video_single_only'/.test(RENDER));
    t('영상·사진 MIME 을 가린다', /IMAGE_MIME/.test(UPLOAD) && /VIDEO_MIME/.test(UPLOAD));
    t('HEIC 를 받는다 (아이폰 기본)', /'image\/heic'/.test(UPLOAD));
    t('HEIC 를 못 읽으면 할 일을 알려준다', /HEIC 라면 JPG 로 바꿔/.test(RENDER));
    t('영상 전 구간에 얹는다 (seconds: 0)', /seconds: 0/.test(RENDER));
    /* 판형별 크기를 videoOverlay 에 '명시'로 넘긴다. variant 로 넘기면
       slideCrop.TARGETS 가 정하고, 거기엔 1:1 이 없어 9:16 로 떨어진다
       (= 1:1 을 골랐는데 릴스 비율로 구워짐). */
    const VO = require(path.join(ROOT, 'api/_lib/videoOverlay.js'));
    t('렌더가 width/height 를 명시로 넘긴다', /width: opts\.W, height: opts\.H/.test(RENDER));
    [['4:5', 1080, 1350], ['1:1', 1080, 1080], ['9:16', 1080, 1920]].forEach(function (c) {
      const o = BL.resolveStudioOpts({ brand: 'pap', aspect: c[0], media: 'video' });
      const r = VO.resolveOpts({ width: o.W, height: o.H, seconds: 0 });
      t(c[0] + ' 영상은 ' + c[1] + 'x' + c[2], r.width === c[1] && r.height === c[2], r.width + 'x' + r.height);
      const f = VO.buildFilter(r);
      t(c[0] + ' 필터가 그 크기로 자른다', f.indexOf('crop=' + c[1] + ':' + c[2]) >= 0, f);
    });
    t('오버레이는 전 구간 (enable 조건 없음)',
      VO.buildFilter(VO.resolveOpts({ width: 1080, height: 1350, seconds: 0 })).indexOf('enable=') < 0);
  }

  console.log('\n[10] 화면 배선');
  {
    t('관리자 게이트가 있다', /\/api\/auth\/me/.test(UI) && /role!=='admin'&&role!=='staff'/.test(UI));
    t('로그인 복귀 주소가 /pap-edit', /encodeURIComponent\('\/pap-edit'\)/.test(UI));
    t('CSP 가 있다', /Content-Security-Policy/.test(UI));
    t('검색 제외', /noindex, nofollow/.test(UI));
    t('폰 우선 — safe-area 를 쓴다', /env\(safe-area-inset-bottom\)/.test(UI));
    t('설정이 바뀌면 결과물을 버린다', /function invalidate\(\)/.test(UI));
    t('서버 config 로 브랜드 표를 받는다', /\/api\/studio\/config/.test(UI));

    const v = JSON.parse(R('vercel.json'));
    const srcs = v.rewrites.map((r) => r.source);
    /* 2026-12-09 도메니코: "주소 insta-studio 가 아니라 pap-edit 으로 바꿔줄래?" */
    t('vercel 라우팅 /pap-edit', srcs.indexOf('/pap-edit') >= 0 && srcs.indexOf('/insta-studio') < 0);
    {
      const vjr = JSON.parse(R('vercel.json'));
      const rw = vjr.rewrites, idx = (s) => rw.findIndex((r) => r.source === s);
      /* 맨 끝의 /:slug 잡이가 먼저 걸리면 화보 페이지로 가 버린다. */
      t('/pap-edit 가 화보 슬러그 잡이(/:slug)보다 먼저 걸린다',
        idx('/pap-edit') >= 0 && idx('/pap-edit') < rw.findIndex((r) => /^\/:slug/.test(r.source)));
      const old = (vjr.redirects || []).filter((r) => r.source === '/insta-studio' || r.source === '/insta-studio/');
      /* 이미 홈 화면에 추가한 아이폰은 옛 주소로 연다 — 끊기면 안 된다. 주소를 또 바꿀 수
         있으니 브라우저가 영구히 외워 버리는 301 이 아니라 302 로 둔다. */
      t('옛 주소 /insta-studio 는 /pap-edit 로 넘어간다 (302)',
        old.length === 2 && old.every((r) => r.destination === '/pap-edit' && r.statusCode === 302), JSON.stringify(old));
    }
    /* 공개 페이지 /studio(브랜드 콘텐츠 스튜디오)를 덮지 않는다. */
    t('기존 /studio 는 그대로', v.rewrites.some((r) => r.source === '/studio' && r.destination === '/studio.html'));
    t('렌더 함수 시간 300초', v.functions['api/admin/studio/render.js'].maxDuration === 300);
    t('렌더 메모리 3008', v.functions['api/admin/studio/render.js'].memory === 3008);
  }

console.log('\n[11] 원본 레이아웃(PSD) 수치를 실제로 재현한다');
{
  /* 2026-12-08 — 도메니코가 iCloud 레이아웃 폴더를 열어 주며 "레이아웃 디자인은
     여기서 파악하면 돼". 거기 PSD 를 재서 나온 값이 아래 want 다. 추측이 아니라
     실측이고, 이 테스트는 **실제로 렌더해서** 그 자리에 왔는지 픽셀로 확인한다.

       PAP  (일반) 썸네일.psd 1080×1350 — 글자 폭 13.0% · 아래 3.8% · 가운데
       페퍼릿 Main_3X4_2026.psd 1080×1440 — 폭 22.6% · 왼쪽 6.5% · 위 4.4%

     로고 파일마다 투명 여백이 달라 같은 숫자가 다른 그림을 뜻한다. 그래서
     변형마다 제 pct·padPct 를 들고 다니고, 여기서 세 변형을 다 확인한다. */
  const sharp = require(path.join(ROOT, 'node_modules/sharp'));
  const IC = require(path.join(ROOT, 'api/_lib/instaComposite.js'));

  async function markBox(buf) {
    const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
    for (let y = 0; y < info.height; y++) {
      for (let x = 0; x < info.width; x++) {
        if (data[(y * info.width + x) * 4 + 3] > 40) {
          if (x < x0) x0 = x; if (x > x1) x1 = x;
          if (y < y0) y0 = y; if (y > y1) y1 = y;
        }
      }
    }
    return { W: info.width, H: info.height,
      w: (x1 - x0 + 1) / info.width * 100,
      left: x0 / info.width * 100,
      top: y0 / info.height * 100,
      bottom: (info.height - y1 - 1) / info.height * 100,
      cx: (x0 + x1 + 1) / 2 / info.width * 100 };
  }

  const CASES = [
    ['PAP 흰 로고',   'pap',      'white', '4:5', 'frontend/pap-logo-white.png',    { w: 13.0, bottom: 3.8, cx: 50.0 }],
    ['페퍼릿 핑크',   'pepperit', 'pink',  '3:4', 'frontend/pepperit-mark-pink.png', { w: 22.6, left: 6.5, top: 4.4 }],
  ];
  for (const [label, brandKey, variant, aspect, file, want] of CASES) {
    /* 스크림을 끄고 잰다 — 켜면 반투명 띠가 bbox 를 삼켜 로고를 못 잰다. */
    const o = BL.resolveStudioOpts({ brand: brandKey, aspect, media: 'video', logoVariant: variant, scrimPct: 0 });
    const box = await markBox(await IC.logoOverlayPng(fs.readFileSync(path.join(ROOT, file)), o));
    for (const k of Object.keys(want)) {
      const diff = Math.abs(box[k] - want[k]);
      t(label + ' · ' + k + ' = PSD ' + want[k] + '%', diff < 0.35,
        '렌더 ' + box[k].toFixed(2) + '% (차이 ' + diff.toFixed(2) + 'pt)');
    }
  }

  /* 페퍼릿 로고는 레이아웃 폴더 것(흰 외곽선 있음)을 쓴다. 웹사이트용
     frontend/pepperit-logo-*.png 는 외곽선이 없어 사진 위에서 묻힌다. */
  t('페퍼릿은 외곽선 있는 마크를 쓴다',
    /pepperit-mark-pink\.png/.test(R('api/_lib/brandLayout.js'))
    && !/logoVariants[\s\S]{0,400}pepperit-logo-/.test(R('api/_lib/brandLayout.js')));
  t('스크림 높이가 실측값이다 (PAP 63.9 · 페퍼릿 55.5)',
    BL.BRANDS.pap.defaults.scrimPct === 63.9 && BL.BRANDS.pepperit.defaults.scrimPct === 55.5);
  t('앵커가 브랜드마다 다르다',
    BL.BRANDS.pap.defaults.logoAnchor === 'bottom-center'
    && BL.BRANDS.pepperit.defaults.logoAnchor === 'top-left');
  /* 스크림 세기는 처음에 PSD 에서 못 뽑아 눈대중이었다. 2026-12-08 에 레이어를
     직접 풀어 쟀다 — 실제 값 대조는 아래 [14] 가 한다. */
}

console.log('\n[12] 글자 얹기 — 원본 조판을 역산해 재현한다');
{
  /* 2026-12-08 — 템플릿의 본질은 사진+로고가 아니라 글자 배치다.
     PSD 글자 레이어의 bbox 에서 크기·행간·기준선을 역산했다:
       PAP  국문 Pretendard-SemiBold 80px/행간 86/자간 0   · 영문 Inter-LightItalic 42/50/−40
       페퍼릿 국문 Paperlogy-7Bold 89px/행간 98.3
     영문 42/−40 은 셀럽 썸네일(이전 세대 템플릿)과 같은 값으로 수렴했다 —
     서로 다른 두 경로에서 같은 숫자가 나왔다는 게 역산이 맞다는 방증이다. */
  const TL = require(path.join(ROOT, 'api/_lib/textLayer.js'));

  console.log('  · 재는 법');
  const ko = TL.loadFont('ko');
  const mKo = TL.measureWith(ko, 80, 0);
  t('국문 80px 폭이 PSD bbox 와 맞는다 (814)', Math.abs(mKo('파리에서 주목해야 할 것들') - 814) < 6,
    mKo('파리에서 주목해야 할 것들').toFixed(1));
  const en = TL.loadFont('en');
  const mEn = TL.measureWith(en, 42, -40 / 1000 * 42);
  t('영문 42px·자간 −40 폭이 PSD bbox 와 맞는다 (685)',
    Math.abs(mEn('Up close it is pixels. A few paces back') - 685) < 6,
    mEn('Up close it is pixels. A few paces back').toFixed(1));

  console.log('  · 줄바꿈');
  t('직접 넣은 줄바꿈을 지킨다',
    JSON.stringify(TL.wrapLines('이번 주,\n파리에서 주목해야 할 것들', 864, mKo, 2))
      === JSON.stringify(['이번 주,', '파리에서 주목해야 할 것들']));
  const over = TL.wrapLines('이번 주 파리에서 주목해야 할 것들 그리고 더 많은 이야기가 아주 길게 이어집니다', 864, mKo, 2);
  t('넘치면 두 줄로 자른다', over.length === 2, JSON.stringify(over));
  t('넘친 건 …로 마감한다', /…$/.test(over[1]), over[1]);
  t('빈 글자는 빈 줄', TL.wrapLines('', 864, mKo, 2).length === 0);
  t('모두 들어가면 …를 붙이지 않는다',
    !/…/.test(TL.wrapLines('짧은 제목', 864, mKo, 2).join('')));

  console.log('  · 조판 수치 (1080 기준으로 되돌려 PSD 와 대조)');
  const o = BL.resolveStudioOpts({ brand: 'pap', aspect: '4:5', media: 'video', textEnabled: true,
    /* 영문도 템플릿처럼 두 줄로 — 한 줄이면 뭉치가 아래로 내려온다([24]). */
    text: { ko: '이번 주,\n파리에서 주목해야 할 것들', en: 'Up close it is pixels. A few paces back\nit is a photograph.' } });
  t('글자를 켜야 켜진다', o.text.enabled === true
    && BL.resolveStudioOpts({ brand: 'pap' }).text.enabled === false);
  const blk = {}; o.text.blocks.forEach((b) => { blk[b.key] = b; });
  const WANT = { ko: { px: 80, lead: 86, baseline: 842.7 }, en: { px: 42, lead: 50, baseline: 989.0 } };
  for (const k of Object.keys(WANT)) {
    for (const f of Object.keys(WANT[k])) {
      t('PAP ' + k + ' ' + f + ' = ' + WANT[k][f], Math.abs(blk[k][f] - WANT[k][f]) < 0.6,
        blk[k][f].toFixed(2));
    }
    t('PAP ' + k + ' 펜 자리 x = 89 (ink 는 90)', Math.abs(blk[k].x - 89) < 0.6, blk[k].x.toFixed(2));
  }
  t('영문 자간은 −40 (PSD 1/1000 em)', blk.en.trackEm === -40);
  const pep = BL.resolveStudioOpts({ brand: 'pepperit', aspect: '3:4', media: 'video', textEnabled: true, text: { ko: '제니가 수키면\n무조건 탑승이지' } });
  /* 2026-12-08 — 도메니코 "페퍼릿은 글자가 다르지 않아?" 가 맞았다.
     획 밀도로 대조: Paperlogy-7Bold 0.0061 · NotoSansKR-Black 0.039 ·
     Pretendard-SemiBold 0.138. 크기는 폭으로도 높이로도 89px 로 모인다. */
  t('페퍼릿 글꼴은 Paperlogy-7Bold', pep.text.blocks[0].font === 'paperlogy', pep.text.blocks[0].font);
  t('PAP 글꼴은 Pretendard-SemiBold (획밀도차 0.0063)', blk.ko.font === 'ko');
  /* 2026-12-09 — 89px 는 오른쪽 변이 7px 모자랐다. 네 변을 한꺼번에 맞춰 다시 푸니
     90.3px 였다([18] 이 실제로 그려서 ±2px 를 확인한다). */
  t('페퍼릿 국문 90.3px', Math.abs(pep.text.blocks[0].px - 90.28) < 0.6, pep.text.blocks[0].px.toFixed(2));
  t('페퍼릿 기준선 = 1139.6', Math.abs(pep.text.blocks[0].baseline - 1139.6) < 0.8, pep.text.blocks[0].baseline.toFixed(1));
  {
    const TLf = require(path.join(ROOT, 'api/_lib/textLayer.js'));
    const mPep = TLf.measureWith(TLf.loadFont('paperlogy'), 89, 0);
    t('페퍼릿 89px 폭이 PSD bbox 와 맞는다 (566)', Math.abs(mPep('무조건 탑승이지') - 566) < 6,
      mPep('무조건 탑승이지').toFixed(1));
    t('두 줄 교차검증 (487)', Math.abs(mPep('제니가 수키면') - 487) < 6, mPep('제니가 수키면').toFixed(1));
    t('브랜드마다 다른 글꼴 파일을 쓴다',
      TLf.FONT_FILES.ko !== TLf.FONT_FILES.paperlogy && /Paperlogy-7Bold/.test(TLf.FONT_FILES.paperlogy));
    /* 라이선스는 폰트 파일에 박혀 있다 — 파일이 바뀌면 이 확인도 다시 돈다.
       OFL 이 아닌 파일로 바뀌면(예: 폴더에 같이 있는 CanelaDeck **Trial**) 여기서 걸린다. */
    const raw = fs.readFileSync(path.join(ROOT, 'api/_assets', TLf.FONT_FILES.paperlogy));
    t('폰트 파일이 스스로 SIL OFL 이라고 밝힌다',
      raw.includes(Buffer.from('SIL Open Font License', 'utf16le').swap16())
      || raw.includes(Buffer.from('SIL Open Font License', 'latin1')));
    t('시험판(Trial) 폰트를 번들에 넣지 않는다',
      fs.readdirSync(path.join(ROOT, 'api/_assets/fonts')).every((f) => !/trial/i.test(f)));
  }
  t('페퍼릿 펜 자리 x = 79 (ink 는 82)', Math.abs(pep.text.blocks[0].x - 79) < 0.6, pep.text.blocks[0].x.toFixed(2));
  t('페퍼릿은 영문 블록이 없다', pep.text.blocks.length === 1);

  console.log('  · 판형이 바뀌어도 로고와의 거리가 유지된다');
  {
    /* 기준선을 H 비율로 적으면 9:16 에서 글자가 로고 쪽으로 쏠린다.
       그래서 아래에서부터 폭(W) 비율로 잰다. */
    const a = BL.resolveStudioOpts({ brand: 'pap', aspect: '4:5', media: 'video', textEnabled: true, text: { ko: 'x' } });
    /* 9:16 은 빠진다 — 릴스 템플릿은 자리가 따로 있다(LAYOUTS, [18]). 템플릿이 없는
       판형(1:1)은 여전히 이 규칙으로 4:5 의 자리를 물려받는다. */
    const b = BL.resolveStudioOpts({ brand: 'pap', aspect: '1:1', media: 'video', textEnabled: true, text: { ko: 'x' } });
    const fromBottom = (o2) => o2.H - o2.text.blocks[0].baseline;
    t('4:5 와 1:1 의 아래 거리가 같다', Math.abs(fromBottom(a) - fromBottom(b)) < 0.6,
      fromBottom(a).toFixed(1) + ' vs ' + fromBottom(b).toFixed(1));
  }

  console.log('  · 배선');
  const TLSRC = R('api/_lib/textLayer.js');
  /* 폰트 파일이 번들에 안 들어가면 프로덕션에서만 글자가 비어 나온다 —
     로컬에서는 멀쩡하므로 배포 전에 잡을 길이 이 테스트뿐이다. */
  {
    const v = JSON.parse(R('vercel.json'));
    t('렌더 함수가 폰트 에셋을 번들에 넣는다',
      /api\/_assets/.test(String(v.functions['api/admin/studio/render.js'].includeFiles || '')));
    t('미리보기 함수도', /api\/_assets/.test(String(v.functions['api/admin/studio/text-preview.js'].includeFiles || '')));
    t('페퍼릿 폰트 파일이 실제로 있다', fs.existsSync(path.join(ROOT, 'api/_assets/fonts/Paperlogy-7Bold.ttf')));
  t('안 쓰는 폰트를 번들에 남기지 않는다', !fs.existsSync(path.join(ROOT, 'api/_assets/fonts/NotoSansKR-Black.otf')));
  }
  t('레이아웃에서 규격을 읽는 도구가 있다', fs.existsSync(path.join(ROOT, 'scripts/layout-probe.py')));
  t('그 도구가 획 밀도로 글꼴을 가린다', /획 밀도/.test(R('scripts/layout-probe.py')));
  t('글자를 벡터 path 로 바꾼다 (서버리스에 폰트가 없다)',
    /opentype/.test(TLSRC) && /toPathData/.test(TLSRC));
  t('왜 그런지 주석에 있다', /글자 픽셀 0개/.test(TLSRC));
  t('재는 법·그리는 법이 한 벌이다 (celebThumb 과 공유)',
    /require\('\.\/textLayer'\)/.test(R('api/_lib/celebThumb.js'))
    && !/function measureWith/.test(R('api/_lib/celebThumb.js')));
  t('렌더가 글자 레이어를 만든다', /textLayerPng\(\{ W: opts\.W, H: opts\.H, blocks: opts\.text\.blocks[,}]/.test(RENDER));
  t('순서는 사진 → 스크림 → 글자 → 로고',
    COMP.indexOf('o.textPng') > COMP.indexOf('const scrim = await _scrimLayer')
    && COMP.indexOf('o.textPng') < COMP.indexOf('const logoLayer = await _logoLayer'));
  const TP = R('api/admin/studio/text-preview.js');
  t('미리보기 글자도 서버가 그린다', /textLayerPng/.test(TP) && /requireAdmin/.test(TP));
  t('화면이 그 엔드포인트를 쓴다', /\/api\/admin\/studio\/text-preview/.test(UI));
  t('화면에 폰트 파일을 두지 않는다', !/\.otf|\.woff/.test(UI));
  t('늦게 온 미리보기가 최신 것을 덮지 않는다', /my !== textSeq/.test(UI));
  t('왜 서버가 그리는지 주석에 있다', /줄바꿈이 \*\*서버와 달라지는/.test(TP));
}

console.log('\n[13] 글자를 실제로 그려 원본 글자 레이어 bbox 와 대조한다');
{
  /* 수치 대조(위 [12])는 표가 맞는지만 본다. 여기서는 **그린 결과**의 ink 가
     PSD 글자 레이어의 네 변에 오는지 픽셀로 잰다. 2026-12-08 실측:
       PAP 국문·영문 — 네 변 모두 ±1px
       페퍼릿 — 위·높이 0px, 오른쪽만 7px 안쪽(포토샵 커닝·그림자 효과 몫으로 본다) */
  const sharp = require(path.join(ROOT, 'node_modules/sharp'));
  const TL2 = require(path.join(ROOT, 'api/_lib/textLayer.js'));
  async function inkBox(blocks, W, H) {
    const png = await TL2.textLayerPng({ W, H, blocks });
    const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
    for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) {
      if (data[(y * info.width + x) * 4 + 3] > 40) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    return [x0, y0, x1 + 1, y1 + 1];
  }
  const near = (got, want, tol) => got.every((v, i) => Math.abs(v - want[i]) <= tol[i]);

  const pap = BL.resolveStudioOpts({ brand: 'pap', aspect: '4:5', media: 'video', textEnabled: true,
    text: { ko: '이번 주,\n파리에서 주목해야 할 것들', en: 'Up close it is pixels. A few paces back\nit is a photograph.' } });
  const bk = await inkBox(pap.text.blocks.filter((b) => b.key === 'ko'), pap.W, pap.H);
  const be = await inkBox(pap.text.blocks.filter((b) => b.key === 'en'), pap.W, pap.H);
  t('PAP 국문 ink = PSD [90,779,904,936] ±2px', near(bk, [90, 779, 904, 936], [2, 2, 2, 2]), JSON.stringify(bk));
  t('PAP 영문 ink = PSD [90,957,775,1049] ±2px', near(be, [90, 957, 775, 1049], [2, 2, 2, 2]), JSON.stringify(be));

  const pp = BL.resolveStudioOpts({ brand: 'pepperit', aspect: '3:4', media: 'video', textEnabled: true,
    text: { ko: '제니가 수키면\n무조건 탑승이지' } });
  const bp = await inkBox(pp.text.blocks, pp.W, pp.H);
  /* 예전엔 오른쪽 변만 9px 을 봐줬다("포토샵 커닝 탓"). 크기를 다시 푸니 네 변이 다 맞는다. */
  t('페퍼릿 ink = PSD [82,1065,648,1242] ±2px',
    near(bp, [82, 1065, 648, 1242], [2, 2, 2, 2]), JSON.stringify(bp));
}

console.log('\n[14] 스크림 — PSD 의 Gradient 레이어 알파를 실제로 재현한다');
{
  const sharp = require('sharp');
  const IC = require(path.join(ROOT, 'api/_lib/instaComposite.js'));
  /* `python3 scripts/layout-probe.py <PSD> --scrim` 이 뽑은 실측값: [위에서 %, 알파].
     PAP = (일반) 썸네일.psd · 페퍼릿 = [Pepperit]Main_3X4_2026.psd */
  const MEASURED = {
    pap:      { aspect: '4:5', pts: [[40, 0.002], [48, 0.036], [55, 0.121], [60, 0.214], [65, 0.321], [70, 0.428], [75, 0.501], [80, 0.501], [90, 0.501], [99, 0.501]] },
    pepperit: { aspect: '3:4', pts: [[48, 0.008], [55, 0.068], [60, 0.161], [65, 0.287], [70, 0.419], [75, 0.502], [80, 0.502], [90, 0.502], [99, 0.502]] },
  };
  for (const k of Object.keys(MEASURED)) {
    const o = BL.resolveStudioOpts({ brand: k, aspect: MEASURED[k].aspect, media: 'video', logoEnabled: false });
    const { data, info } = await sharp(await IC.logoOverlayPng(null, o)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const px = (pct) => (Math.round(info.height * pct / 100) * info.width + Math.round(info.width / 2)) * 4;
    const alphaAt = (pct) => data[px(pct) + 3] / 255;
    let worst = 0, where = '';
    for (const [pct, want] of MEASURED[k].pts) {
      const d = Math.abs(alphaAt(pct) - want);
      if (d > worst) { worst = d; where = '위에서 ' + pct + '% → ' + alphaAt(pct).toFixed(3) + ' (원본 ' + want + ')'; }
    }
    t(k + ' · 스크림 알파가 원본과 ±0.02 안이다', worst <= 0.02, '최대 차이 ' + worst.toFixed(4) + ' @ ' + where);
    t(k + ' · 띠 위쪽은 비어 있다', alphaAt(100 - o.scrimPct - 3) === 0, String(alphaAt(100 - o.scrimPct - 3)));
    t(k + ' · 검정이다', data[px(90)] === 0 && data[px(90) + 1] === 0 && data[px(90) + 2] === 0);
    /* 종전 t² 램프는 바닥에서만 최대였다 — 바닥이 원본보다 짙고 글자 자리는 옅었다. */
    t(k + ' · 무릎 뒤는 평평하다 (바닥에서 더 짙어지지 않는다)',
      Math.abs(alphaAt(80) - alphaAt(99)) < 0.01, alphaAt(80).toFixed(3) + ' vs ' + alphaAt(99).toFixed(3));
  }
  const d = BL.BRANDS;
  t('세기 기본값이 실측 50% 다 (종전 눈대중 70·65)',
    d.pap.defaults.scrimAlpha === 50 && d.pepperit.defaults.scrimAlpha === 50);
  t('무릎이 실측값이다 (PAP 63 · 페퍼릿 55)',
    d.pap.defaults.scrimKnee === 63 && d.pepperit.defaults.scrimKnee === 55);
  t('무릎은 화면에서 받지 않는다 (템플릿의 모양이다)',
    BL.resolveStudioOpts({ brand: 'pap', scrimKnee: 5 }).scrimKnee === 63);
  t('엔진이 곡선을 brandLayout 한 곳에서 가져온다',
    /scrimCurve\(t, o\.scrimKnee, o\.scrimPow\)/.test(COMP) && !/peak \* t \* t/.test(COMP));

  /* 미리보기 = 서버. 화면의 함수를 꺼내 서버 함수와 **숫자로** 대조한다 —
     문자열이 닮았는지가 아니라 값이 같은지를 본다. */
  const m = UI.match(/function scrimCurve\(t, kneePct, pow\)\{[\s\S]*?\n\}/);
  t('화면에 scrimCurve 가 있다', !!m);
  if (m) {
    const clientCurve = new Function(m[0] + '; return scrimCurve;')();
    let maxd = 0;
    for (const knee of [undefined, 0, 1, 30, 55, 63, 100, 500]) {
      for (const pow of [undefined, 0, 0.96, 1.5, 3]) for (let i = 0; i <= 200; i++) maxd = Math.max(maxd, Math.abs(clientCurve(i / 200, knee, pow) - BL.scrimCurve(i / 200, knee, pow)));
    }
    t('화면과 서버의 곡선 값이 같다', maxd === 0, '최대 차이 ' + maxd);
  }
  t('화면이 브랜드의 무릎을 쓴다', /scrimKnee:d\.scrimKnee/.test(UI) && /scrimCurve\(t, o\.scrimKnee, o\.scrimPow\)/.test(UI));
  t('설정 응답에 무릎이 실려 간다',
    BL.listBrands().every((b) => typeof b.defaults.scrimKnee === 'number'));
  t('재는 도구가 레포에 있다 (--scrim)', /--scrim/.test(R('scripts/layout-probe.py')) && /def probe_scrim/.test(R('scripts/layout-probe.py')));
}

console.log('\n[15] 다운로드 — 아이폰은 사진 앱으로 가는 공유 창을 연다');
{
  const down = UI.slice(UI.indexOf("$('btnDown').addEventListener"), UI.indexOf('/* ───────── 게시'));
  t('아이폰이면 파일을 공유 창에 넘긴다', /isIOS\(\) && canShareFiles\(files\)/.test(down) && /navigator\.share\(\{ files: files \}\)/.test(down));
  t('공유할 수 있는지 먼저 묻는다 (canShare)', /navigator\.canShare\(\{ files: files \}\)/.test(UI));
  /* 사파리는 "방금 눌렀다"는 자격이 살아 있을 때만 공유 창을 연다. 누른 뒤에
     받기 시작하면 막히므로 만들자마자 받아 둔다. */
  t('만들자마자 결과물을 받아 둔다', /rendered = \{[^}]*files: null[^}]*\};[\s\S]{0,400}prefetchOutputs\(\)/.test(UI));
  t('준비된 파일이면 기다리지 않고 바로 연다', /var files = r\.files \|\| await prefetchOutputs\(\)/.test(down));
  t('취소는 실패가 아니다', /AbortError/.test(down));
  t('자격이 사라졌으면 한 번 더 누르게 한다', /NotAllowedError[\s\S]{0,80}!wasReady/.test(down));
  t('공유가 안 되면 파일 저장으로 넘어간다', down.indexOf('saveAsFiles(files)') > down.indexOf('navigator.share('));
  t('안드로이드·PC 는 종전대로 내려받는다', /a\.download = f\.name/.test(UI));
  t('설정이 바뀌면 받아 둔 파일도 버린다', /function invalidate\(\)\{\s*if\(!rendered\) return;\s*rendered = null;/.test(UI));
}

console.log('\n[16] 다시 만들 때 원본을 또 올리지 않는다');
{
  const up = UI.slice(UI.indexOf('async function uploadAll(){'), UI.indexOf('async function renderOnce(){'));
  /* 2026-12-10: 올릴 것의 목록이 번호에서 { file, path } 를 든 것(장 · 둘째 사진)으로 바뀌었다([30]). */
  t('path 가 있는 파일은 건너뛴다', /if\(!p\.path && p\.file\) todo\.push\(p\)/.test(up) && /if\(!todo\.length\) return;/.test(up));
  t('올릴 것만 URL 을 청한다', /files: todo\.map/.test(up));
  t('발급 수가 안 맞으면 멈춘다 (엉뚱한 자리에 올리지 않는다)', /j\.uploads\.length !== todo\.length/.test(up));
  t('새 파일을 고르면 path 가 빈다', /it\.file = f;[^\n]*it\.path = '';/.test(UI));
  t('원본이 사라졌으면 서버가 따로 알린다 (410 source_missing)',
    /status\(410\)[\s\S]{0,200}code: 'source_missing'/.test(RENDER));
  t('화면은 그때 다시 올리고 한 번만 더 한다',
    /res\.j\.code === 'source_missing'[\s\S]{0,400}p\.path = ''[\s\S]{0,120}await uploadAll\(\);\s*res = await renderOnce\(\);/.test(UI)
    && (UI.match(/source_missing/g) || []).length === 1);
}

console.log('\n[17] 임시 파일 정리 — 우리가 지은 이름만, 기한을 넘긴 것만');
{
  const P = require(path.join(ROOT, 'api/_lib/studioPurge.js'));
  const CRON = R('api/cron/insta-studio-purge.js');
  const DAY = P.DAY_MS, now = Date.UTC(2026, 11, 8, 12);
  const nm = (daysAgo, ext) => (now - daysAgo * DAY) + '_ab12cd34.' + (ext || 'jpg');
  const f = (name, createdDaysAgo) => ({ name, id: 'obj-' + name,
    created_at: createdDaysAgo === undefined ? undefined : new Date(now - createdDaysAgo * DAY).toISOString() });

  t('정리 대상이 스튜디오가 쓰는 자리와 같다',
    new RegExp("BUCKET = '" + P.TARGETS.raw.bucket + "'").test(UPLOAD) && new RegExp("PREFIX = '" + P.TARGETS.raw.prefix + "'").test(UPLOAD)
    && RENDER.indexOf("'" + P.TARGETS.out.prefix + "/'") > 0 && new RegExp("OUT_BUCKET = '" + P.TARGETS.out.bucket + "'").test(RENDER),
    JSON.stringify(P.TARGETS));
  t('스튜디오가 짓는 이름을 알아본다',
    P.nameTime(Date.now() + '_' + Math.random().toString(36).slice(2, 10) + '.mp4') !== null);
  t('남의 이름은 못 알아본다 (지우지 않는다)',
    P.nameTime('notes.txt') === null && P.nameTime('cover.jpg') === null && P.nameTime('123_a.jpg') === null
    && P.nameTime('../' + nm(40)) === null && P.nameTime(nm(40) + '/x') === null);
  t('원본 7일 · 결과물 30일', P.TARGETS.raw.days === 7 && P.TARGETS.out.days === 30);
  t('기한 안이면 남긴다', P.isExpired(f(nm(6), 6), 7, now) === false);
  t('기한을 넘기면 지운다', P.isExpired(f(nm(8), 8), 7, now) === true);
  t('딱 기한이면 남긴다', P.isExpired(f(nm(7), 7), 7, now) === false);
  t('이름은 낡았어도 기록 시각이 새것이면 남긴다', P.isExpired(f(nm(40), 1), 7, now) === false);
  t('기록 시각을 못 읽으면 남긴다', P.isExpired({ name: nm(40), id: 'x', created_at: 'garbage' }, 7, now) === false);
  t('폴더(id 없음)는 건드리지 않는다', P.isExpired({ name: nm(40), id: null }, 7, now) === false);
  t('상한까지만, 오래된 것부터',
    JSON.stringify(P.pickExpired([f(nm(9), 9), f(nm(30), 30), f(nm(12), 12), f(nm(2), 2)], 7, now, 2)) === JSON.stringify([nm(30), nm(12)]));
  t('상한 0 이면 아무것도 안 고른다', P.pickExpired([f(nm(30), 30)], 7, now, 0).length === 0);

  t('예약 실행만 허용한다 (CRON_SECRET · 401)', /process\.env\.CRON_SECRET/.test(CRON) && /status\(401\)/.test(CRON));
  t('공책을 먼저 만든다', /res\.locals = res\.locals \|\| \{\};/.test(CRON));
  const vj = JSON.parse(R('vercel.json'));
  const cron = (vj.crons || []).filter((c) => c.path === '/api/cron/insta-studio-purge');
  t('하루 한 번 예약돼 있다', cron.length === 1 && /^\d+ \d+ \* \* \*$/.test(cron[0].schedule), JSON.stringify(cron));
  t('지우기만 한다 — 게시·굽기를 부르지 않는다', !/publish|igPublish|burnIntro|instaComposite/.test(CRON));

  /* 실제로 돌려 본다 — 가짜 스토리지에 지울 것과 남길 것을 섞어 두고. */
  const old = {}, stub = (rel, ex) => {
    const p = require.resolve(path.join(ROOT, rel)); old[p] = require.cache[p];
    require.cache[p] = { id: p, filename: p, loaded: true, exports: ex };
  };
  const real = Date.now(), n2 = (daysAgo, ext) => (real - daysAgo * DAY) + '_ab12cd34.' + (ext || 'jpg');
  const iso = (daysAgo) => new Date(real - daysAgo * DAY).toISOString();
  const store = {
    'pap-temp': {
      ['studio/adminA/' + n2(9, 'mp4')]: iso(9),          // 지운다
      ['studio/adminA/' + n2(2)]: iso(2),                 // 남긴다 (새것)
      'studio/adminA/notes.txt': iso(90),                 // 남긴다 (남의 이름)
      ['studio/adminB/' + n2(8, 'png')]: iso(8),          // 지운다
      ['other/' + n2(90)]: iso(90),                       // 남긴다 (자리 밖)
    },
    media: {
      ['insta-studio/out/' + n2(31)]: iso(31),            // 지운다
      ['insta-studio/out/' + n2(10, 'mp4')]: iso(10),     // 남긴다 (30일 안)
      ['insta-studio/out/' + n2(45)]: iso(1),             // 남긴다 (기록 시각이 새것)
      ['studio/mammut-24fw-campaign/' + n2(400)]: iso(400), // 남긴다 (PAP STUDIO 캠페인 이미지)
    },
  };
  let failList = false;
  const storage = { from: (bucket) => ({
    list: async (dir) => {
      if (failList) return { data: null, error: { message: 'boom' } };
      const seen = new Map();
      for (const key of Object.keys(store[bucket] || {})) {
        if (key.indexOf(dir + '/') !== 0) continue;
        const rest = key.slice(dir.length + 1), slash = rest.indexOf('/');
        if (slash < 0) seen.set(rest, { name: rest, id: 'id-' + rest, created_at: store[bucket][key] });
        else if (!seen.has(rest.slice(0, slash))) seen.set(rest.slice(0, slash), { name: rest.slice(0, slash), id: null });
      }
      return { data: Array.from(seen.values()), error: null };
    },
    remove: async (paths) => { paths.forEach((p) => { delete store[bucket][p]; }); return { data: [], error: null }; },
  }) };
  stub('api/_lib/supabase.js', { supabaseAdmin: { storage } });
  stub('api/_lib/cors.js', { handleCors: () => false });
  stub('api/_lib/cronGuard.js', { withCronGuard: (_n, fn) => fn });
  const cronPath = require.resolve(path.join(ROOT, 'api/cron/insta-studio-purge.js'));
  delete require.cache[cronPath];
  const handler = require(cronPath);
  const mkRes = () => ({ code: 0, body: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; }, setHeader() {}, end() {} });
  const prevSecret = process.env.CRON_SECRET;
  process.env.CRON_SECRET = 'unit-test-secret';
  try {
    const before = JSON.stringify(store);
    const r401 = mkRes(); await handler({ method: 'GET', headers: {} }, r401);
    t('서명 없이는 아무것도 지우지 않는다', r401.code === 401 && JSON.stringify(store) === before);

    const r = mkRes(); await handler({ method: 'GET', headers: { authorization: 'Bearer unit-test-secret' } }, r);
    const left = Object.keys(store['pap-temp']).concat(Object.keys(store.media)).sort();
    const want = ['studio/adminA/' + n2(2), 'studio/adminA/notes.txt', 'other/' + n2(90),
      'insta-studio/out/' + n2(10, 'mp4'), 'insta-studio/out/' + n2(45), 'studio/mammut-24fw-campaign/' + n2(400)].sort();
    t('기한 지난 우리 파일 3개만 지워졌다', r.code === 200 && JSON.stringify(left) === JSON.stringify(want),
      'code=' + r.code + ' body=' + JSON.stringify(r.body) + '\n      남은 것: ' + left.join(' | '));
    t('무엇을 했는지 한 줄로 남긴다', r.body && r.body.raw === 2 && r.body.out === 1 && r.body.failures === 0
      && r.locals && /raw=2 out=1/.test(r.locals.cronNote), JSON.stringify(r.body));

    failList = true;
    const r500 = mkRes(); await handler({ method: 'GET', headers: { authorization: 'Bearer unit-test-secret' } }, r500);
    t('목록을 못 읽으면 실패로 끝낸다 (조용한 0건이 아니다)', r500.code === 500 && r500.body.code === 'list_failed');
  } finally {
    if (prevSecret === undefined) delete process.env.CRON_SECRET; else process.env.CRON_SECRET = prevSecret;
    delete require.cache[cronPath];
    Object.keys(old).forEach((p) => { if (old[p]) require.cache[p] = old[p]; else delete require.cache[p]; });
  }
}

console.log('\n[18] 9:16 — 릴스 템플릿의 자리를 실제로 그려 대조한다');
{
  const sharp = require('sharp');
  const IC = require(path.join(ROOT, 'api/_lib/instaComposite.js'));
  const { textLayerPng } = require(path.join(ROOT, 'api/_lib/textLayer.js'));
  /* 알파가 thr 를 넘는 픽셀의 bbox 를 1080 폭 기준으로 돌려준다(사진은 2160 으로 굽는다). */
  async function box(png, thr) {
    const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
    for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) {
      if (data[(y * info.width + x) * 4 + 3] > thr) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    const k = 1080 / info.width;
    return [x0 * k, y0 * k, (x1 + 1) * k, (y1 + 1) * k].map((v) => Math.round(v));
  }
  const near = (got, want, tol) => got.every((v, i) => Math.abs(v - want[i]) <= tol[i]);
  const KO = '이번 주,\n파리에서 주목해야 할 것들', EN = 'Up close it is pixels. A few paces back\nit is a photograph.';
  const PEP = '제니가 수키면\n무조건 탑승이지';

  /* 목표 bbox = `scripts/layout-probe.py <PSD> --layers` 가 읽은 레이어 좌표 (1080×1920) */
  const CASES = [
    { label: '페퍼릿 9:16 · [Pepperit]Main_9X16_2026', in: { brand: 'pepperit', aspect: '9:16', media: 'video' },
      logoFile: 'frontend/pepperit-mark-pink.png', logo: [69, 303, 313, 376], logoTol: [2, 2, 2, 2],
      text: { ko: [PEP, [83, 1304, 649, 1480]] } },
    { label: 'PAP 9:16 사진 · (릴스) 커버용', in: { brand: 'pap', aspect: '9:16', media: 'image' },
      logoFile: 'frontend/pap-logo-white.png', logo: [465, 1531, 615, 1623], logoTol: [2, 2, 2, 2],
      text: { ko: [KO, [62, 1069, 927, 1236]], en: [EN, [62, 1259, 789, 1356]] } },
    /* 본문용 템플릿은 로고가 정중앙에서 3px 오른쪽에 있다(cx 50.28%). 우리는 정중앙에 둔다. */
    { label: 'PAP 9:16 영상 · (릴스) 본문용', in: { brand: 'pap', aspect: '9:16', media: 'video' },
      logoFile: 'frontend/pap-logo-white.png', logo: [481, 1465, 605, 1541], logoTol: [4, 2, 4, 2],
      text: { ko: [KO, [120, 1056, 879, 1204]], en: [EN, [120, 1223, 759, 1308]] } },
  ];
  for (const c of CASES) {
    const text = {}; Object.keys(c.text).forEach((k) => { text[k] = c.text[k][0]; });
    const o = BL.resolveStudioOpts({ ...c.in, textEnabled: true, text, scrimPct: 0, logoAlpha: 100 });
    const lb = await box(await IC.logoOverlayPng(fs.readFileSync(path.join(ROOT, c.logoFile)), { ...o, text: { enabled: false, blocks: [] } }), 40);
    t(c.label + ' · 로고 = 템플릿 ' + JSON.stringify(c.logo), near(lb, c.logo, c.logoTol), JSON.stringify(lb));
    for (const k of Object.keys(c.text)) {
      const tb = await box(await textLayerPng({ W: o.W, H: o.H, blocks: o.text.blocks.filter((b) => b.key === k) }), 128);
      t(c.label + ' · ' + k + ' 글자 = 템플릿 ' + JSON.stringify(c.text[k][1]) + ' ±2px', near(tb, c.text[k][1], [2, 2, 2, 2]), JSON.stringify(tb));
    }
  }

  /* 페퍼릿 3:4 도 같은 방법으로 다시 풀었다 — 오른쪽 변 7px 은 커닝이 아니라 크기였다. */
  {
    const o = BL.resolveStudioOpts({ brand: 'pepperit', aspect: '3:4', media: 'video', textEnabled: true, text: { ko: PEP } });
    const tb = await box(await textLayerPng({ W: o.W, H: o.H, blocks: o.text.blocks }), 128);
    t('페퍼릿 3:4 글자가 네 변 모두 ±2px 로 맞는다', near(tb, [82, 1065, 648, 1242], [2, 2, 2, 2]), JSON.stringify(tb));
  }

  /* 피드 판형은 건드리지 않았다 */
  {
    const a = BL.resolveStudioOpts({ brand: 'pap', aspect: '4:5', media: 'image' });
    const b = BL.resolveStudioOpts({ brand: 'pepperit', aspect: '3:4', media: 'image' });
    t('피드 판형의 자리는 그대로다', a.logoPct === 15 && a.padPct === 1 && a.scrimPct === 63.9 && a.scrimPow === 1.5
      && b.logoPct === 22.6 && b.padPct === 4.4 && b.scrimPct === 55.5, JSON.stringify([a.logoPct, a.padPct, b.padPct]));
    t('릴스에서는 로고가 인스타 UI 밖으로 들어온다',
      BL.resolveStudioOpts({ brand: 'pepperit', aspect: '9:16' }).padPct > 12
      && BL.resolveStudioOpts({ brand: 'pap', aspect: '9:16', media: 'video' }).padPct > 12
      && BL.resolveStudioOpts({ brand: 'pap', aspect: '9:16', media: 'image' }).padPct > 12);
    t('PAP 9:16 은 사진(커버)과 영상(본문)의 자리가 다르다',
      BL.resolveStudioOpts({ brand: 'pap', aspect: '9:16', media: 'image' }).logoPct
      !== BL.resolveStudioOpts({ brand: 'pap', aspect: '9:16', media: 'video' }).logoPct);
    t('사람이 보낸 값은 그대로 존중한다',
      BL.resolveStudioOpts({ brand: 'pepperit', aspect: '9:16', padPct: 3 }).padPct === 3);
  }

  /* PAP 릴스의 '그림자' 레이어 — 행 평균 알파. 이 레이어는 가운데가 가장자리보다
     옅어서(가로 편차 최대 0.07) 균일한 띠로는 ±0.03 까지만 맞는다. */
  {
    const o = BL.resolveStudioOpts({ brand: 'pap', aspect: '9:16', media: 'video', logoEnabled: false });
    const { data, info } = await sharp(await IC.logoOverlayPng(null, o)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    /* 2026-12-11 부터 이 그림자는 모양(가운데가 옅다)까지 따라 그린다 — 가운데 한 줄이 아니라 행 평균으로 잰다. 모양 자체는 37번 묶음에서 본다. */
    const at = (pct) => { const y = Math.round(info.height * pct / 100); let sum = 0, n = 0; for (let x = 0; x < info.width; x += 8) { sum += data[(y * info.width + x) * 4 + 3]; n++; } return sum / n / 255; };
    const PTS = [[40, 0.122], [48, 0.301], [55, 0.490], [60, 0.574], [65, 0.637], [70, 0.682], [75, 0.702], [90, 0.702], [99, 0.702]];
    let worst = 0, where = '';
    for (const [p, want] of PTS) { const d = Math.abs(at(p) - want); if (d > worst) { worst = d; where = p + '% → ' + at(p).toFixed(3) + ' (원본 ' + want + ')'; } }
    t('PAP 릴스 그림자 알파가 원본 행 평균과 ±0.03 안이다', worst <= 0.03, '최대 차이 ' + worst.toFixed(4) + ' @ ' + where);
    t('PAP 릴스 그림자는 위에서 28% 부터다', at(26) === 0 && at(32) > 0, at(26) + ' / ' + at(32));
  }

  /* 화면 = 서버. 화면의 applyLayout 을 꺼내 모든 브랜드·판형·매체에서 서버 기본값과 대조한다. */
  {
    /* 2026-12-10: 자리를 매체가 아니라 '자리의 종류'(커버용 image · 본문용 video)로 고르게 됐다 — layVals(lay). 서버에서는 layoutMedia 다. */
    const m = UI.match(/function layoutOv\(lay\)\{[\s\S]*?\n\}\nfunction layVals\(lay\)\{[\s\S]*?\n\}/);
    t('화면에 layoutOv · applyLayout 이 있다', !!m && /function applyLayout\(\)\{\s*layNow = layFor\(cur\(\)\);\s*var lv = layVals\(layNow\), k;\s*for\(k in lv\) opts\[k\] = lv\[k\];\s*\}/.test(UI));
    if (m) {
      const run = new Function('B', 'aspect', 'media', 'variantKey',
        'function brand(){ return B; } function variantOf(){ return B.logoVariants.filter(function(v){ return v.key === variantKey; })[0]; }\n'
        + m[0] + '\nreturn layVals(media);');
      const bad = [];
      for (const B of BL.listBrands()) for (const a of BL.listAspects()) for (const media of ['image', 'video']) for (const v of B.logoVariants) {
        const s = BL.resolveStudioOpts({ brand: B.key, aspect: a.key, media, logoVariant: v.key });
        const c = run(B, a.key, media, v.key);
        for (const k of ['logoPct', 'padPct', 'scrimPct', 'scrimAlpha', 'scrimKnee', 'scrimPow']) {
          if (c[k] !== s[k]) bad.push([B.key, a.key, media, v.key, k, c[k], s[k]].join(' '));
        }
      }
      t('화면의 기본 자리가 서버와 같다 (브랜드×판형×매체×로고 전부)', bad.length === 0, bad.slice(0, 5).join(' | '));
    }
    t('판형을 바꾸면 그 판형의 자리로 옮긴다', /aspect=a; applyLayout\(\); invalidate\(\); syncAll\(\);/.test(UI));
    t('사진↔영상이 바뀌어도 옮긴다', /applyLayout\(\); scheduleTextPreview\(\);\s*syncPage\(\)/.test(UI));
    t('로고 변형을 바꿔도 판형 자리를 지킨다', /applyLayout\(\);\s*syncRanges\(\); loadLogo\(\);/.test(UI) && !/opts\.logoPct = vv\.pct/.test(UI));
    t('글자 미리보기에 매체를 실어 보낸다', /aspect: aspect, media: media, layoutMedia: layNow, textEnabled: true/.test(UI)
      && /media: body\.media === 'video' \? 'video' : 'image'/.test(R('api/admin/studio/text-preview.js')));
    t('설정 응답에 판형별 자리가 실려 간다',
      !!BL.listBrands().find((b) => b.key === 'pepperit').layouts['9:16'].all
      && !!BL.listBrands().find((b) => b.key === 'pap').layouts['9:16'].video);
  }

  t('페퍼릿 계정명이 실제 계정이다 (@pepperitmag)',
    BL.listBrands().find((b) => b.key === 'pepperit').igAccount === '@pepperitmag'
    && !/igAccount: '@pepperit\.magazine'/.test(R('api/_lib/brandLayout.js')));
}

console.log('\n[19] 아이폰 홈 화면 앱');
{
  const sharp = require('sharp');
  const MF = JSON.parse(R('frontend/insta-studio-manifest.json'));
  t('앱으로 열면 스튜디오가 뜬다 (start_url)', MF.start_url === '/pap-edit', MF.start_url);
  /* id 는 그대로 둔다 — 주소가 바뀌어도 같은 앱이다. */
  t('앱의 id 는 주소를 바꿔도 그대로다', MF.id === '/insta-studio', MF.id);
  t('주소창 없이 연다 (standalone)', MF.display === 'standalone');
  /* 범위가 /insta-studio 뿐이면 로그인 화면(/auth)이 범위 밖이라 아이폰이 앱 안에
     브라우저 띠를 따로 띄운다. */
  t('로그인 화면도 앱 범위 안이다 (scope "/")', MF.scope === '/' && '/auth'.indexOf(MF.scope) === 0);
  t('홈 화면 이름이 잘리지 않게 짧다', typeof MF.short_name === 'string' && MF.short_name.length <= 12, MF.short_name);
  for (const ic of MF.icons) {
    const file = path.join(ROOT, 'frontend', ic.src.replace(/^\//, ''));
    const meta = fs.existsSync(file) ? await sharp(file).metadata() : null;
    t('아이콘 ' + ic.sizes + ' 이 실제로 그 크기다', !!meta && (meta.width + 'x' + meta.height) === ic.sizes, meta ? meta.width + 'x' + meta.height : '파일 없음');
  }
  {
    const meta = await sharp(path.join(ROOT, 'frontend/edit-icon-v4-180.png')).metadata();
    /* 아이폰은 투명한 아이콘의 빈 곳을 검게 칠한다 — 처음부터 불투명하게 둔다. */
    t('아이폰용 아이콘이 180×180 이고 불투명하다', meta.width === 180 && meta.height === 180 && !meta.hasAlpha);
    /* v3 · v4 (2026-12-09) 도메니코: "E,D,I,T 네 알파벳 글자를 각각 네모 모서리에 위치해주고 가운데 pap로고를 배치해줘", 이어서 "e d i t 글자 크기를 반으로 줄여줘"(v4).
       아이폰은 모서리를 둥글게 깎는다(반지름 22% 쯤). 글자가 그 선 밖으로 나가면 잘린다 —
       깎이는 귀퉁이에는 밝은 픽셀이 없어야 하고, 네 귀퉁이 구역과 가운데에는 있어야 한다. */
    const { data } = await sharp(path.join(ROOT, 'frontend/edit-icon-v4-512.png')).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const S = 512, R = S * 0.225, lit = (x, y) => data[(y * S + x) * 3] > 120;
    let cut = 0; const zone = { tl: 0, tr: 0, bl: 0, br: 0, mid: 0 };
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      if (!lit(x, y)) continue;
      const cx = x < R ? R : (x > S - R ? S - R : x), cy = y < R ? R : (y > S - R ? S - R : y);
      if ((x - cx) * (x - cx) + (y - cy) * (y - cy) > R * R) cut++;
      if (x > S * 0.3 && x < S * 0.7 && y > S * 0.35 && y < S * 0.65) zone.mid++;
      else if (x < S * 0.33 && y < S * 0.33) zone.tl++; else if (x > S * 0.67 && y < S * 0.33) zone.tr++;
      else if (x < S * 0.33 && y > S * 0.67) zone.bl++; else if (x > S * 0.67 && y > S * 0.67) zone.br++;
    }
    t('아이콘: 네 귀퉁이에 글자가 하나씩, 가운데에 로고가 있다', zone.tl > 300 && zone.tr > 300 && zone.bl > 150 && zone.br > 300 && zone.mid > 3000, JSON.stringify(zone));
    t('아이콘: 아이폰이 깎는 귀퉁이에 걸리는 글자가 없다', cut === 0, String(cut));
  }
  t('화면이 매니페스트와 아이폰용 아이콘을 건다',
    /<link rel="manifest" href="\/insta-studio-manifest\.json">/.test(UI) && /<link rel="apple-touch-icon" href="\/edit-icon-v4-180\.png">/.test(UI));
  t('아이폰에서 앱처럼 열리게 한다',
    /<meta name="apple-mobile-web-app-capable" content="yes">/.test(UI) && /<meta name="apple-mobile-web-app-title" content="[^"]{1,12}">/.test(UI));
  t('노치·홈 바를 피한다', /viewport-fit=cover/.test(UI) && /safe-area-inset-top/.test(UI) && /safe-area-inset-bottom/.test(UI));
  t('앱으로 열렸는지 아이폰 방식으로도 본다', /navigator\.standalone === true/.test(UI) && /display-mode: standalone/.test(UI));
  /* 홈 화면 앱에는 브라우저 새로고침이 없다. 설정을 못 받으면 갇힌다. */
  t('앱에서만 새로고침 버튼이 보인다', /header \.reload\{display:none/.test(UI) && /body\.app header \.reload\{display:inline-flex/.test(UI)
    && /window\.location\.reload\(\)/.test(UI));
  t('설정을 받기 전에 새로고침 버튼부터 건다',
    UI.indexOf('setupApp();') > 0 && UI.indexOf('setupApp();') < UI.indexOf("fetch('/api/admin/studio/config'"));
  t('설치 안내는 아이폰 사파리에서, 아직 앱이 아닐 때만',
    /if\(isIOS\(\) && !isStandalone\(\) && !dismissed\)/.test(UI));
  t('닫으면 다시 안 뜬다', /localStorage\.setItem\('pap-studio-install-hint', '1'\)/.test(UI));
  t('앱 안 브라우저에서는 사파리로 열라고 알린다', /isInAppBrowser\(\)/.test(UI) && /KAKAOTALK\|Instagram/.test(UI));
  /* 이름은 도메니코가 지었다(2026-12-09). 'PAP 스튜디오'는 /studio 의 PAP STUDIO 와 겹쳤다. */
  t('앱 이름이 PAP EDIT 다 — 매니페스트·아이폰 제목·화면 제목이 같다',
    MF.name === 'PAP EDIT' && MF.short_name === 'PAP EDIT'
    && /<meta name="apple-mobile-web-app-title" content="PAP EDIT">/.test(UI) && /<title>PAP EDIT<\/title>/.test(UI)
    && !/studio-icon-|PAP 스튜디오">/.test(UI) && !fs.existsSync(path.join(ROOT, 'frontend/studio-icon-180.png')));
  t('사이트 본래의 매니페스트는 건드리지 않았다', JSON.parse(R('frontend/manifest.json')).start_url === '/');
  t('오프라인 캐시를 두지 않는다 (서버가 굽는 도구다)', !/serviceWorker\.register/.test(UI));
}

console.log('\n[20] 페퍼릿 제목의 분홍 강조');
{
  const sharp = require('sharp');
  const TLh = require(path.join(ROOT, 'api/_lib/textLayer.js'));
  const m = (line, terms) => TLh.highlightMask(line, terms).map((b) => (b ? '1' : '0')).join('');
  t('칠할 말이 놓인 글자만 표시한다', m('제니가 수키면', ['제니']) === '1100000');
  t('여러 번 나오면 전부 칠한다', m('제니 제니', ['제니']) === '11011');
  t('여러 말을 한꺼번에', m('제니가 수키면', ['제니', '수키']) === '1100110');
  t('없는 말·빈 말은 아무것도 안 칠한다', m('제니가 수키면', ['로제', '', '  ']) === '0000000');
  t('이모지 한 글자를 반쪽으로 세지 않는다', m('반짝✨끝', ['끝']) === '0001' && TLh.highlightMask('😀a', ['a']).length === 2);

  t('강조색은 템플릿의 ff98b9 다', BL.TEXT.pepperit.highlight.color === '#ff98b9');
  t('PAP 에는 강조색이 없다', !BL.TEXT.pap.highlight);
  t('쉼표·줄바꿈으로 여러 말을 받는다',
    JSON.stringify(BL.parseHighlight(' 제니 , 수키\n로제，지수')) === JSON.stringify(['제니', '수키', '로제', '지수']));
  t('말이 너무 많거나 길면 자른다',
    BL.parseHighlight('a,b,c,d,e,f,g,h').length === 6 && BL.parseHighlight('x'.repeat(100))[0].length === 40);

  /* 실제로 그려서: 템플릿 합성본([Pepperit]Main_9X16_2026, 가운데 정렬 변형)에서
     분홍 픽셀(255,152,185)은 x 296~443 에 있다 — "제니" 두 글자다. */
  const base = { brand: 'pepperit', aspect: '9:16', media: 'video', textEnabled: true, textAlign: 'center', text: { ko: '제니가 수키면\n무조건 탑승이지' } };
  async function scan(input) {
    const o = BL.resolveStudioOpts(input);
    const { data, info } = await sharp(await TLh.textLayerPng({ W: o.W, H: o.H, blocks: o.text.blocks })).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const pink = [1e9, 1e9, -1, -1], ink = [1e9, 1e9, -1, -1]; let nPink = 0, nWhite = 0, nOther = 0;
    const grow = (b, x, y) => { if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y; };
    for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) {
      const i = (y * info.width + x) * 4;
      if (data[i + 3] < 250) { if (data[i + 3] > 128) grow(ink, x, y); continue; }
      grow(ink, x, y);
      if (data[i] === 255 && data[i + 1] === 152 && data[i + 2] === 185) { nPink++; grow(pink, x, y); }
      else if (data[i] === 255 && data[i + 1] === 255 && data[i + 2] === 255) nWhite++;
      else nOther++;
    }
    return { pink, ink, nPink, nWhite, nOther };
  }
  const plain = await scan(base);
  const hi = await scan({ ...base, textHighlight: '제니' });
  t('강조를 안 적으면 분홍이 한 점도 없다', plain.nPink === 0 && plain.nWhite > 1000, JSON.stringify(plain));
  t('"제니" 가 템플릿과 같은 자리(x 296~443)에 분홍으로 나온다',
    hi.nPink > 1000 && Math.abs(hi.pink[0] - 296) <= 3 && Math.abs(hi.pink[2] - 443) <= 3, JSON.stringify(hi.pink) + ' n=' + hi.nPink);
  t('분홍은 첫 줄에만 있다 (템플릿 제목 1304~1480 의 윗줄)', hi.pink[1] >= 1300 && hi.pink[3] <= 1400, JSON.stringify(hi.pink));
  /* 분홍 글자와 흰 글자가 맞닿는 경계에서는 두 색이 섞인 픽셀이 몇 개 나올 수 있다.
     내 맥에서는 0개였는데 Vercel 빌드 환경(다른 librsvg)에서는 16개(0.05%)가 나와,
     '=== 0' 으로 적었던 이 검사가 배포 관문을 막았다(2026-12-09, aeebcc59 배포 실패).
     렌더러마다 달라지는 값은 비율로 본다. */
  t('나머지 글자는 흰색 그대로다 (경계에서 섞인 픽셀 0.5% 이하)', hi.nWhite > 1000 && hi.nOther <= hi.nWhite * 0.005,
    'white=' + hi.nWhite + ' other=' + hi.nOther);
  t('색만 바뀌고 글자 자리는 그대로다', JSON.stringify(hi.ink) === JSON.stringify(plain.ink), JSON.stringify(hi.ink) + ' vs ' + JSON.stringify(plain.ink));
  t('칠한 넓이 + 안 칠한 넓이 = 원래 넓이', Math.abs((hi.nPink + hi.nWhite) - plain.nWhite) <= plain.nWhite * 0.002,
    (hi.nPink + hi.nWhite) + ' vs ' + plain.nWhite);
  const papHi = BL.resolveStudioOpts({ brand: 'pap', textEnabled: true, text: { ko: '제니' }, textHighlight: '제니' });
  t('PAP 은 강조를 보내도 무시한다', papHi.text.blocks.every((b) => !b.highlight.length && !b.highlightColor));
  /* celebThumb 등 기존 호출은 highlight 를 안 넘긴다 — 결과가 한 글자도 달라지면 안 된다. */
  t('강조를 안 쓰는 호출은 종전 경로 그대로다', /if \(!terms\.length\) \{ ds\.push\(lineToPath\(font, line, x, y, px, trackPx, sy\)\); return; \}/.test(R('api/_lib/textLayer.js')));

  t('화면: 강조색이 있는 브랜드에만 입력칸이 뜬다', /if\(spec\.highlight\)\{/.test(UI) && /hi\.id = 'textHi'/.test(UI));
  t('화면: 미리보기와 굽기 둘 다 강조할 말을 보낸다', (UI.match(/textHighlight: textHi/g) || []).length === 2);
  t('화면: 입력칸 글자가 16px 이상이다 (아이폰 확대 방지)',
    /textarea\{[^}]*font-size:16px/.test(UI) && /input\.txt\{[^}]*font-size:16px/.test(UI)
    && !/font:\d+px\/[\d.]+ inherit/.test(UI));
}

console.log('\n[21] 글자 그림자 — 템플릿에 있지만 꺼져 있는 장치');
{
  const sharp = require('sharp');
  const TLs = require(path.join(ROOT, 'api/_lib/textLayer.js'));
  /* 값은 `scripts/layout-probe.py <PSD> --effects` 가 읽은 드롭 섀도(1080 폭 기준 크기 100 · 200px). */
  t('PAP 값: 검정 60% · 크기 100/1080', BL.TEXT.pap.shadow.opacity === 60 && Math.abs(BL.TEXT.pap.shadow.sizePct - 100 / 1080 * 100) < 0.01);
  t('페퍼릿 값: 검정 50% · 크기 200/1080', BL.TEXT.pepperit.shadow.opacity === 50 && Math.abs(BL.TEXT.pepperit.shadow.sizePct - 200 / 1080 * 100) < 0.01);

  const base = { brand: 'pap', aspect: '4:5', media: 'video', textEnabled: true, text: { ko: '이번 주,\n파리에서 주목해야 할 것들' } };
  const off = BL.resolveStudioOpts(base), on = BL.resolveStudioOpts({ ...base, textShadow: true });
  /* 템플릿에서 효과 전체 스위치가 꺼져 있다 — 합성본을 재도 글자 둘레가 어둡지 않다.
     그래서 기본은 끔이고, 사람이 켰을 때만 깐다. */
  t('기본은 끔이다 (템플릿과 같다)', off.text.shadow === null);
  t('참(true)을 보냈을 때만 켜진다', on.text.shadow && on.text.shadow.opacity === 60
    && BL.resolveStudioOpts({ ...base, textShadow: 'yes' }).text.shadow === null);
  t('크기 100px → σ 50px (폭 1080 기준)', Math.abs(on.text.shadow.sigma - 50) < 0.1, String(on.text.shadow && on.text.shadow.sigma));
  t('판형이 커지면 그림자도 같이 커진다',
    Math.abs(BL.resolveStudioOpts({ ...base, media: 'image', textShadow: true }).text.shadow.sigma - 100) < 0.2);

  const stat = async (png) => {
    const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    let glyph = 0, shade = 0, maxShade = 0, nonBlackShade = 0, far = 0;
    for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) {
      const i = (y * info.width + x) * 4, a = data[i + 3];
      if (a === 255 && data[i] === 255) { glyph++; continue; }
      if (a > 0 && a < 250 && data[i] < 40) { shade++; if (a > maxShade) maxShade = a; if (data[i] + data[i + 1] + data[i + 2] > 0) nonBlackShade++; }
      if (y < info.height * 0.25 && a > 2) far++;
    }
    return { glyph, shade, maxShade, nonBlackShade, far };
  };
  const pOff = await TLs.textLayerPng({ W: off.W, H: off.H, blocks: off.text.blocks, shadow: off.text.shadow });
  const pOn = await TLs.textLayerPng({ W: on.W, H: on.H, blocks: on.text.blocks, shadow: on.text.shadow });
  const plain = await TLs.textLayerPng({ W: off.W, H: off.H, blocks: off.text.blocks });
  t('끄면 종전 결과와 한 바이트도 다르지 않다', Buffer.compare(pOff, plain) === 0);
  const a = await stat(pOff), b = await stat(pOn);
  t('켜면 글자 둘레에 그림자가 깔린다', b.shade > a.shade * 5 && b.shade > 50000, 'off=' + a.shade + ' on=' + b.shade);
  /* 그림자 색은 **글자가 전혀 닿지 않는 픽셀에서만** 본다.
     처음엔 "어두운 반투명 픽셀 중 검정이 아닌 것"을 셌는데, 글자 가장자리의 반투명 흰
     픽셀이 그림자 위에 얹히면 회색이 된다. 그 수가 렌더러마다 달라서(내 맥 5개,
     Vercel 422개 = 0.76%) 배포 관문을 두 번째로 막았다(1036e00d 배포 실패).
     가장자리를 세지 않으면 렌더러와 무관하다 — 거기엔 우리가 채운 검정뿐이다. */
  {
    const A = await sharp(plain).ensureAlpha().raw().toBuffer();
    const B = await sharp(pOn).ensureAlpha().raw().toBuffer();
    let pure = 0, tinted = 0;
    for (let i = 0; i < A.length; i += 4) {
      if (A[i + 3] !== 0 || B[i + 3] === 0) continue;        // 글자가 닿았거나 그림자가 없는 곳은 건너뛴다
      if (B[i] === 0 && B[i + 1] === 0 && B[i + 2] === 0) pure++; else tinted++;
    }
    t('그림자는 검정이다 (글자가 닿지 않는 곳에서)', pure > 50000 && tinted === 0, 'pure=' + pure + ' tinted=' + tinted);
  }
  t('그림자가 불투명도(60%)를 넘지 않는다', b.maxShade > 10 && b.maxShade <= Math.round(255 * 0.6) + 1, String(b.maxShade));
  t('글자는 그대로 흰색이다 (그림자가 글자를 덮지 않는다)', Math.abs(b.glyph - a.glyph) <= a.glyph * 0.01, a.glyph + ' vs ' + b.glyph);
  t('글자에서 먼 곳(캔버스 위쪽 1/4)은 비어 있다', b.far === 0, String(b.far));

  t('굽기와 미리보기 둘 다 그림자를 넘긴다',
    /textLayerPng\(\{ W: opts\.W, H: opts\.H, blocks: opts\.text\.blocks, shadow: opts\.text\.shadow \}\)/.test(RENDER)
    && /sigma: full\.text\.shadow\.sigma \* k/.test(R('api/admin/studio/text-preview.js')));
  t('화면: 그림자 단추가 있고 두 요청에 실어 보낸다',
    /id="btnShadow"/.test(UI) && (UI.match(/textShadow: textShadow/g) || []).length === 2);
  t('화면: 그림자 단추는 처음에 꺼져 있다', /textShadow = false;/.test(UI) && /id="btnShadow" aria-pressed="false"/.test(UI));
  t('재는 도구가 "효과 전체가 꺼져 있다"를 알려 준다', /masterFXSwitch/.test(R('scripts/layout-probe.py')) && /효과 전체가 꺼져 있습니다/.test(R('scripts/layout-probe.py')));
}

console.log('\n[22] 여러 장 — 표지 · 사진만 · 속지 · 마지막 장');
{
  /* 도메니코 2026-12-09: 카드뉴스 앱의 구성(표지 · 속지 · 마지막 장)을 PAP EDIT 에도.
     틀은 전부 우리 레이아웃 폴더의 PSD 에서 쟀다 — (일반) 내용.psb · [Pepperit]Sub_4x5_2026.psd.
     아래 목표 상자는 그 PSD 의 글자 레이어 bbox 다(1080 폭).

     ⚠️ 픽셀 검사는 "내 맥에서 0개" 를 기준으로 삼지 않는다(CLAUDE.md, 12/09 배포 관문 2회 실패).
     Vercel 의 렌더러는 가장자리를 다르게 칠한다 — 변의 자리는 ±4px, 밝기는 넓은 띠의 평균으로 본다. */
  const sharp = require(path.join(ROOT, 'node_modules/sharp'));
  const PT = require(path.join(ROOT, 'api/_lib/pageTemplates.js'));
  const TL3 = require(path.join(ROOT, 'api/_lib/textLayer.js'));
  const PTsrc = R('api/_lib/pageTemplates.js'), TLsrc = R('api/_lib/textLayer.js');
  const W = 1080, H = 1350;
  const grayPng = (w, h, c) => sharp({ create: { width: w, height: h, channels: 3, background: c || '#808080' } }).png().toBuffer();
  const rgb = async (png) => sharp(png).removeAlpha().raw().toBuffer();
  const near = (got, want, tol) => got.every((v, i) => Math.abs(v - want[i]) <= tol);
  /* 글이 있는 그림과 없는 그림이 달라진 곳의 상자 = 글자 ink */
  async function inkOf(brand, template, text, h) {
    const hh = h || H, photo = await grayPng(W, hh);
    const a = await rgb(await PT.renderPage({ brand, template, raw: photo, logoRaw: null, W, H: hh, text }));
    const b = await rgb(await PT.renderPage({ brand, template, raw: photo, logoRaw: null, W, H: hh, text: {} }));
    let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
    for (let y = 0; y < hh; y++) for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 3;
      if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 60) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    return [x0, y0, x1 + 1, y1 + 1];
  }
  const T = {
    title: 'What to look forward to in \nParis this week',
    body: '요지 야마모토(Yohji Yamamoto)가 ‘복제(copy)’라는 개념을 탐구합니다. 고전 예술의 전통에서 복제는 단순한 모방이 아니라, 거장들의 기법과 규범, 그리고 서사를 배우는 과정이었습니다. 이번 전시는 ‘창조와 반복’ 사이의 끝없는 대화를 시각적으로 풀어냅니다. 지금, 센터 퐁피두-메츠(Centre Pompidou-Metz)에서 만나보세요.',
    sub: 'Yohji Yamamoto has been invited to copy. Copying was central to the classical tradition. Copying the works of great artists is a tool for learning about the canons, techniques and stories. See it all at Centre Pompidou-Metz.',
    quote: 'The Impact:\nRosalia’s ‘Lux’ lead\n“Berghain”',
    box: '깊은 바다를 떠올리게 하는 실루엣과 반짝이는 디테일, \n그리고 차가운 듯 몽환적인 무드까지.  등장과 동시에 시선을 \n끌어당긴 그녀의 모습은 마치 현실로 올라온 인어공주를 연상시켰다.',
    label: '얇고 긴 아치형 눈썹에\n주근깨 포인트!',
  };

  console.log('  · 틀 표');
  const papT = PT.listTemplates('pap'), pepT = PT.listTemplates('pepperit');
  /* 2026-12-10: 레이아웃 폴더의 나머지 틀이 뒤에 붙었다(pageSheets · [28]). 손으로 짠 틀이 앞에, 순서 그대로다. */
  t('PAP: 긴 글 · 아카이브 · 카드 · 짧은 글 (그 뒤에 표로 옮긴 틀)', papT.map((x) => x.key).slice(0, 4).join(',') === 'long,archive,card,short' && papT.slice(4).every((x) => x.key === 'grid' || PT.getTemplate('pap', x.key).sheet === true) && papT[papT.length - 1].key === 'grid', papT.map((x) => x.key).join(','));
  t('페퍼릿: 아래 글상자 · 작은 글상자 · 마지막 장 (그 뒤에 표로 옮긴 틀)', pepT.map((x) => x.key).slice(0, 3).join(',') === 'box,label,end' && pepT.slice(3).every((x) => x.key === 'grid' || PT.getTemplate('pepperit', x.key).sheet === true), pepT.map((x) => x.key).join(','));
  /* 도메니코 2026-12-09: "PAP은 마지막 장 없이". */
  t('PAP 에는 마지막 장이 없다', papT.every((x) => x.key !== 'end' && !x.once) && papT.filter((x) => !x.photo).every((x) => PT.getTemplate('pap', x.key).sheet === true));
  t('마지막 장은 사진이 필요 없다', pepT.filter((x) => !x.photo).map((x) => x.key).join(',') === 'end');
  t('모르는 틀 · 모르는 브랜드는 없다고 답한다', PT.getTemplate('pap', 'box') === null && PT.getTemplate('nope', 'long') === null
    && PT.getTemplate('pap', 'constructor') === null && PT.getTemplate('pap', '__proto__') === null);
  t('칸마다 이름과 줄 수가 있다', papT.concat(pepT).every((x) => x.fields.every((f) => f.key && f.label && f.rows > 0)));
  t('장 띠에 적을 짧은 이름이 있다', papT.concat(pepT).every((x) => x.short && x.short.length <= 4));
  t('사진을 흐려 쓰는 틀만 미리보기에 사진이 필요하다 (페퍼릿 글상자 · PAP 카드)', pepT.filter((x) => x.needsPhoto).map((x) => x.key).join(',') === 'box,grid' && papT.filter((x) => x.needsPhoto).map((x) => x.key).join(',') === 'card,fwType2,fwSplit,grid');
  {
    const lg = pepT.filter((x) => x.key === 'box')[0].logo;
    t('페퍼릿 속지 로고 자리: 왼쪽 103 · 위 62 · 폭 227 (1080 기준)',
      lg && Math.abs(lg.leftPct * 10.8 - 103) < 0.01 && Math.abs(lg.topPct * 10.8 - 62) < 0.01 && Math.abs(lg.widthPct * 10.8 - 227) < 0.01, JSON.stringify(lg));
  }
  /* 페퍼릿 옆 색상 패널(Sub-3)의 제목 글꼴 CanelaDeck 은 폴더에 시험판(Trial)만 있다.
     도메니코 2026-12-09: "정식 글꼴을 사서 알려줄게" — 그때까지 넣지 않는다. */
  t('옆 색상 패널은 아직 없다 (글꼴 라이선스 전)', PT.getTemplate('pepperit', 'side') === null && !/canela/i.test(Object.values(TL3.FONT_FILES).join(' ')));
  t('속지가 쓰는 글꼴 파일이 다 있다', ['interItalic', 'interBold', 'interExtraLight', 'pretendardMedium', 'pretendardBold', 'notoRegular']
    .every((k) => TL3.FONT_FILES[k] && fs.existsSync(path.join(ROOT, 'api/_assets', TL3.FONT_FILES[k]))));
  t('마지막 장 그림 · 유리 덮개 그림이 있다', fs.existsSync(path.join(ROOT, 'api/_assets/pepperit/end.png')) && fs.existsSync(path.join(ROOT, 'api/_assets/pepperit/sub1-veil.png')));

  console.log('  · 글자 윤곽 — NaN 이 섞이지 않는다');
  {
    /* opentype.js 2.0 의 toPathData(2) 는 좌표가 정수에 아주 가까우면(346.00000000000006) 'NaN' 을 낸다.
       d 에 NaN 이 있으면 librsvg 가 거기서 멈춰 글자가 잘린다 — 가운데 정렬 속지에서 실제로 잘렸다. */
    const fake = { commands: [{ type: 'M', x: 346.00000000000006, y: 1e-9 }, { type: 'C', x1: 5.7e-14, y1: -0.004, x2: 2.999999999, y2: 7, x: 1 / 3, y: NaN }, { type: 'Q', x1: 1, y1: 2, x: 3, y: 4 }, { type: 'L', x: -1.005, y: 2 }, { type: 'Z' }] };
    const d = TL3.pathD(fake);
    t('정수에 붙은 값 · 지수 꼴 값도 숫자로 찍힌다', !/NaN|e[-+]\d|Infinity/.test(d) && /^M346 0C0 0 3 7 0\.33 0Q1 2 3 4L/.test(d), d);
    let nan = 0, total = 0, worst = 0;
    for (const fk of ['notoRegular', 'paperlogy', 'interBold']) {
      const f = TL3.loadFont(fk);
      for (const ch of '형눈썹가제니ARg') for (let x = 100; x < 160; x += 0.37) {
        const p = f.getPath(ch, x, 1054.7, 30), mine = TL3.pathD(p);
        total++; if (/NaN/.test(mine)) nan++;
        /* optimize:false — 라이브러리는 기본으로 겹치는 점(닫는 선 등)을 솎아 낸다. 모양은 같고 개수만 달라서,
           숫자를 하나씩 맞대려면 솎기를 꺼야 한다. */
        const lib = p.toPathData({ decimalPlaces: 2, optimize: false, flipY: false });
        if (!/NaN/.test(lib)) {
          /* 라이브러리가 멀쩡할 때는 같은 숫자여야 한다 — 다른 화면(셀럽 썸네일 등)의 글자가 달라지지 않는다. */
          const A = (mine.match(/-?\d+(?:\.\d+)?/g) || []).map(Number), B = (lib.match(/-?\d+(?:\.\d+)?/g) || []).map(Number);
          if (A.length !== B.length) worst = 99; else for (let i = 0; i < A.length; i++) worst = Math.max(worst, Math.abs(A[i] - B[i]));
        }
      }
    }
    t('세 글꼴 × 여러 자리에서 NaN 이 한 번도 없다', nan === 0 && total > 1000, nan + ' / ' + total);
    t('라이브러리가 멀쩡한 자리에서는 숫자가 같다 (±0.01)', worst <= 0.0101, String(worst));
    t('조판은 라이브러리의 toPathData 를 쓰지 않는다', !/\.toPathData\(/.test(TLsrc.replace(/\/\*[\s\S]*?\*\//g, '')));
    const blk = (align, x) => ({ key: 'b', font: 'notoRegular', text: T.label, x, align, maxW: 713, maxLines: 3, px: 30, lead: 40, trackEm: 0, baseline: 1054.7, color: '#000000' });
    const box = async (b) => {
      const { data, info } = await sharp(await TL3.textLayerPng({ W, H, blocks: [b] })).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
      for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) if (data[(y * info.width + x) * 4 + 3] > 40) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      return [x0, y0, x1 + 1, y1 + 1];
    };
    const c = await box(blk('center', 316)), l = await box(blk('left', 184));
    /* 고치기 전: 가운데 [184,1030,357,1057] — 첫 줄이 '형'에서 끊기고 둘째 줄이 없었다. */
    t('가운데 정렬도 두 줄이 다 그려진다', (c[3] - c[1]) >= 60 && Math.abs((c[2] - c[0]) - (l[2] - l[0])) <= 3, JSON.stringify(c) + ' vs 왼쪽 ' + JSON.stringify(l));
  }

  console.log('  · PAP 긴 글 — (일반) 내용.psb');
  {
    const a = await inkOf('pap', 'long', { title: T.title });
    t('제목 ink = PSD [102,95,576,178] ±4px', near(a, [102, 95, 576, 178], 4), JSON.stringify(a));
    const b = await inkOf('pap', 'long', { body: T.body, sub: T.sub });
    t('본문+영문 ink = PSD [100,279,939,1158] ±4px', near(b, [100, 279, 939, 1158], 4), JSON.stringify(b));
    const kb = TL3.layoutBlock({ font: 'pretendardMedium', text: T.body, x: 0, maxW: PT.LONG.maxW, maxLines: 20, px: 50, lead: 70, trackEm: -20, baseline: 0 }).lines;
    const ks = TL3.layoutBlock({ font: 'interExtraLight', fallback: 'pretendardMedium', text: T.sub, x: 0, maxW: PT.LONG.maxW, maxLines: 20, px: 38, lead: 58, trackEm: -40, baseline: 0 }).lines;
    t('줄바꿈이 템플릿과 같다 (본문 8줄 · 영문 5줄)', kb.length === 8 && ks.length === 5 && /Centre$/.test(kb[6]) && /Copying$/.test(ks[0]), kb.length + ' / ' + ks.length);
    /* 사진 위에 검정 60% — 회색(128) 은 51 이 된다. */
    const px = await rgb(await PT.renderPage({ brand: 'pap', template: 'long', raw: await grayPng(W, H), logoRaw: null, W, H, text: {} }));
    const v = px[(1300 * W + 1000) * 3];
    t('사진 전체에 검정 60% 가 덮인다', Math.abs(v - 128 * 0.4) <= 3, String(v));
    const tall = await inkOf('pap', 'long', { title: T.title }, 1920);
    t('판형이 길어져도 제목은 위에서 같은 자리다', near(tall, [102, 95, 576, 178], 4), JSON.stringify(tall));
    const long2 = await inkOf('pap', 'long', { body: (T.body + ' ').repeat(6) });
    t('글이 넘쳐도 바닥 여백(110) 아래로 내려가지 않는다', long2[3] <= H - 110 + 14 && long2[3] > H - 260, JSON.stringify(long2));
  }

  console.log('  · PAP 짧은 글 — 모두 대문자 · 세로 130%');
  {
    const a3 = await inkOf('pap', 'short', { quote: T.quote });
    const a1 = await inkOf('pap', 'short', { quote: 'Rosalia’s ‘Lux’ lead' });
    /* 처음엔 이름(Inter-Bold)과 크기(58)만 읽고 그려 폭이 491 이었다. 레이어를 열어 보니
       대문자에 세로 130% 였다 — FontCaps 2 · VerticalScale 1.3. */
    t('세 줄 ink = PSD [235,578,845,771] ±4px', near(a3, [235, 578, 845, 771], 4), JSON.stringify(a3));
    t('한 줄 ink = PSD [235,647,845,704] ±4px', near(a1, [235, 647, 845, 704], 4), JSON.stringify(a1));
    t('소문자로 적어도 대문자로 나간다', JSON.stringify(TL3.layoutBlock({ font: 'interBold', text: 'lux', caps: true, x: 0, maxW: 900, maxLines: 1, px: 58, lead: 68, baseline: 0 }).lines) === '["LUX"]');
    const tall = await inkOf('pap', 'short', { quote: 'Rosalia’s ‘Lux’ lead' }, 1920);
    t('판형이 달라져도 화면 한가운데다', Math.abs((tall[1] + tall[3]) / 2 - ((647 + 704) / 2 + (1920 - 1350) / 2)) <= 4, JSON.stringify(tall));
    const ko = await inkOf('pap', 'short', { quote: '지금, 파리에서' });
    t('한글을 적어도 네모가 아니라 글자가 나온다', ko[2] - ko[0] > 250 && ko[3] - ko[1] > 40, JSON.stringify(ko));
  }

  console.log('  · 페퍼릿 아래 글상자 · 작은 글상자 — [Pepperit]Sub_4x5_2026.psd');
  {
    const a = await inkOf('pepperit', 'box', { body: T.box });
    t('글상자 글 ink = PSD [127,1043,953,1151] ±4px', near(a, [127, 1043, 953, 1151], 4), JSON.stringify(a));
    const tall = await inkOf('pepperit', 'box', { body: T.box }, 1440);
    t('3:4 에서는 바닥에서 같은 거리다', near(tall, [127, 1043 + 90, 953, 1151 + 90], 4), JSON.stringify(tall));

    /* 상자 그림자 — PSD: 검정 10% · 아래로 40 · 크기 80. 흰 사진 위에서 상자 밖이 얼마나 어두워지는지.
       고치기 전에는 sharp 가 크기 변경을 먼저 해 버려 흐림이 1/4 만 걸렸다:
       상자 옆 10px 이 −23(템플릿 −8), 50px 밖은 0(템플릿 −2.5). 띠의 평균으로 본다. */
    const white = await grayPng(W, H, '#ffffff');
    const px = await rgb(await PT.renderPage({ brand: 'pepperit', template: 'box', raw: white, logoRaw: null, W, H, text: {} }));
    const dark = (x0, x1, y0, y1) => { let s = 0, n = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { s += 255 - px[(y * W + x) * 3]; n++; } return s / n; };
    const below = dark(200, 880, 1242, 1262), farBelow = dark(200, 880, 1292, 1332), side = dark(88, 98, 1000, 1200), farSide = dark(50, 70, 1000, 1200), above = dark(200, 880, 940, 955);
    t('그림자가 상자 아래로 넓게 퍼진다', below > 8 && below < 26 && farBelow > 0.8 && farBelow < below * 0.5, below.toFixed(1) + ' → ' + farBelow.toFixed(1));
    t('옆으로는 아래보다 옅다 (아래로 40 내려 깔린다)', side > 3 && side < below * 0.8 && farSide > 0.8, side.toFixed(1) + ' / ' + farSide.toFixed(1));
    t('위로는 거의 없다', above < side, above.toFixed(1));
    t('그림자를 두 번에 나눠 굽는다 (줄이고 흐린 뒤 → 늘린다)', /const small = await sharp\(Buffer\.from\(svg\)\)\.flatten\([^)]*\)\.blur\([^;]*\.png\(\)\.toBuffer\(\);\s*const m = await sharp\(small\)\.resize\(W, H/.test(PTsrc));

    /* 유리 상자 안은 사진을 흐린 것 + 크림색 덮개다. 위아래로 갈라 칠한 사진을 넣으면 상자 안에서 섞인다. */
    const split = await sharp({ create: { width: W, height: H, channels: 3, background: '#000000' } })
      .composite([{ input: await grayPng(W, 240, '#ffffff'), left: 0, top: 1097 }]).png().toBuffer();   // 상자 가운데(y≈1097)에서 검정→흰
    const sp = await rgb(await PT.renderPage({ brand: 'pepperit', template: 'box', raw: split, logoRaw: null, W, H, text: {} }));
    const at = (x, y) => sp[(y * W + x) * 3];
    t('상자 안은 사진이 흐려져 있다 (경계가 번진다)', at(540, 1097 - 6) > 25 && at(540, 1097 + 6) < 250 && at(540, 1097 - 6) < at(540, 1097 + 6), at(540, 1091) + ' → ' + at(540, 1103));
    t('상자 밖은 사진 그대로다', at(40, 1000) <= 3 && at(40, 1200) >= 250, at(40, 1000) + ' / ' + at(40, 1200));

    const lab = await rgb(await PT.renderPage({ brand: 'pepperit', template: 'label', raw: await grayPng(W, H), logoRaw: null, W, H, text: { body: T.label } }));
    let tb = [1e9, 1e9, -1, -1], bb = [1e9, 1e9, -1, -1];
    for (let y = 900; y < H; y++) for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 3, r = lab[i], g = lab[i + 1], b = lab[i + 2];
      if (r < 90 && g < 90 && b < 90) { tb = [Math.min(tb[0], x), Math.min(tb[1], y), Math.max(tb[2], x + 1), Math.max(tb[3], y + 1)]; }
      if (r > 235 && g > 190 && g < 225 && b > 205) { bb = [Math.min(bb[0], x), Math.min(bb[1], y), Math.max(bb[2], x + 1), Math.max(bb[3], y + 1)]; }
    }
    t('딱지 글 ink = PSD [183,1029,448,1097] ±4px', near(tb, [183, 1029, 448, 1097], 4), JSON.stringify(tb));
    t('딱지 상자 = PSD [92,1005,540,1121] ±4px (글 폭에 맞춰 늘어난다)', near(bb, [92, 1005, 540, 1121], 4), JSON.stringify(bb));
    const none = await rgb(await PT.renderPage({ brand: 'pepperit', template: 'label', raw: await grayPng(W, H), logoRaw: null, W, H, text: { body: '  ' } }));
    let pink = 0; for (let i = 0; i < none.length; i += 3) if (none[i] > 235 && none[i + 1] > 190 && none[i + 1] < 225 && none[i + 2] > 205) pink++;
    t('글이 없으면 딱지도 없다', pink === 0, String(pink));
  }

  console.log('  · 마지막 장 · 결과물 · 미리보기 덮개');
  {
    const end = await PT.renderPage({ brand: 'pepperit', template: 'end', raw: null, logoRaw: null, W: 1080, H: 1440 });
    const em = await sharp(end).metadata();
    const src = await sharp(path.join(ROOT, 'api/_assets/pepperit/end.png')).metadata();
    t('마지막 장은 사진 없이 구워진다', em.width === 1080 && em.height === 1440);
    t('마지막 장 원본은 3:4 다 (페퍼릿 기본 판형)', src.width * 4 === src.height * 3, src.width + 'x' + src.height);
    let threw = false; try { await PT.renderPage({ brand: 'pap', template: 'long', raw: null, W, H }); } catch (e) { threw = true; }
    t('사진이 필요한 틀에 사진이 없으면 던진다', threw);
    const f = await PT.renderPageFile({ brand: 'pap', template: 'long', raw: await grayPng(W, H), logoRaw: null, W: 2160, H: 2700, text: { title: T.title, body: 'a' } });
    const fm = await sharp(f.buffer).metadata();
    t('결과물은 표지와 같은 JPEG 4:4:4 · 2160 폭', f.ext === 'jpg' && f.mime === 'image/jpeg' && fm.format === 'jpeg' && fm.width === 2160 && fm.height === 2700 && fm.chromaSubsampling === '4:4:4', JSON.stringify([fm.format, fm.width, fm.height, fm.chromaSubsampling]));

    const ov = await PT.renderOverlay({ brand: 'pap', template: 'long', W: 540, H: 675, text: { title: T.title } });
    const om = await sharp(ov).metadata();
    const oa = await sharp(ov).ensureAlpha().raw().toBuffer();
    t('덮개는 투명 PNG 다 (사진 없이)', om.format === 'png' && om.hasAlpha && om.width === 540 && om.height === 675);
    t('덮개의 빈 곳은 검정 60% 다', Math.abs(oa[(600 * 540 + 500) * 4 + 3] - 153) <= 2 && oa[(600 * 540 + 500) * 4] === 0, String(oa[(600 * 540 + 500) * 4 + 3]));
    /* 사진 위에 덮개를 얹은 것 = 통째로 구운 것. 미리보기와 결과물이 같은 코드다. */
    const photo = await sharp({ create: { width: 540, height: 675, channels: 3, background: '#c08040' } }).png().toBuffer();
    const A = await rgb(await sharp(photo).composite([{ input: ov, left: 0, top: 0 }]).png().toBuffer());
    const B = await rgb(await PT.renderPage({ brand: 'pap', template: 'long', raw: photo, logoRaw: null, W: 540, H: 675, text: { title: T.title } }));
    let sum = 0; for (let i = 0; i < A.length; i++) sum += Math.abs(A[i] - B[i]);
    t('사진 + 덮개 = 통째로 구운 그림 (평균 차이 1 미만)', sum / A.length < 1, (sum / A.length).toFixed(3));
    const ob = await PT.renderOverlay({ brand: 'pepperit', template: 'box', W: 540, H: 675, text: { body: T.box }, base: photo });
    const oba = await sharp(ob).ensureAlpha().raw().toBuffer();
    t('유리 상자 덮개: 상자 안은 불투명, 사진 자리는 비어 있다', oba[(550 * 540 + 270) * 4 + 3] === 255 && oba[(200 * 540 + 270) * 4 + 3] === 0);
    const oe = await sharp(await PT.renderOverlay({ brand: 'pepperit', template: 'end', W: 540, H: 720 })).metadata();
    t('마지막 장 덮개는 그림 전체다', oe.width === 540 && oe.height === 720);
  }

  console.log('  · 글자 그림자 — 뜻한 크기로 퍼진다');
  {
    /* 2026-12-09 까지 withShadow 는 한 파이프라인에 resize 를 두 번 썼다. sharp 는 마지막 것만
       남기므로 줄이기가 사라져 흐림이 1/8 만 걸렸다 — 크기 100px 이어야 할 그림자가 12px 였다.
       글자 아래 40px 지점: 고치기 전 0, 고친 뒤 14 안팎(σ 50, 60%). */
    const b = { key: 'b', font: 'paperlogy', text: '가나다라', x: 540, align: 'center', maxW: 900, maxLines: 1, px: 80, lead: 90, trackEm: 0, baseline: 700, color: '#ffffff' };
    const { data } = await sharp(await TL3.textLayerPng({ W, H, blocks: [b], shadow: { opacity: 60, sigma: 50 } })).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const row = (y) => { let s = 0; for (let x = 440; x < 640; x++) s += data[(y * W + x) * 4 + 3]; return s / 200; };
    t('글자 아래 40px 에 그림자가 있다', row(740) > 4, row(740).toFixed(1));
    t('멀어질수록 옅어진다', row(720) > row(740) && row(740) > row(770) && row(900) < 1, [row(720), row(740), row(770), row(900)].map((v) => v.toFixed(1)).join(' > '));
    const ws = TLsrc.slice(TLsrc.indexOf('async function withShadow'));
    t('줄이기와 늘리기가 다른 파이프라인이다', (ws.slice(0, ws.indexOf('const rgba')).match(/await sharp\(/g) || []).length >= 3 && /const down = await sharp\(alpha/.test(ws) && /sharp\(down\.data/.test(ws));
  }

  console.log('  · 굽기 배선');
  {
    const CFGSRC = R('api/admin/studio/config.js'), PP = R('api/admin/studio/page-preview.js');
    t('설정이 브랜드마다 틀 목록을 내려 준다', /pages: listTemplates\(b\.key\)/.test(CFGSRC));
    t('굽기 전에 모든 장의 틀과 경로를 확인한다', RENDER.indexOf('const plan = [];') > 0 && RENDER.indexOf('const plan = [];') < RENDER.indexOf('const out = [];')
      && /code: 'bad_template'/.test(RENDER) && /getTemplate\(opts\.brand, key\)/.test(RENDER));
    t('틀을 안 보내면 표지다 (옛 화면의 요청도 통한다)', /String\(it\.template \|\| 'cover'\)/.test(RENDER));
    t("'사진만'은 제목 레이어를 빼고 굽는다", /if \(pg\.key === 'photo'\) o\.textPng = null;/.test(RENDER));
    t('사진 자리는 장마다 따로 받는다', /adj: clampAdj\(it\.adj, opts\)/.test(RENDER) && /const o = \{ \.\.\.opts, \.\.\.pg\.adj \};/.test(RENDER));
    t('마지막 장은 원본 경로를 요구하지 않는다', /const needsSource = !bare && \(!tpl \|\| tpl\.photo\);/.test(RENDER) && /if \(needsSource && !SAFE_PATH\.test\(srcPath\)\)/.test(RENDER));
    t('영상에는 사진이 있어야 그려지는 틀을 못 쓴다 (사진 없이 그려지는 틀은 얹는다 — [40])', /if \(media === 'video' && tpl && !videoOk\(tpl\)\) \{/.test(RENDER));
    const adj = BL.clampAdj({ imgScale: 99999, offsetX: 'x', offsetY: -99999 }, { imgScale: 100, offsetX: 7, offsetY: 0 });
    t('사진 자리 값은 표지와 같은 범위로 자른다', adj.imgScale === NUM_RANGES.imgScale.max && adj.offsetX === 7 && adj.offsetY === NUM_RANGES.offsetY.min, JSON.stringify(adj));
    t('값을 안 보낸 장은 요청 전체의 값을 쓴다', JSON.stringify(BL.clampAdj(undefined, { imgScale: 120, offsetX: 3, offsetY: -4 })) === '{"imgScale":120,"offsetX":3,"offsetY":-4}');

    t('미리보기는 관리자만', /requireAdmin\(req, res\)/.test(PP) && /if \(!admin\) return;/.test(PP));
    const PPcode = PP.replace(/\/\*[\s\S]*?\*\//g, '');
    t('미리보기는 아무것도 저장하지 않는다', !/supabase|storage|upload\(/i.test(PPcode));
    t('미리보기 사진은 data URL 만, 크기 상한이 있다', /const DATA_URL = \/\^data:image\\\/[^\n]*\$\/;/.test(PP) && /body\.photo\.length <= MAX_PHOTO_CHARS/.test(PP));
    t('미리보기는 바깥 주소를 받아 오지 않는다', !/fetch\(|https?:\/\//.test(PPcode));
    const vj2 = JSON.parse(R('vercel.json'));
    t('미리보기 함수에 폰트 · 그림이 같이 실린다', /api\/_assets/.test(String((vj2.functions['api/admin/studio/page-preview.js'] || {}).includeFiles || '')));
  }

  console.log('  · 굽기를 실제로 돌려 본다 (가짜 저장소)');
  {
    const old = {}, stub = (rel, ex) => {
      const p = require.resolve(path.join(ROOT, rel)); old[p] = require.cache[p];
      require.cache[p] = { id: p, filename: p, loaded: true, exports: ex };
    };
    const photo = await sharp({ create: { width: 1200, height: 1500, channels: 3, background: '#808080' } }).jpeg().toBuffer();
    const ups = [], downs = [];
    stub('api/_lib/supabase.js', { supabaseAdmin: { storage: { from: (bucket) => ({
      download: async (p) => { downs.push(p); return { data: { arrayBuffer: async () => photo.buffer.slice(photo.byteOffset, photo.byteOffset + photo.byteLength) }, error: null }; },
      upload: async (p, buf, o) => { ups.push({ bucket, p, buf, type: o.contentType }); return { error: null }; },
      getPublicUrl: (p) => ({ data: { publicUrl: 'https://x.test/' + p } }),
    }) } } });
    stub('api/_lib/auth.js', { requireAdmin: async () => ({ id: 'a' }) });
    stub('api/_lib/cors.js', { handleCors: () => false });
    const rp = require.resolve(path.join(ROOT, 'api/admin/studio/render.js'));
    const oldRender = require.cache[rp];
    delete require.cache[rp];
    const handler = require(rp);
    const call = async (body) => {
      const res = { code: 0, body: null, status(c) { this.code = c; return this; }, json(o) { this.body = o; return this; } };
      await handler({ method: 'POST', headers: {}, body }, res);
      return res;
    };
    const P1 = 'studio/a/1765000000000_aaaa1111.jpg', P2 = 'studio/a/1765000000001_bbbb2222.jpg';
    const cov = { ko: '첫 장 제목', en: 'Cover line' };
    const base = { brand: 'pap', aspect: '4:5', media: 'image', logoEnabled: false, textEnabled: true, text: cov };
    const quiet = console.error; console.error = () => {};      // 거절 로그가 테스트 출력을 덮지 않게

    let r = await call({ ...base, items: [{ path: P1, template: 'cover' }, { path: P2, template: 'nope' }] });
    t('모르는 틀은 400 — 한 장도 굽기 전에', r.code === 400 && r.body.code === 'bad_template' && r.body.index === 2 && downs.length === 0 && ups.length === 0, JSON.stringify([r.code, r.body, downs.length]));
    r = await call({ ...base, items: [{ path: P1, template: 'box' }] });
    t('다른 브랜드의 틀도 400', r.code === 400 && r.body.code === 'bad_template');
    r = await call({ ...base, items: [{ path: '../secret.jpg', template: 'long' }] });
    t('속지도 우리가 만든 경로만 받는다', r.code === 400 && r.body.code === 'bad_path' && downs.length === 0);
    r = await call({ ...base, items: [{ template: 'end' }] });
    t('PAP 에 마지막 장을 보내면 400', r.code === 400 && r.body.code === 'bad_template');

    r = await call({ ...base, items: [{ path: P1, template: 'cover' }, { path: P2, template: 'photo' }, { path: P2, template: 'long', text: { title: 'Hello', body: '본문' } }, { path: P1, template: 'short', text: { quote: 'Quote' } }] });
    t('표지 · 사진만 · 긴 글 · 짧은 글 네 장이 구워진다', r.code === 200 && r.body.items.length === 4 && ups.length === 4, JSON.stringify([r.code, r.body && r.body.items && r.body.items.length, r.body && r.body.message]));
    if (ups.length === 4) {
      const px = await Promise.all(ups.map((u) => sharp(u.buf).removeAlpha().raw().toBuffer({ resolveWithObject: true })));
      t('네 장 다 같은 크기다 (캐러셀은 판형이 같아야 한다)', px.every((p) => p.info.width === 2160 && p.info.height === 2700));
      /* 표지와 '사진만'의 차이는 제목뿐이다. 제목은 아래쪽 절반에 있다. */
      let diff = 0, top = 0;
      for (let i = 0; i < px[0].data.length; i += 3) { if (Math.abs(px[0].data[i] - px[1].data[i]) > 40) { diff++; if (i < px[0].data.length / 2) top++; } }
      t("'사진만'에는 제목이 없다 (표지와 달라지는 곳이 있고, 전부 아래쪽이다)", diff > 2000 && top === 0, diff + ' / 위쪽 ' + top);
      const mid = (p, x, y) => p.data[(y * p.info.width + x) * 3];
      t('긴 글 장에는 검정 60% 가 덮여 있다', Math.abs(mid(px[2], 2000, 2600) - 128 * 0.4) <= 4 && Math.abs(mid(px[1], 2000, 400) - 128) <= 4, mid(px[2], 2000, 2600) + ' / ' + mid(px[1], 2000, 400));
    }
    ups.length = 0; downs.length = 0;
    r = await call({ brand: 'pepperit', aspect: '3:4', media: 'image', logoEnabled: false, items: [{ path: P1 }, { path: P2, template: 'label', text: { body: '한 줄' } }, { template: 'end' }] });
    t('페퍼릿: 표지 · 작은 글상자 · 마지막 장', r.code === 200 && r.body.items.length === 3 && ups.length === 3, JSON.stringify([r.code, r.body && r.body.message]));
    t('마지막 장은 원본을 내려받지 않는다', downs.length === 2, String(downs.length));
    r = await call({ brand: 'pepperit', aspect: '9:16', media: 'video', logoEnabled: false, items: [{ path: 'studio/a/1765000000002_cccc3333.mp4', template: 'box' }] });
    t('영상에 속지 틀을 보내면 400', r.code === 400 && r.body.code === 'bad_template');

    console.error = quiet;
    if (oldRender) require.cache[rp] = oldRender; else delete require.cache[rp];
    Object.keys(old).forEach((p) => { if (old[p]) require.cache[p] = old[p]; else delete require.cache[p]; });
  }

  console.log('  · 화면');
  {
    t('첫 장은 표지, 나머지는 사진만으로 시작한다', /tpl: i===0 \? 'cover' : 'photo'/.test(UI));
    t('틀 목록은 서버 표에서 온다 (화면에 다시 적지 않는다)', /function pageDefs\(\)\{ return \(CFG && brand\(\)\.pages\) \|\| \[\]; \}/.test(UI) && !/긴 글|글상자|딱지/.test(UI.replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/g, '')));
    t('장마다 틀 · 글 · 사진 자리를 보낸다', /var o = \{ path: p\.path, template: p\.tpl, text: p\.text\[p\.tpl\] \|\| \{\}, style: styOf\(p\), adj: p\.adj \};/.test(UI));
    /* 2026-12-10: 사진 없는 장에 글이 있는 틀(글 카드 · 포스트잇)이 생겨 글도 같이 보낸다. 경로는 여전히 없다. */
    t('마지막 장은 경로 없이 틀(과 글)만 보낸다', /if\(p\.noPhoto\) return \{ template: p\.tpl, text: p\.text\[p\.tpl\] \|\| \{\}, style: styOf\(p\) \};/.test(UI));
    t('마지막 장은 올릴 파일이 없으니 건너뛴다', /if\(!p\.path && p\.file\) todo\.push\(p\)/.test(UI));
    t('제목은 표지에서만 그린다', /if\(textOn && textImg && it\.tpl === 'cover'\) g\.drawImage\(textImg/.test(UI));
    t('제목 칸은 표지를 볼 때만 보인다', /var onCover = media !== 'image' \|\| !cur\(\) \|\| cur\(\)\.tpl === 'cover';/.test(UI));
    t('속지 미리보기는 서버가 그린 덮개를 얹는다', /\/api\/admin\/studio\/page-preview/.test(UI) && /g\.drawImage\(it\.ov, 0, 0, W, H\)/.test(UI));
    t('판형 · 틀이 바뀐 뒤의 옛 덮개는 그리지 않는다', /if\(it\.ov && it\.ovSig === previewSig\(it\)\)/.test(UI));
    t('늦게 온 미리보기가 최신 것을 덮지 않는다', /if\(my !== pageSeq \|\| !r\.ok \|\| !j\.png\) return;/.test(UI));
    t('사진 확대 · 좌우 · 위아래는 보고 있는 장의 값이다', /if\(ADJ_KEYS\[key\]\)\{/.test(UI) && /it\.adj\[key\] = Number\(r\.value\);/.test(UI)
      && /var v = ADJ_KEYS\[t\[2\]\] \? adjOf\(cur\(\)\)\[t\[2\]\] : opts\[t\[2\]\];/.test(UI));
    t('속지를 볼 때는 로고 · 그라디언트 조절을 감춘다', /\$\('coverCtl'\)\.classList\.toggle\('hide', inner\)/.test(UI) && /<div id="coverCtl">/.test(UI));
    /* 2026-12-10: 한 번만은 마지막 장(once)에만 해당한다 — 글만 있는 장은 여러 장 넣는다([28]). */
    t('마지막 장 단추는 그 틀이 있는 브랜드에서만, 한 번만', /if\(media === 'image' && ed && \(!ed\.once \|\| !hasEnd\(\)\) && picked\.length && picked\.length < 10 && !bareMode\(\)\)/.test(UI));
    t('브랜드를 바꾸면 없는 틀을 정리한다', /normalizePages\(\);\s*resetOpts\(\); syncAll\(\);/.test(UI));
    t('틀을 바꾸면 만든 결과물을 버린다', /it\.tpl = k; it\.grp = ''; invalidate\(\); syncPage\(\);/.test(UI));
    /* 자동 게시는 여전히 없다 — 장을 늘렸다고 게시 경로가 생기지 않았다. */
    t('속지 코드가 게시를 부르지 않는다', !/publish|igPublish/.test(PTsrc) && !/publish|igPublish/.test(R('api/admin/studio/page-preview.js')));
  }
}

console.log('\n[23] 손으로 옮기기 — 슬라이더와 같은 값을 손가락으로');
{
  /* 도메니코 2026-12-09: 카드뉴스 앱처럼 손가락으로 사진을 옮기고 키우기(2단계).
     새 값을 만들지 않는다 — 장마다 있는 사진 자리(adj)를 그대로 바꾼다. 서버는 달라진 것이 없다. */
  const hand = UI.slice(UI.indexOf('function canHand()'), UI.indexOf('/* ───────── 로고 ───────── */'));
  t('단추가 있고 처음엔 꺼져 있다', /id="btnHand" aria-pressed="false"/.test(UI) && /var handOn = false/.test(UI));
  /* 늘 켜 두면 폰에서 화면을 내릴 수 없다 — 미리보기가 화면의 절반을 넘는다. */
  t('켰을 때만 미리보기가 손가락을 가져간다', /\.stage\.hand canvas\{touch-action:none/.test(UI) && !/\.stage canvas[^{]*\{[^}]*touch-action/.test(UI)
    && /if\(e\.pointerType !== 'mouse' && !handOn\) return;/.test(hand));
  t('보고 있는 장의 값만 바꾼다', /it\.adj\.offsetX = lim\('rX'/.test(hand) && /it\.adj\.offsetY = lim\('rY'/.test(hand) && /it\.adj\.imgScale = lim\('rScale'/.test(hand)
    && !/opts\.(imgScale|offsetX|offsetY) =/.test(hand));
  t('범위는 슬라이더의 것을 그대로 쓴다', /function lim\(id, v\)\{ var r = \$\(id\); return Math\.max\(Number\(r\.min\), Math\.min\(Number\(r\.max\), v\)\); \}/.test(hand));
  t('손가락 수가 바뀌면 기준을 다시 잡는다 (사진이 튀지 않게)', /if\(Object\.keys\(ptrs\)\.length\) gestStart\(\);/.test(hand));
  t('움직이면 만든 결과물을 버린다', /invalidate\(\); paint\(\);/.test(hand));
  t('사진이 없는 장 · 영상에서는 쓸 수 없다', /function canHand\(\)\{ var it = cur\(\); return !!it && it\.kind === 'image' && !it\.noPhoto && !!it\.img; \}/.test(hand)
    && /if\(!ok\) handOn = false;/.test(hand));
  t('유리 상자는 손을 떼면 다시 그려 받는다', /if\(d && d\.needsPhoto\) schedulePagePreview\(\);/.test(hand));
  t('끊긴 손가락(pointercancel)도 정리한다', /addEventListener\('pointercancel', handUp\)/.test(UI));
}

console.log('\n[24] 제목 줄 수 · 번역 · 영상 묶음 · 순서 · 로고 끄기');
{
  const sharp = require(path.join(ROOT, 'node_modules/sharp'));
  const TL4 = require(path.join(ROOT, 'api/_lib/textLayer.js'));
  const old = {}, stub = (rel, ex) => {
    const p = require.resolve(path.join(ROOT, rel)); if (!(p in old)) old[p] = require.cache[p];
    require.cache[p] = { id: p, filename: p, loaded: true, exports: ex };
  };
  const fresh = (rel) => { const p = require.resolve(path.join(ROOT, rel)); if (!(p in old)) old[p] = require.cache[p]; delete require.cache[p]; return require(p); };
  const mkRes = () => ({ code: 0, body: null, status(c) { this.code = c; return this; }, json(o) { this.body = o; return this; } });

  console.log('  · 제목 뭉치는 아래에 붙는다 — @pap_magazine 실제 표지 33장을 잰 규칙');
  {
    /* 도메니코 2026-12-09: "한글 제목이 한줄일때와 두줄일때에 따라서 영어와의 간격이 달라져야",
       "psd … 그게어렵다면 인스타 들어가서 여러가지 게시물을 보고". PSD 에는 두 줄 · 두 줄 견본뿐이었다.
       실측(1080×1350, 글자 띠 위–아래): 2·2 국문 780–850/866–936 영문 960–990/1010–1040 ·
       2·1 국문 830–898/916–984 영문 1008–1040 · 1·1 국문 916–986 영문 1010–1038 · 2·0 국문 781–848/866–935. */
    const KO2 = '이번 주,\n파리에서 주목해야 할 것들', KO1 = '파리에서 주목할 것들';
    const EN2 = 'Up close it is pixels. A few paces back\nit is a photograph.', EN1 = 'Things to watch in Paris';
    const base = (ko, en) => { const o = BL.resolveStudioOpts({ brand: 'pap', aspect: '4:5', media: 'video', textEnabled: true, text: { ko, en } }); const m = {}; o.text.blocks.forEach((b) => { m[b.key] = b; }); return m; };
    const eq = (a, b) => Math.abs(a - b) < 0.6;
    const b22 = base(KO2, EN2), b21 = base(KO2, EN1), b11 = base(KO1, EN1), b12 = base(KO1, EN2), b20 = base(KO2, ''), b10 = base(KO1, '');
    t('국문 2 · 영문 2 — 템플릿 자리 그대로 (842.7 / 989)', eq(b22.ko.baseline, 842.7) && eq(b22.en.baseline, 989), b22.ko.baseline.toFixed(1) + ' / ' + b22.en.baseline.toFixed(1));
    t('국문 2 · 영문 1 — 둘 다 영문 한 줄(50)만큼 내려온다', eq(b21.ko.baseline, 892.7) && eq(b21.en.baseline, 1039), b21.ko.baseline.toFixed(1) + ' / ' + b21.en.baseline.toFixed(1));
    t('국문 1 · 영문 1 — 국문은 거기서 한 줄(86) 더', eq(b11.ko.baseline, 978.7) && eq(b11.en.baseline, 1039), b11.ko.baseline.toFixed(1) + ' / ' + b11.en.baseline.toFixed(1));
    t('국문 1 · 영문 2 — 국문만 한 줄 내려온다', eq(b12.ko.baseline, 928.7) && eq(b12.en.baseline, 989), b12.ko.baseline.toFixed(1));
    t('국문 2 · 영문 없음 — 템플릿 자리 그대로', eq(b20.ko.baseline, 842.7), b20.ko.baseline.toFixed(1));
    t('국문 1 · 영문 없음 — 둘째 줄 자리', eq(b10.ko.baseline, 928.7), b10.ko.baseline.toFixed(1));
    const gap = (m, n) => m.en.baseline - (m.ko.baseline + (n - 1) * m.ko.lead);
    t('국문 마지막 줄과 영문 첫 줄 사이가 늘 같다', [gap(b22, 2), gap(b21, 2), gap(b11, 1), gap(b12, 1)].every((g) => Math.abs(g - gap(b22, 2)) < 0.01), [gap(b22, 2), gap(b21, 2), gap(b11, 1), gap(b12, 1)].map((g) => g.toFixed(1)).join(','));
    const auto = base('이번 주 파리에서 주목해야 할 것들을 모두 모았습니다', EN2);
    t('자동 줄바꿈으로 두 줄이 된 제목은 두 줄로 센다', eq(auto.ko.baseline, 842.7), auto.ko.baseline.toFixed(1));
    /* 실제로 그려, 잰 표지의 띠와 대조한다(±5px — 사람이 손으로 앉힌 표지라 장마다 몇 px 다르다). */
    const bands = async (blk) => {
      const { data, info } = await sharp(await TL4.textLayerPng({ W: 1080, H: 1350, blocks: [blk] })).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      let y0 = -1, y1 = -1; for (let y = 0; y < info.height; y++) { let n = 0; for (let x = 0; x < info.width; x++) if (data[(y * info.width + x) * 4 + 3] > 120) n++; if (n >= 4) { if (y0 < 0) y0 = y; y1 = y + 1; } }
      return [y0, y1];
    };
    /* 영문 띠는 아래로 내려오는 글자(g·p·y)가 없는 줄로 잰다 — 잰 표지의 줄이 그랬다. */
    const k11 = await bands(b11.ko), e11 = await bands(base(KO1, 'New line in Seoul').en), k21 = await bands(b21.ko);
    t('1 · 1 을 그리면 국문 916–986 · 영문 1010–1038 자리다 (±5)', Math.abs(k11[0] - 916) <= 5 && Math.abs(k11[1] - 986) <= 5 && Math.abs(e11[0] - 1010) <= 5 && Math.abs(e11[1] - 1038) <= 5, JSON.stringify([k11, e11]));
    t('2 · 1 을 그리면 국문 830–984 자리다 (±5)', Math.abs(k21[0] - 830) <= 5 && Math.abs(k21[1] - 984) <= 5, JSON.stringify(k21));
    const pep = BL.resolveStudioOpts({ brand: 'pepperit', textEnabled: true, text: { ko: '한 줄' } });
    /* 2026-12-22 — 페퍼릿도 한 줄이면 아랫줄에 쓴다(도메니코: "한줄로 썼을 경우에는 두줄중 위가 아닌 아래에"). 종전에는 윗줄 그대로였다. */
    t('페퍼릿도 한 줄이면 한 줄(행간)만큼 내려 아랫줄에 쓴다', eq(pep.text.blocks[0].baseline, pep.H - pep.W * 27.817 / 100 + pep.W * 9.045 / 100)
      && eq(BL.resolveStudioOpts({ brand: 'pepperit', textEnabled: true, text: { ko: '첫 줄\n둘째 줄' } }).text.blocks[0].baseline, pep.H - pep.W * 27.817 / 100));
    t('글자를 껐을 때는 줄을 세지 않는다 (글꼴을 읽지 않는다)', BL.resolveStudioOpts({ brand: 'pap' }).text.blocks.every((b) => b.text === ''));
  }

  console.log('  · 국문 제목 → 영문 번역');
  {
    const TR = R('api/admin/studio/translate.js');
    t('관리자만', /requireAdmin\(req, res\)/.test(TR) && /if \(!admin\) return;/.test(TR));
    t('PAP 문체 번역기(studioTranslate)에 맡긴다', /translateStudio\(text, \{ multiline: multi \}\)/.test(TR) && !/translateInline/.test(TR.replace(/\/\*[\s\S]*?\*\//g, '')));
    t('아무것도 저장하지 않는다', !/supabase|storage|insert\(|update\(/i.test(TR.replace(/\/\*[\s\S]*?\*\//g, '')));
    let reply = 'What to Watch in Paris This Week', got = '';
    /* 키를 비워 둔다 — 하네스는 진짜 번역 API 를 부르지 않는다(배포 빌드에는 키가 있을 수 있다). 그러면 예전 번역기 길로 간다. */
    const keepKey24 = process.env.ANTHROPIC_API_KEY; delete process.env.ANTHROPIC_API_KEY;
    stub('api/_lib/translate.js', { translateInline: async (s) => { got = s; return reply; } });
    stub('api/_lib/auth.js', { requireAdmin: async () => ({ id: 'a' }) });
    stub('api/_lib/cors.js', { handleCors: () => false });
    const h = fresh('api/admin/studio/translate.js');
    const call = async (body) => { const res = mkRes(); await h({ method: 'POST', headers: {}, body }, res); return res; };
    let r = await call({ text: '이번 주,\n파리에서 주목해야 할 것들' });
    t('번역을 돌려준다', r.code === 200 && r.body.en === reply, JSON.stringify(r.body));
    t('줄바꿈은 풀어서 보낸다 (영문은 제 폭에 맞춰 다시 나눈다)', got === '이번 주, 파리에서 주목해야 할 것들', got);
    reply = '"Paris, This Week"'; r = await call({ text: '파리' });
    t('따옴표로 싸서 돌아오면 벗긴다', r.body.en === 'Paris, This Week', r.body.en);
    /* 번역기는 실패하면 원문을 돌려준다. 그걸 영문 칸에 넣으면 영문 자리에 한글이 찍힌다. */
    reply = '이번 주 파리'; r = await call({ text: '이번 주 파리' });
    t('한글이 남아 있으면 실패로 본다 (영문 칸에 한글을 넣지 않는다)', r.code === 200 && r.body.en === '' && r.body.failed === true, JSON.stringify(r.body));
    got = ''; r = await call({ text: 'Already English' });
    t('이미 영문이면 번역기를 부르지 않는다', r.body.en === 'Already English' && got === '');
    r = await call({ text: '   ' });
    t('빈 글은 빈 값', r.code === 200 && r.body.en === '');
    if (keepKey24 !== undefined) process.env.ANTHROPIC_API_KEY = keepKey24;
    t('화면: 국문을 적으면 번역을 청한다', /if\(b\.key === 'ko'\) scheduleTranslate\(\);/.test(UI) && /\/api\/admin\/studio\/translate/.test(UI));
    t('화면: 영문 칸을 사람이 고치면 덮어쓰지 않는다', /if\(b\.key === 'en'\) enAuto = !ta\.value\.trim\(\);/.test(UI) && /if\(my !== trSeq \|\| !enAuto \|\| !r\.ok \|\| !j\.en\) return;/.test(UI));
    t('화면: 국문 · 영문 칸이 둘 다 있는 브랜드에서만', /return ko && en;/.test(UI) && /if\(!canTranslate\(\) \|\| !enAuto\) return;/.test(UI));
  }

  console.log('  · 영상 여러 편 — 한 게시물로 묶는다');
  {
    /* 도메니코 2026-12-09: "영상도 여러편 고를수있게 해줘" → 한 게시물로 묶기(사진과 섞을 수 있다). */
    t('화면: 사진과 영상을 섞어 10개까지', /var list = files\.filter\(function\(f\)\{ return \/\^\(image\|video\)\\\/\/\.test\(f\.type\); \}\);/.test(UI) && /if\(list\.length > 10\)/.test(UI)
      && !/섞을 수 없어요|한 번에 한 편만 올립니다\./.test(UI));
    /* 2026-12-10: 릴스에는 썸네일 장이 딸린다 — 셀 때는 그 장을 뺀다([29]). */
    t('화면: 영상 한 편만이면 릴스, 그 밖은 묶음', /function isReel\(\)\{ var m = mainPages\(\); return m\.length === 1 && m\[0\]\.kind === 'video'; \}/.test(UI));
    t('화면: 영상은 한 편씩 따로 굽는다 (함수 시간)', /var rv = await renderReq\('video', \[vid\[k\]\]\);/.test(UI) && /out\[vid\[k\]\] = rv\.j\.items\[0\];/.test(UI));
    t('화면: 결과물을 장 순서대로 다시 맞춘다', /img\.forEach\(function\(i, k\)\{ out\[i\] = ri\.j\.items\[k\]; \}\);/.test(UI));
    t('화면: 묶음 안의 영상은 사진 장과 같은 자리를 쓴다', /return \(it && it\.kind === 'video' && isReel\(\)\) \? 'video' : 'image';/.test(UI) && /media: kind, layoutMedia: lay,/.test(UI));
    t('화면: 영상 장의 틀은 표지 · 영상만 (+ 영상에도 얹는 틀)', /\[BASE_KINDS\[0\], \{ key:'photo', label:'영상만', short:'영상' \}\]\)\.concat\(vt\);/.test(UI));
    t('화면: 미리보기는 장의 종류를 본다', /if\(it\.kind === 'video'\)\{\s*\$\('cv'\)\.classList\.add\('hide'\)/.test(UI));
    t('서버: 한 요청에 영상은 여전히 한 편', /code: 'video_single_only'/.test(RENDER));
    const a = BL.resolveStudioOpts({ brand: 'pap', aspect: '9:16', media: 'video', layoutMedia: 'image' });
    const i = BL.resolveStudioOpts({ brand: 'pap', aspect: '9:16', media: 'image' }), v = BL.resolveStudioOpts({ brand: 'pap', aspect: '9:16', media: 'video' });
    t('layoutMedia: 영상 크기(1080)로 굽되 자리는 사진 장의 것', a.W === 1080 && a.media === 'video' && a.logoPct === i.logoPct && a.padPct === i.padPct && a.logoPct !== v.logoPct, JSON.stringify([a.W, a.logoPct, i.logoPct, v.logoPct]));
    t('layoutMedia 를 안 보내면 종전과 같다', JSON.stringify(BL.resolveStudioOpts({ brand: 'pap', aspect: '9:16', media: 'video', layoutMedia: 'nope' })) === JSON.stringify(v));

    /* 게시 — 가짜 Graph 로 호출 순서를 본다. 실제 게시는 사람이 누른다. */
    const PUB = R('api/admin/studio/publish.js');
    t('게시: 무엇이 영상인지는 주소의 확장자로 본다', /const kinds = urls\.map\(\(u\) => \(\/\\\.mp4\$\/i\.test\(u\) \? 'video' : 'image'\)\);/.test(PUB) && /igPublish\.publishCarousel\(/.test(PUB));
    const IG = fresh('api/_lib/igPublish.js');
    const keep = { f: global.fetch, u: process.env.IG_USER_ID, k: process.env.IG_ACCESS_TOKEN };
    process.env.IG_USER_ID = '111'; process.env.IG_ACCESS_TOKEN = 'tok';
    const calls = []; let seq = 0;
    global.fetch = async (url, init) => {
      const u = String(url);
      if (init && init.method === 'POST') { const p = Object.fromEntries(new URLSearchParams(String(init.body))); delete p.access_token; calls.push(['POST', u.replace(/^.*v[\d.]+\//, ''), p]); return { ok: true, status: 200, json: async () => ({ id: 'c' + (++seq) }) }; }
      calls.push(['GET', u.replace(/^.*v[\d.]+\//, '').split('?')[0]]); return { ok: true, status: 200, json: async () => ({ status_code: 'FINISHED' }) };
    };
    let id = '', err = '';
    try { id = await IG.publishCarousel([{ type: 'image', url: 'https://x/1.jpg' }, { type: 'video', url: 'https://x/2.mp4' }, { type: 'image', url: 'https://x/3.jpg' }], '캡션'); } catch (e) { err = e.message; }
    const posts = calls.filter((c) => c[0] === 'POST');
    t('묶음: 칸 셋 → 묶음 → 게시 순서로 부른다', !err && posts.length === 5 && posts[4][1] === '111/media_publish' && posts[4][2].creation_id === 'c4' && id === 'c5', err || JSON.stringify(posts.map((p) => p[1])));
    t('묶음: 영상 칸은 VIDEO 로, 묶음의 한 칸으로 만든다', posts[1] && posts[1][2].media_type === 'VIDEO' && posts[1][2].video_url === 'https://x/2.mp4' && posts[1][2].is_carousel_item === 'true' && posts[0][2].image_url === 'https://x/1.jpg');
    t('묶음: 고른 순서대로 묶는다', posts[3] && posts[3][2].media_type === 'CAROUSEL' && posts[3][2].children === 'c1,c2,c3' && posts[3][2].caption === '캡션');
    const firstGet = calls.findIndex((c) => c[0] === 'GET'), carIdx = calls.findIndex((c) => c[0] === 'POST' && c[2].media_type === 'CAROUSEL');
    t('묶음: 영상 칸의 처리가 끝난 뒤에 묶는다', firstGet > 0 && calls[firstGet][1] === 'c2' && firstGet < carIdx, JSON.stringify(calls.map((c) => c[0] + ' ' + c[1])));
    let one = ''; try { await IG.publishCarousel([{ type: 'video', url: 'https://x/2.mp4' }], ''); } catch (e) { one = e.message; }
    t('묶음: 한 개로는 묶지 않는다', /두 장 이상/.test(one), one);
    global.fetch = keep.f;
    if (keep.u === undefined) delete process.env.IG_USER_ID; else process.env.IG_USER_ID = keep.u;
    if (keep.k === undefined) delete process.env.IG_ACCESS_TOKEN; else process.env.IG_ACCESS_TOKEN = keep.k;
  }

  console.log('  · 순서 바꾸기 · 빼기');
  {
    /* 도메니코 2026-12-09: "사진이나 영상의 순서도 앱상에서 바꿀수있게해줘". */
    const mv = UI.slice(UI.indexOf('function canMove(d)'), UI.indexOf('function syncPage()'));
    t('앞으로 · 뒤로 단추가 있다', /id="btnMoveL"/.test(UI) && /id="btnMoveR"/.test(UI) && /movePage\(-1\)/.test(UI) && /movePage\(1\)/.test(UI));
    t('마지막 장은 옮기지 못하고, 그 뒤로도 못 간다', /return !!it && !fixedPage\(it\) && j >= 0 && j < picked\.length && !fixedPage\(picked\[j\]\);/.test(mv));
    t('표지는 자리의 것이다 — 표지와 사진만이 자리를 바꾸면 틀은 제자리', /if\(\(a\.tpl === 'cover' && b\.tpl === 'photo'\) \|\| \(a\.tpl === 'photo' && b\.tpl === 'cover'\)\)\{ var t = a\.tpl; a\.tpl = b\.tpl; b\.tpl = t; \}/.test(mv));
    t('옮기면 만든 결과물을 버린다', /picked\[active\] = b; picked\[j\] = a; active = j;\s*invalidate\(\); syncPage\(\);/.test(mv));
    t('어느 장이든 뺄 수 있다 (한 장만 남으면 못 뺀다 · 릴스 썸네일 장은 못 뺀다)', /if\(!it \|\| picked\.length < 2 \|\| it\.reelCover\) return;/.test(UI));
    t('표지를 빼면 맨 앞 장이 표지를 물려받는다', /picked\[0\]\.tpl === 'photo'\) picked\[0\]\.tpl = 'cover';/.test(UI));
    t('빼고 나서 영상 한 편만 남으면 릴스로 돌아간다', /syncMedia\(\); invalidate\(\); syncPage\(\); updateBar\(\);\s*\}\);/.test(UI));
  }

  console.log('  · 로고를 끄면 그라디언트도 꺼진다');
  {
    /* 도메니코 2026-12-09: "로고꺼짐을 누를경우 로고그림자도 같이 꺼져서 로고가 전혀 보이지 않아야해". */
    const photo = await sharp({ create: { width: 1200, height: 1500, channels: 3, background: '#808080' } }).jpeg().toBuffer();
    const ups = [];
    stub('api/_lib/supabase.js', { supabaseAdmin: { storage: { from: () => ({
      download: async () => ({ data: { arrayBuffer: async () => photo.buffer.slice(photo.byteOffset, photo.byteOffset + photo.byteLength) }, error: null }),
      upload: async (p, buf) => { ups.push(buf); return { error: null }; },
      getPublicUrl: (p) => ({ data: { publicUrl: 'https://x.test/' + p } }),
    }) } } });
    stub('api/_lib/auth.js', { requireAdmin: async () => ({ id: 'a' }) });
    stub('api/_lib/cors.js', { handleCors: () => false });
    /* 로고를 켠 경우도 재려면 로고 파일이 있어야 한다 — 저장소의 파일을 그대로 준다. */
    const IC = require(path.join(ROOT, 'api/_lib/instaComposite.js'));
    const realLogo = IC.getRawLogo; IC.getRawLogo = async () => fs.readFileSync(path.join(ROOT, 'frontend/pap-logo-white.png'));
    const h = fresh('api/admin/studio/render.js');
    const P1 = 'studio/a/1765000000000_aaaa1111.jpg';
    const bottom = async (body) => {
      ups.length = 0; const res = mkRes(); await h({ method: 'POST', headers: {}, body: { brand: 'pap', aspect: '4:5', media: 'image', ...body } }, res);
      if (res.code !== 200) return ['err ' + res.code];
      return Promise.all(ups.map(async (buf) => { const { data, info } = await sharp(buf).removeAlpha().raw().toBuffer({ resolveWithObject: true }); return data[((info.height - 20) * info.width + 40) * 3]; }));
    };
    /* 회색(128) 사진의 왼쪽 아래 구석: 그라디언트가 있으면 64 쯤, 없으면 128. */
    const on = await bottom({ logoEnabled: true, items: [{ path: P1, template: 'photo' }] });
    const off = await bottom({ logoEnabled: false, items: [{ path: P1, template: 'photo' }, { path: P1, template: 'cover' }] });
    const offTitle = await bottom({ logoEnabled: false, textEnabled: true, text: { ko: '제목' }, items: [{ path: P1, template: 'cover' }, { path: P1, template: 'photo' }] });
    t('로고가 켜져 있으면 그라디언트가 있다', on[0] < 90, String(on));
    t('로고를 끄면 사진 그대로다 (사진만 · 제목 없는 표지)', off.length === 2 && off.every((v) => Math.abs(v - 128) <= 3), String(off));
    t('제목이 그려지는 장만 그라디언트를 남긴다 (흰 제목을 받친다)', offTitle.length === 2 && offTitle[0] < 90 && Math.abs(offTitle[1] - 128) <= 3, String(offTitle));
    IC.getRawLogo = realLogo;
    t('영상에도 같은 규칙', /logoOverlayPng\(logoRaw, scrimFor\(ov, !!ov\.textPng\)\)/.test(RENDER));
    t("영상도 '영상만'(제목 없음)으로 구울 수 있다", /if \(media === 'video' && tpl && !videoOk\(tpl\)\) \{/.test(RENDER) && /const ov = pg\.key === 'photo' \? \{ \.\.\.opts, textPng: null \} : opts;/.test(RENDER));
    t('화면도 같은 규칙으로 그린다', /function scrimOn\(it\)\{ return !!opts\.logoEnabled \|\| titleOn\(it\); \}/.test(UI) && /if\(scrimOn\(it\)\) drawScrim\(g, W, H, opts\);/.test(UI) && /opts\.scrimAlpha > 0 && scrimOn\(it\)/.test(UI));
  }
  Object.keys(old).forEach((p) => { if (old[p]) require.cache[p] = old[p]; else delete require.cache[p]; });
}

console.log('\n[25] PAP 아카이브 — 고른 말 뒤에 빨간 상자');
{
  /* 도메니코 2026-12-09: "빨간색 배경이 깔리는 효과는 구현이 안되나요?"
     @pap_magazine 의 게시물에서 그 효과를 확인하고(가운데 정렬 제목, 낱말 뒤 짙은 빨강 상자),
     레이아웃 폴더에서 원본을 찾았다 — (아카이브) 썸네일.psd. 아래 숫자는 그 PSD 의 '국문 Center' 폴더다. */
  const sharp = require(path.join(ROOT, 'node_modules/sharp'));
  const PT = require(path.join(ROOT, 'api/_lib/pageTemplates.js'));
  const TL5 = require(path.join(ROOT, 'api/_lib/textLayer.js'));
  const W = 1080, H = 1350;
  const gray = (h) => sharp({ create: { width: W, height: h || H, channels: 3, background: '#808080' } }).png().toBuffer();
  const RA = async (text, h, logoRaw) => sharp(await PT.renderPage({ brand: 'pap', template: 'archive', raw: await gray(h), logoRaw: logoRaw || null, W, H: h || H, text })).removeAlpha().raw().toBuffer();
  const white = (r, g, b) => r > 215 && g > 215 && b > 215, red = (r, g, b) => r > 120 && r < 185 && g < 65 && b < 65;
  /* 조건에 맞는 픽셀이 있는 가로줄을 띠로 묶어 [x0,y0,x1,y1] 로 */
  const bands = (px, test, h) => {
    const out = []; let cur = null, last = -9;
    for (let y = 0; y < (h || H); y++) {
      let n = 0, a = 1e9, b = -1;
      for (let x = 0; x < W; x++) { const i = (y * W + x) * 3; if (test(px[i], px[i + 1], px[i + 2])) { n++; if (x < a) a = x; if (x > b) b = x; } }
      if (n >= 3) { if (!cur || y - last > 1) { cur = [a, y, b + 1, y + 1]; out.push(cur); } cur[0] = Math.min(cur[0], a); cur[2] = Math.max(cur[2], b + 1); cur[3] = y + 1; last = y; }
    }
    return out.filter((r) => r[3] - r[1] >= 8);
  };
  const near = (g, w, tol) => !!g && g.every((v, i) => Math.abs(v - w[i]) <= (Array.isArray(tol) ? tol[i] : tol));
  const KO = '눌러 담은\n사랑의 기록', EN = 'Love, Pressed and Kept';

  t('PAP 틀에 아카이브가 있다', PT.getTemplate('pap', 'archive') !== null && PT.getTemplate('pepperit', 'archive') === null);
  t('영문 글꼴 파일이 있고 시험판이 아니다', fs.existsSync(path.join(ROOT, 'api/_assets', TL5.FONT_FILES.interRegular)) && !/trial|testing/i.test(TL5.FONT_FILES.interRegular));
  const plain = bands(await RA({ ko: KO, en: EN }), white);
  t('국문 첫 줄 ink = PSD [400,577,692,649] ±4', near(plain[0], [400, 577, 692, 649], 4), JSON.stringify(plain[0]));
  t('국문 둘째 줄 ink = PSD [365,662,726,734] ±4', near(plain[1], [365, 662, 726, 734], 4), JSON.stringify(plain[1]));
  /* 영문은 가로로 눌린 글자다(가로 82.6% · 세로 105.9%). 아래 변은 쉼표 꼬리라 넉넉히 본다. */
  t('영문 줄 ink = PSD [301,745,781,792] (좌우 ±6 · 위 ±4)', plain[2] && Math.abs(plain[2][0] - 301) <= 6 && Math.abs(plain[2][2] - 781) <= 6 && Math.abs(plain[2][1] - 745) <= 4 && plain[2][3] >= 780 && plain[2][3] <= 796, JSON.stringify(plain[2]));
  t('영문은 대문자로 나간다', JSON.stringify(TL5.layoutBlock({ font: 'interRegular', text: 'Kept', caps: true, x: 0, maxW: 900, maxLines: 1, px: 39, lead: 50, baseline: 0 }).lines) === '["KEPT"]');
  let reds = 0; { const p = await RA({ ko: KO, en: EN }); for (let i = 0; i < p.length; i += 3) if (red(p[i], p[i + 1], p[i + 2])) reds++; }
  t('고른 말이 없으면 상자도 없다', reds === 0, String(reds));

  const boxed = await RA({ ko: KO, en: EN, hi: '눌러 담은, 사랑의, love, pressed and kept' });
  const rb = bands(boxed, red);
  t('상자 1 (첫 줄 전체) = PSD [398,574,696,651] ±4', near(rb[0], [398, 574, 696, 651], 4), JSON.stringify(rb[0]));
  t('상자 2 (둘째 줄의 한 낱말) = PSD [360,660,568,735] (오른쪽만 ±8)', near(rb[1], [360, 660, 568, 735], [4, 4, 8, 4]), JSON.stringify(rb[1]));
  t('상자 3 (영문 줄) = PSD [294,745,787,785] ±4 — 소문자로 적어도 찾는다', near(rb[2], [294, 745, 787, 785], 4), JSON.stringify(rb[2]));
  t('상자를 깔아도 글자는 흰색 그대로다', (() => { const w = bands(boxed, white); return w.length >= 3 && Math.abs(w[0][1] - 577) <= 4 && Math.abs(w[1][3] - 734) <= 4; })());
  { const i = (612 * W + 546) * 3; const c = [boxed[i], boxed[i + 1], boxed[i + 2]]; const j = (640 * W + 399) * 3;
    t('상자 색은 템플릿의 짙은 빨강 (151,22,22)', Math.abs(boxed[j] - 151) <= 6 && boxed[j + 1] <= 40 && boxed[j + 2] <= 40, [boxed[j], boxed[j + 1], boxed[j + 2]].join(',')); }
  const part = bands(await RA({ ko: KO, en: EN, hi: '사랑의' }), red);
  t('한 낱말만 고르면 그 낱말에만 깔린다', part.length === 1 && Math.abs(part[0][1] - 660) <= 4 && part[0][2] < 600, JSON.stringify(part));

  const top = bands(await RA({ ko: KO, en: EN, pos: 'top' }), white), bot = bands(await RA({ ko: KO, en: EN, pos: 'bottom' }), white);
  t('자리 위 · 아래: 같은 뭉치가 -269 · +259 옮겨 간다 (PSD 의 Top · Bottom 폴더)', Math.abs(top[0][1] - 308) <= 4 && Math.abs(bot[0][1] - 836) <= 4, top[0][1] + ' / ' + bot[0][1]);
  const tallC = bands(await RA({ ko: KO, en: EN }, 1920), white, 1920), tallB = bands(await RA({ ko: KO, en: EN, pos: 'bottom' }, 1920), white, 1920), tallT = bands(await RA({ ko: KO, en: EN, pos: 'top' }, 1920), white, 1920);
  t('판형이 길어지면: 위는 위에서, 가운데는 가운데에서, 아래는 아래에서', Math.abs(tallT[0][1] - 308) <= 4 && Math.abs(tallC[0][1] - (577 + 285)) <= 4 && Math.abs(tallB[0][1] - (836 + 570)) <= 4, [tallT[0][1], tallC[0][1], tallB[0][1]].join(','));
  const one = bands(await RA({ ko: '한 줄 제목', en: EN }), white);
  /* 2026-12-22 — 한 줄 제목은 두 줄 자리의 아랫줄(662~)에 쓰고 영문은 제자리(745~)에 둔다. 종전에는 국문이 윗줄에 남고 영문이 올라왔다. */
  t('국문이 한 줄이면 아랫줄에 쓴다 — 영문은 제자리 (뭉치가 벌어지지 않는다)', one.length >= 2 && Math.abs(one[0][1] - 662) <= 4 && Math.abs(one[1][1] - 745) <= 4, JSON.stringify(one.map((r) => r[1])));

  const blank = await RA({});
  const a = (y) => 1 - blank[(y * W + 100) * 3] / 128;
  t('글 뒤 띠: 검정 20% · 가운데는 평평하고 위아래로 풀린다', Math.abs(a(600) - 0.2) <= 0.02 && Math.abs(a(880) - 0.2) <= 0.02 && a(300) > 0.03 && a(300) < 0.10 && a(1120) < 0.05 && a(150) < 0.01, [150, 300, 600, 880, 1120].map((y) => a(y).toFixed(3)).join(' '));
  const logoRaw = fs.readFileSync(path.join(ROOT, 'frontend/pap-logo-white.png'));
  const withLogo = await RA({}, H, logoRaw);
  let lb = [1e9, 1e9, -1, -1];
  for (let y = 1100; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 3; if (Math.abs(withLogo[i] - blank[i]) > 40) lb = [Math.min(lb[0], x), Math.min(lb[1], y), Math.max(lb[2], x + 1), Math.max(lb[3], y + 1)]; }
  /* PSD '로고 레이어 최상단 유지' = (469,1213,609,1299) — 표지와 같은 자리다. */
  t('로고는 표지와 같은 자리다 — PSD [469,1213,609,1299] ±4', near(lb, [469, 1213, 609, 1299], 4), JSON.stringify(lb));
  const spec = PT.listTemplates('pap').filter((x) => x.key === 'archive')[0];
  t('화면에 로고 자리 · 칸 종류를 내려 준다', spec.logo && spec.logo.bottomCenter === true && spec.logo.widthPct === 15 && spec.fields.filter((f) => f.type === 'choice')[0].options.map((o) => o.key).join(',') === 'top,center,bottom' && spec.fields.filter((f) => f.type === 'line').length === 1);

  /* 상자 방식은 따로 켠 블록에서만 — 페퍼릿의 분홍 강조(글자 색 바꾸기)는 그대로다. */
  const pepB = BL.resolveStudioOpts({ brand: 'pepperit', textEnabled: true, text: { ko: '제니가 수키면' }, textHighlight: '제니' }).text.blocks[0];
  const lay = TL5.layoutBlock(pepB);
  t('분홍 강조는 종전대로 글자 색을 바꾼다 (네모를 깔지 않는다)', lay.dHi.length > 0 && lay.rects.length === 0);
  t('화면: 고르는 칸 · 한 줄 칸을 그린다', /if\(f\.type === 'choice'\)\{/.test(UI) && /document\.createElement\(f\.type === 'line' \? 'input' : 'textarea'\)/.test(UI));
  t('화면: 아래 가운데 로고를 서버와 같은 식으로 그린다', /if\(def\.logo\.bottomCenter\)\{/.test(UI) && /Math\.round\(H - plh - H \* def\.logo\.padPct \/ 100\)/.test(UI)
    && /top: Math\.round\(H - lh - H \* ARCHIVE\.logoPad \/ 100\)/.test(R('api/_lib/pageTemplates.js')));
}

console.log('\n[26] 속지에서도 국문을 적으면 영문을 번역해 넣는다');
{
  /* 도메니코 2026-12-09: "한글로 쓰면 전부 자동으로 영어로 번역해줘". 표지 제목([24])에 이어 속지의
     국문·영문 짝 칸 전부에. 짝은 틀의 칸 표에 from 으로 적는다 — 화면에 다시 적지 않는다. */
  const PT = require(path.join(ROOT, 'api/_lib/pageTemplates.js'));
  const pairs = PT.listTemplates('pap').filter((x) => !PT.getTemplate('pap', x.key).sheet).map((x) => x.fields.filter((f) => f.from).map((f) => x.key + '.' + f.key + '<' + f.from).join(',')).filter(Boolean).join(' ');
  t('짝: 긴 글 본문→영문 본문 · 아카이브 큰 제목→영문 한 줄 · 카드 제목→영문 부제', pairs === 'long.sub<body archive.en<ko card.en<ko', pairs);
  t('짝의 국문 칸이 실제로 있다', PT.listTemplates('pap').every((x) => x.fields.filter((f) => f.from).every((f) => x.fields.some((g) => g.key === f.from))));
  t('본문은 여러 줄로 번역한다', PT.listTemplates('pap').filter((x) => x.key === 'long')[0].fields.filter((f) => f.key === 'sub')[0].multiline === true);

  const old = {}, stub = (rel, ex) => { const p = require.resolve(path.join(ROOT, rel)); if (!(p in old)) old[p] = require.cache[p]; require.cache[p] = { id: p, filename: p, loaded: true, exports: ex }; };
  let got = '', reply = '';
  const keepKey26 = process.env.ANTHROPIC_API_KEY; delete process.env.ANTHROPIC_API_KEY;      // 하네스는 진짜 번역 API 를 부르지 않는다
  stub('api/_lib/translate.js', { translateInline: async (s) => { got = s; return reply; } });
  stub('api/_lib/auth.js', { requireAdmin: async () => ({ id: 'a' }) });
  stub('api/_lib/cors.js', { handleCors: () => false });
  const hp = require.resolve(path.join(ROOT, 'api/admin/studio/translate.js')); old[hp] = require.cache[hp]; delete require.cache[hp];
  const h = require(hp);
  const call = async (body) => { const res = { code: 0, body: null, status(c) { this.code = c; return this; }, json(o) { this.body = o; return this; } }; await h({ method: 'POST', headers: {}, body }, res); return res; };
  reply = 'First paragraph.\n\n"Quoted" second.';
  let r = await call({ text: '첫 문단입니다.  \r\n\r\n\r\n\r\n둘째   문단입니다.', multiline: true });
  t('본문: 문단 나눔을 지켜 보낸다 (공백만 정리)', got === '첫 문단입니다.\n\n둘째 문단입니다.', JSON.stringify(got));
  t('본문: 돌아온 문단 나눔과 따옴표를 그대로 둔다', r.body.en === reply, JSON.stringify(r.body));
  reply = 'x'.repeat(2000); r = await call({ text: '가'.repeat(2000), multiline: true });
  t('본문 상한은 속지 본문과 같다 (1200자)', got.length === 1200 && r.body.en.length === 1200, got.length + ' / ' + r.body.en.length);
  r = await call({ text: '가'.repeat(2000) });
  t('제목 상한은 그대로다 (300자)', got.length === 300);
  if (keepKey26 !== undefined) process.env.ANTHROPIC_API_KEY = keepKey26;
  delete require.cache[hp];
  Object.keys(old).forEach((p) => { if (old[p]) require.cache[p] = old[p]; else delete require.cache[p]; });

  t('화면: 국문 칸을 적으면 짝 칸의 번역을 청한다', /def\.fields\.forEach\(function\(g\)\{ if\(g\.from === f\.key\) schedulePageTranslate\(it, g\); \}\);/.test(UI));
  t('화면: 사람이 고친 칸은 덮어쓰지 않고, 비우면 다시 채운다', /if\(f\.from\) it\.auto\[it\.tpl \+ ':' \+ f\.key\] = !ta\.value\.trim\(\);/.test(UI)
    && /if\(my !== it\.trSeq\[k\] \|\| it\.tpl !== tpl \|\| !pageAuto\(it, f\) \|\| !r\.ok \|\| !j\.en\) return;/.test(UI));
  t('화면: 이미 적혀 있는 영문은 처음부터 건드리지 않는다', /return v === undefined \? !String\(\(it\.text\[it\.tpl\] \|\| \{\}\)\[f\.key\] \|\| ''\)\.trim\(\) : v;/.test(UI));
  t('화면: 번역 상태는 장마다 따로 든다', /auto:\{\}, trT:\{\}, trLast:\{\}, trSeq:\{\}/.test(UI));
  t('화면: 본문은 여러 줄로 청한다', /body: JSON\.stringify\(\{ text: src, multiline: !!f\.multiline \}\)/.test(UI));
}

console.log('\n[27] PAP 카드 — 테두리 상자 썸네일');
{
  /* 도메니코 2026-12-10: (인스타 게시물 화면을 보내며) "카드뉴스 섬네일도 구현 가능해?"
     원본은 (카드) 썸네일.psb. 아래 숫자는 그 PSB 의 레이어 bbox 다(1080×1350). */
  const sharp = require(path.join(ROOT, 'node_modules/sharp'));
  const PT = require(path.join(ROOT, 'api/_lib/pageTemplates.js'));
  const W = 1080, H = 1350;
  const gray = (h) => sharp({ create: { width: W, height: h || H, channels: 3, background: '#808080' } }).png().toBuffer();
  const RC = async (text, h, logoRaw, raw) => sharp(await PT.renderPage({ brand: 'pap', template: 'card', raw: raw || await gray(h), logoRaw: logoRaw || null, W, H: h || H, text })).removeAlpha().raw().toBuffer();
  /* 글이 있는 그림과 없는 그림이 밝아진 곳(흰 글자) — 가로줄 띠로 */
  const inkRows = (a, b, h, x0, x1) => {
    const out = []; let cur = null, last = -9;
    for (let y = 0; y < (h || H); y++) {
      let n = 0, lo = 1e9, hi = -1;
      for (let x = x0 || 0; x < (x1 || W); x++) { const i = (y * W + x) * 3; if (a[i] - b[i] > 70) { n++; if (x < lo) lo = x; if (x > hi) hi = x; } }
      if (n >= 3) { if (!cur || y - last > 1) { cur = [lo, y, hi + 1, y + 1]; out.push(cur); } cur[0] = Math.min(cur[0], lo); cur[2] = Math.max(cur[2], hi + 1); cur[3] = y + 1; last = y; }
    }
    return out.filter((r) => r[3] - r[1] >= 8);
  };
  const near = (g, w, tol) => !!g && g.every((v, i) => Math.abs(v - w[i]) <= tol);
  const TXT = { ko: '초현실주의 100주년을 기념하는\n‘Dreamworld’ 전시 속으로', en: "Step Inside This 'Dreamworld' Exhibition To\nCelebrate 100 Years of Surrealism", tag: '#Surreal #Dreamlike #Immersive' };

  const spec = PT.listTemplates('pap').filter((x) => x.key === 'card')[0];
  t('PAP 틀에 카드가 있다 (페퍼릿에는 없다)', !!spec && PT.getTemplate('pepperit', 'card') === null);
  t('상자 모양 · 테두리 그림이 있다', fs.existsSync(path.join(ROOT, 'api/_assets/pap/card-mask.png')) && fs.existsSync(path.join(ROOT, 'api/_assets/pap/card-line.png')));
  t('미리보기에 사진이 필요하고(상자 안이 흐린 사진), 로고는 서버가 덮개에 그린다', spec.needsPhoto === true && spec.logoInOverlay === true && spec.logo === null);
  t('제목을 적으면 영문 부제를 번역해 넣는다', spec.fields.filter((f) => f.key === 'en')[0].from === 'ko');

  const blank = await RC({}), full = await RC(TXT);
  const rows = inkRows(full, blank, H, 100, 760);
  t('제목 두 줄 = PSD 873–927 · 939–993, 왼쪽 119 (±4)', rows.length >= 5 && Math.abs(rows[0][1] - 873) <= 4 && Math.abs(rows[0][3] - 927) <= 4 && Math.abs(rows[1][1] - 939) <= 4 && Math.abs(rows[1][3] - 993) <= 4 && Math.abs(rows[0][0] - 119) <= 4, JSON.stringify(rows.slice(0, 2)));
  t('영문 두 줄 = PSD 1020–1049 · 1056–1086 (±4)', rows.length >= 5 && Math.abs(rows[2][1] - 1020) <= 4 && Math.abs(rows[3][3] - 1086) <= 6 && Math.abs(rows[3][1] - 1056) <= 4, JSON.stringify(rows.slice(2, 4)));
  t('해시태그 = PSD [117,1148,629,1171] (좌우 ±8 · 위아래 ±4) — 대문자로', rows.length >= 5 && Math.abs(rows[4][0] - 117) <= 8 && Math.abs(rows[4][2] - 629) <= 8 && Math.abs(rows[4][1] - 1148) <= 4 && Math.abs(rows[4][3] - 1171) <= 4, JSON.stringify(rows[4]));

  const at = (B, x, y) => B[(y * W + x) * 3];
  /* 회색(128) 사진: 상자 안은 검정 25% 가 덮여 96, 상자 밖과 해시태그 자리는 사진 그대로다. */
  t('상자 안은 검정 25% 가 덮인다', Math.abs(at(blank, 935, 930) - 96) <= 3, String(at(blank, 935, 930)));
  t('상자 밖 · 해시태그 자리(상자 왼쪽 아래 파인 곳)는 사진 그대로다', Math.abs(at(blank, 40, 900) - 128) <= 2 && Math.abs(at(blank, 400, 1185) - 128) <= 2 && Math.abs(at(blank, 540, 700) - 128) <= 2, [at(blank, 40, 900), at(blank, 400, 1185)].join(','));
  t('로고가 앉는 귀(오른쪽 아래)는 상자 안이다', Math.abs(at(blank, 950, 1160) - 96) <= 3, String(at(blank, 950, 1160)));
  { let top = 0; for (let y = 836; y < 846; y++) if (at(blank, 400, y) > 215) top++;
    t('흰 테두리가 있다', top >= 2 && top <= 7, String(top)); }
  /* 상자 안은 사진이 흐려져 있다 — 세로로 갈라 칠한 사진의 경계가 번진다. */
  const split = await sharp({ create: { width: W, height: H, channels: 3, background: '#000000' } }).composite([{ input: await sharp({ create: { width: 480, height: H, channels: 3, background: '#ffffff' } }).png().toBuffer(), left: 600, top: 0 }]).png().toBuffer();
  const sp = await RC({}, H, null, split);
  t('상자 안은 사진이 흐려져 있다', at(sp, 594, 1000) > 8 && at(sp, 606, 1000) < 185 && at(sp, 594, 1000) < at(sp, 606, 1000) && at(sp, 594, 600) <= 2, at(sp, 594, 1000) + ' → ' + at(sp, 606, 1000));

  const logoRaw = fs.readFileSync(path.join(ROOT, 'frontend/pap-logo-white.png'));
  const withLogo = await RC({}, H, logoRaw);
  let lb = [1e9, 1e9, -1, -1];
  for (let y = 1090; y < 1200; y++) for (let x = 800; x < 1000; x++) { const i = (y * W + x) * 3; if (withLogo[i] - blank[i] > 60) lb = [Math.min(lb[0], x), Math.min(lb[1], y), Math.max(lb[2], x + 1), Math.max(lb[3], y + 1)]; }
  t('로고 ink = PSD [856,1123,938,1174] ±3 (로고 파일의 여백을 잘라 맞춘다)', near(lb, [856, 1123, 938, 1174], 3), JSON.stringify(lb));

  const tallB = await RC({}, 1920), tallF = await RC(TXT, 1920);
  const tr = inkRows(tallF, tallB, 1920, 100, 760);
  t('판형이 길어져도 바닥에서 같은 거리다', tr.length >= 5 && Math.abs(tr[0][1] - (873 + 570)) <= 4 && Math.abs(tallB[((930 + 570) * W + 935) * 3] - 96) <= 3, JSON.stringify(tr[0]));
  /* 글자 그림자 — 이 템플릿은 켜져 있다(검정 44% · 아래로 6). 제목 바로 아래가 글 없는 그림보다 어둡다. */
  { let dark = 0; for (let x = 130; x < 700; x++) { const i = ((927 + 5) * W + x) * 3; if (blank[i] - full[i] > 12) dark++; }
    t('글자 아래에 그림자가 떨어진다', dark > 60, String(dark)); }

  const photo = await gray();
  const ovNo = await sharp(await PT.renderOverlay({ brand: 'pap', template: 'card', W, H, text: TXT, base: photo })).ensureAlpha().raw().toBuffer();
  const ovLogo = await sharp(await PT.renderOverlay({ brand: 'pap', template: 'card', W, H, text: TXT, base: photo, logoRaw })).ensureAlpha().raw().toBuffer();
  const A = (B, x, y) => B[(y * W + x) * 4 + 3], Rr = (B, x, y) => B[(y * W + x) * 4];
  t('덮개: 상자 안은 불투명, 밖은 비어 있다', A(ovNo, 935, 930) === 255 && A(ovNo, 40, 900) === 0 && A(ovNo, 400, 1190) === 0);
  let lg = 0; for (let y = 1123; y < 1174; y++) for (let x = 856; x < 938; x++) if (Rr(ovLogo, x, y) > 230 && Rr(ovNo, x, y) < 200) lg++;
  t('덮개: 로고를 넘겼을 때만 로고가 들어간다', lg > 800, String(lg));
  const boxOv = await sharp(await PT.renderOverlay({ brand: 'pepperit', template: 'box', W, H: 1440, text: {}, base: await gray(1440), logoRaw })).ensureAlpha().raw().toBuffer();
  let stray = 0; for (let y = 40; y < 150; y++) for (let x = 90; x < 350; x++) if (boxOv[(y * W + x) * 4 + 3] > 0) stray++;
  t('다른 틀의 덮개에는 로고를 넘겨도 그리지 않는다 (화면이 그린다)', stray === 0, String(stray));

  const PP = R('api/admin/studio/page-preview.js');
  t('미리보기: 로고가 틀의 일부일 때만, 로고를 켰을 때만 받는다', /if \(\(tpl\.logo === 'overlay' \|\| withLogo\) && body\.logoEnabled !== false\) \{/.test(PP) && /getRawLogo\(full\.logoUrl\)/.test(PP));
  t('미리보기: 로고를 못 받아도 그림은 나간다', /catch \(e\) \{ console\.error\('\[studio\/page-preview\] 로고 받기 실패:'/.test(PP));
  t('화면: 로고 켬/끔 · 로고 색이 바뀌면 덮개를 다시 받는다', /\(d && d\.logoInOverlay\) \? \[!!opts\.logoEnabled, logoVar\] : 0,/.test(UI) && /logoEnabled: !!opts\.logoEnabled, logoVariant: logoVar \}\)/.test(UI)
    && /opts\.logoEnabled = !opts\.logoEnabled; syncRanges\(\); invalidate\(\); schedulePagePreview\(\); paint\(\);/.test(UI));
}

console.log('\n[28] 레이아웃 폴더의 나머지 틀 — 값의 표(pageSheets)');
{
  /* 도메니코 2026-12-09: "심볼로고는 빼도돼 그것만 빼고 전부 적용해줘".
     남은 PSD 열다섯 개를 표로 옮겼다. 글자 값은 PSD 글자 레이어에서 읽고, 견본 글을 우리 엔진으로 그려
     PSD 의 잉크 자리에 맞췄다. 여기서는 그 자리가 지켜지는지(±5px), 판형이 바뀌면 어디에 붙는지,
     고르는 칸이 그림을 바꾸는지를 본다. 심볼 로고(아래 가운데 동그라미)는 어느 틀에도 없다. */
  const sharp = require('sharp');
  const PT = require(path.join(ROOT, 'api/_lib/pageTemplates.js'));
  const PS = require(path.join(ROOT, 'api/_lib/pageSheets.js'));
  const TL = require(path.join(ROOT, 'api/_lib/textLayer.js'));
  const SRC = R('api/_lib/pageSheets.js');
  const papKeys = Object.keys(PS.SHEETS.pap), pepKeys = Object.keys(PS.SHEETS.pepperit);

  console.log('  · 표');
  t('PAP 서른두 개(PSD 서른하나 + 새로 지은 바이럴) · 페퍼릿 하나', papKeys.length === 32 && papKeys.indexOf('viral') >= 0 && pepKeys.join(',') === 'viral', papKeys.length + ' / ' + pepKeys.join(','));
  t('PSD 열다섯 개가 다 들어 있다 (주석의 파일 이름)', ['(시사) 썸네일.psb', '(시사).psb', '(시사, 컬쳐)', 'Backstage.psd', 'Runway.psd', '(패션위크) TOP5.psb',
    '(패션위크) 타입2.psd', '(패션위크) 전체.psd', '인터뷰.psd', '포스트잇.psd', '(스토리) 후킹.psb', '(스토리).psb', 'Street style (커버).psd', 'Street style.psd', '[Pepperit]Sub_9X16.psd']
    .every((f) => SRC.indexOf(f) >= 0));
  const all = [];
  for (const b of ['pap', 'pepperit']) for (const k of Object.keys(PS.SHEETS[b])) all.push({ b, k, s: PS.SHEETS[b][k] });
  const variantsOf = (s) => (s.by ? Object.keys(s.by).map((v) => ({ ...s, ...s.by[v] })) : [s]);
  t('틀 목록(listTemplates)에 묶음 이름과 함께 실린다', all.every((e) => { const d = PT.listTemplates(e.b).filter((x) => x.key === e.k)[0]; return d && d.group === e.s.group && d.group && d.photo === !e.s.noPhoto; }));
  t('글 뭉치의 칸은 전부 칸 표에 있다', all.every((e) => variantsOf(e.s).every((v) => (v.stacks || []).every((st) => st.items.every((it) => e.s.fields.some((f) => f.key === it.f && f.type !== 'choice'))))));
  t('매달 줄(hold)은 뭉치 안의 칸이거나 $start · $end · $mid', all.every((e) => variantsOf(e.s).every((v) => (v.stacks || []).every((st) => /^\$(start|end|mid)$/.test(st.hold) || st.items.some((it) => it.f === st.hold)))));
  t('글꼴은 전부 실려 있다', all.every((e) => variantsOf(e.s).every((v) => (v.stacks || []).every((st) => st.items.every((it) =>
    [it.font, it.fb, it.ko && it.ko.font, it.en && it.en.font, it.mark && it.mark.font].filter(Boolean).every((f) => TL.FONT_FILES[f] && fs.existsSync(path.join(ROOT, 'api/_assets', TL.FONT_FILES[f]))))))));
  t('그림 파일은 전부 실려 있다', all.every((e) => variantsOf(e.s).every((v) => (v.images || []).every((im) => fs.existsSync(path.join(ROOT, 'api/_assets', im.file))))));
  t('고르는 칸의 경우마다 표가 있다', all.filter((e) => e.s.by).every((e) => {
    const keys = Array.isArray(e.s.choice) ? e.s.choice : [e.s.choice];
    let combos = [''];
    keys.forEach((k) => { const f = e.s.fields.filter((x) => x.key === k)[0]; combos = [].concat(...combos.map((c) => f.options.map((o) => (c ? c + '.' : '') + o.key))); });
    return combos.every((c) => e.s.by[c]) && Object.keys(e.s.by).length === combos.length;
  }));
  t('번역으로 채우는 칸의 짝이 있다', all.every((e) => e.s.fields.filter((f) => f.from).every((f) => e.s.fields.some((g) => g.key === f.from))));
  t('심볼 로고는 어느 틀에도 없다', !/symbol|심볼 로고\(.*\)를 넣/.test(SRC.replace(/\/\*[\s\S]*?\*\//g, '')) && all.every((e) => !e.s.logo)
    && PT.listTemplates('pap').filter((x) => PS.SHEETS.pap[x.key]).every((x) => x.logo === null && x.logoInOverlay === false));
  t('사진 없는 틀: 글 카드 · 포스트잇 (바탕색이 있다)', all.filter((e) => e.s.noPhoto).map((e) => e.k).join(',') === 'fwQuote,postit'
    && variantsOf(PS.SHEETS.pap.fwQuote).every((v) => /^#[0-9a-f]{6}$/.test(v.bg)) && PS.SHEETS.pap.postit.bg === '#ffffff');
  t('시험판 글꼴(input mono · CanelaDeck)은 싣지 않았다', !Object.keys(TL.FONT_FILES).some((k) => /input|canela/i.test(TL.FONT_FILES[k])));

  /* 덮개를 구워 흰 글자의 자리를 잰다. lum: 이보다 밝은 화소만 글자로 친다(분홍 글자는 180쯤). */
  async function ink(brand, key, text, W, H, o) {
    o = o || {};
    const png = await PT.renderOverlay({ brand, template: key, W, H, text });
    const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    let l = W, tp = H, r = -1, bt = -1;
    const y0 = o.y0 || 0, y1 = o.y1 || H, lum = o.lum || 200;
    for (let y = y0; y < y1; y++) for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      if (data[i + 3] > 128 && (0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2]) > lum) { if (x < l) l = x; if (x > r) r = x; if (y < tp) tp = y; if (y > bt) bt = y; }
    }
    return { box: [l, tp, r + 1, bt + 1], w: info.width, h: info.height };
  }
  const near = (a, b, tol) => a.every((v, i) => Math.abs(v - b[i]) <= tol);

  console.log('  · 글자 자리 = PSD (1080 폭, ±5px)');
  const CASES = [
    ['시사 썸네일 제목', 'pap', 'news', { title: '나나 자택에 흉기 강도 침입' }, 1350, [99, 871, 758, 929]],
    ['컬쳐 커버 국문 두 줄', 'pap', 'culture', { ko: '슈퍼히어로는 지겨운데,\n왜 스파이더맨은 살아남았을까' }, 1350, [100, 157, 849, 292]],
    ['시사 썸네일 영문 제목 — 대문자 · 모두 맞춤 (PSD 영문 폴더)', 'pap', 'news', { title: "A robbery at Nana's house" }, 1350, [100, 872, 979, 929]],
    ['컬쳐 커버 영문 크게 — 국문 한 줄 위, 영문 두 줄 아래', 'pap', 'culture', { ko: '이번 주, 파리에서 주목해야 할 것들', en: 'What to look forward to in Paris this week', big: 'en' }, 1350, [100, 156, 913, 349]],
    ['백스테이지 큰 글자 + 괄호', 'pap', 'backstage', { word: 'Backstage' }, 1350, [94, 597, 987, 754]],
    ['런웨이 큰 글자', 'pap', 'runway', { word: 'MFW' }, 1350, [98, 622, 521, 826]],
    ['TOP5 윗줄 — 낱말이 폭에 퍼진다', 'pap', 'top5', { top: "MEN'S FW 2026 DAY1" }, 1350, [103, 258, 977, 295]],
    ['TOP5 큰 글자', 'pap', 'top5', { word: 'MFW' }, 1350, [315, 580, 771, 769]],
    ['시사 큰 제목 세 줄', 'pap', 'issue', { title: 'The\nTension\nFencing', bg: 'red' }, 1350, [181, 244, 897, 729]],
    ['타입2 윗글', 'pap', 'fwType2', { pre: 'Milan\nFashion\nWeek:' }, 1350, [95, 261, 375, 432]],
    ['번호 + 아래 글의 번호', 'pap', 'fwBottom', { num: '02' }, 1350, [59, 74, 142, 128]],
    ['장소 이름', 'pap', 'fwPlace', { title: 'atlas of shows' }, 1350, [340, 1134, 740, 1169]],
    ['인터뷰 썸네일 두 줄', 'pap', 'ivCover', { l1: 'Interview', l2: 'Sung Si Kyung X Raisa' }, 1350, [100, 140, 503, 212], { y1: 900 }],
    ['스토리 후킹 — 셋째 줄(낱말 하나)은 글자 사이가 벌어진다', 'pap', 'hook', { text: 'The Impact:\nRosalia’s ‘Lux’ lead\n“Berghain”', style: 'spread', pos: 'center' }, 1920, [130, 856, 950, 1049]],
    ['스토리 제목', 'pap', 'story', { title: 'Yohji Yamamoto' }, 1920, [110, 1292, 739, 1345]],
    ['스트릿 속지 윗줄', 'pap', 'streetIn', { top: 'PFW Men’s 2027 s/s' }, 1920, [158, 302, 923, 342]],
    ['스트릿 커버 큰 줄', 'pap', 'street', { title: 'Street style' }, 1920, [255, 1226, 818, 1293], { lum: 230 }],
    ['페퍼릿 검은 띠 두 줄(분홍 + 흰색)', 'pepperit', 'viral', { l1: '2 AM Where you at?', l2: '샷티 어디 있었어요?' }, 1920, [209, 335, 871, 467], { lum: 150 }],
  ];
  for (const c of CASES) {
    const r = await ink(c[1], c[2], c[3], 1080, c[4], c[6]);
    t(c[0], near(r.box, c[5], 5), JSON.stringify(r.box) + ' ≠ ' + JSON.stringify(c[5]));
  }

  console.log('  · 판형이 달라지면');
  {
    /* 4:5 에서 잰 틀을 9:16(1080×1920)에 구우면: 아래에 붙는 것은 570 내려가고, 위에 붙는 것은 그대로, 가운데 것은 285. */
    const a = await ink('pap', 'news', { title: '나나 자택에 흉기 강도 침입' }, 1080, 1920);
    t('시사 썸네일(아래에 붙는다): 570 내려간다', near(a.box, [99, 871 + 570, 758, 929 + 570], 5), JSON.stringify(a.box));
    const b = await ink('pap', 'culture', { ko: '슈퍼히어로는 지겨운데,\n왜 스파이더맨은 살아남았을까' }, 1080, 1920);
    t('컬쳐 커버(위에 붙는다): 그대로', near(b.box, [100, 157, 849, 292], 5), JSON.stringify(b.box));
    const c = await ink('pap', 'runway', { word: 'MFW' }, 1080, 1920);
    t('런웨이(가운데): 285 내려간다', near(c.box, [98, 622 + 285, 521, 826 + 285], 5), JSON.stringify(c.box));
    const d = await ink('pap', 'news', { title: '나나 자택에 흉기 강도 침입' }, 540, 675);
    t('반 크기로 구우면 자리도 반', near(d.box, [50, 436, 379, 465], 4), JSON.stringify(d.box));
  }

  console.log('  · 줄 수가 바뀌면');
  {
    const one = await ink('pap', 'news', { title: '한 줄 제목', desc: '설명' }, 1080, 1350, { y1: 950 });
    const two = await ink('pap', 'news', { title: '첫째 줄 제목\n둘째 줄 제목', desc: '설명' }, 1080, 1350, { y1: 950 });
    t('시사 썸네일: 제목이 두 줄이면 위로 자란다 (설명 첫 줄이 매달 줄)', Math.abs((one.box[1] - two.box[1]) - 70) <= 4 && Math.abs(one.box[3] - two.box[3]) <= 4, one.box + ' / ' + two.box);
    const st = PS.layoutStack(PS.SHEETS.pap.issue.stacks[0], { title: 'One' }, 1080, 1350, 1350), st3 = PS.layoutStack(PS.SHEETS.pap.issue.stacks[0], { title: 'A\nB\nC' }, 1080, 1350, 1350);
    t('시사 큰 제목: 한 줄이면 세 줄 자리의 한가운데에 선다', Math.abs(st[0].baseline - (st3[0].baseline + 179)) < 0.5, st[0].baseline + ' / ' + st3[0].baseline);
    const q = PS.layoutStack(PS.SHEETS.pap.fwQuote.stacks[0], { big: 'A', body: '첫 문단\n\n둘째 문단' }, 1080, 1350, 1350).filter((x) => x.key === 'body');
    t('빈 줄로 나눈 문단: 문단 사이가 한 줄 비는 만큼 벌어진다', q.length === 2 && Math.abs((q[1].baseline - q[0].baseline) - 88) < 0.5, q.map((x) => x.baseline).join(','));
    const emp = PS.layoutStack(PS.pickVariant(PS.SHEETS.pap.culture, {}).stacks[0], { en: 'Only English' }, 1080, 1350, 1350);
    t('매달 칸이 비고 앞 블록도 없으면 뒤따르는 블록의 첫 줄이 그 자리에 온다', emp.length === 1 && Math.abs(emp[0].baseline - 208) < 0.5, String(emp[0] && emp[0].baseline));
    const pre = PS.layoutStack(PS.SHEETS.pap.news.stacks[0], { title: '제목만' }, 1080, 1350, 1350);
    t('매달 칸이 비어도 앞 블록은 제자리다 (설명 없이 제목만 — 제목이 설명 자리로 내려앉지 않는다)', pre.length === 1 && Math.abs(pre[0].baseline - 923) < 0.5, String(pre[0] && pre[0].baseline));
    const fit = PS.layoutStack(PS.SHEETS.pap.runway.stacks[0], { word: 'MILANOFASHIONWEEK' }, 1080, 1350, 1350)[0];
    t('큰 낱말이 길면 접지 않고 글자를 줄인다', fit.px < 177 && TL.layoutBlock(fit).lines.length === 1
      && TL.measureWith(TL.fontOf(fit), fit.px, fit.trackEm / 1000 * fit.px)('MILANOFASHIONWEEK') <= 900.5, String(fit.px));
  }

  console.log('  · 양쪽 맞춤 · 오른쪽 정렬 (글자 엔진)');
  {
    const base = { font: 'interMedium', x: 100, maxW: 800, maxLines: 3, px: 40, lead: 50, baseline: 100 };
    const xs = (d) => (d.match(/M(-?[\d.]+) /g) || []).map((m) => parseFloat(m.slice(1)));
    const j = TL.layoutBlock({ ...base, text: 'AA BB CC', align: 'justify', justifyLast: true });
    const l = TL.layoutBlock({ ...base, text: 'AA BB CC', align: 'left' });
    t('모두 맞춤: 마지막 글자가 상자 오른쪽 끝 가까이 간다', Math.max(...xs(j.d)) > 100 + 800 - 60 && Math.max(...xs(l.d)) < 400, Math.max(...xs(j.d)) + ' / ' + Math.max(...xs(l.d)));
    const j3 = TL.layoutBlock({ ...base, text: 'AA BB CC', align: 'justify' });
    t('마지막 줄은 그냥 둔다 (justifyLast 가 없으면)', Math.abs(Math.max(...xs(j3.d)) - Math.max(...xs(l.d))) < 0.01);
    const one = TL.layoutBlock({ ...base, text: 'WORD', align: 'justify', justifyLast: true });
    t('낱말 하나짜리 줄은 글자 사이를 벌린다', Math.max(...xs(one.d)) > 100 + 800 - 60, String(Math.max(...xs(one.d))));
    const r = TL.layoutBlock({ ...base, text: 'AA', align: 'right', x: 900 });
    t('오른쪽 정렬: x 가 오른쪽 끝이다', Math.max(...xs(r.d)) < 900 && Math.min(...xs(r.d)) > 900 - 80, xs(r.d).join(','));
    const m = TL.measureWith(TL.loadFont('interMedium'), 40, 0);
    const tight = 'AAAA BBBB CCCC DDDD', w = m(tight);
    const cmp = TL.layoutBlock({ ...base, text: tight, align: 'justify', justifyLast: true, maxW: w - 6, maxLines: 1 });
    t('조금 넘치는 줄은 줄임표 대신 빈칸을 좁혀 담는다 (포토샵 낱말 간격 최소 80%)', cmp.lines.length === 1 && cmp.lines[0] === tight, JSON.stringify(cmp.lines));
    const bx = TL.layoutBlock({ ...base, text: 'A\nBB', box: { up: 30, down: 5, padX: 4 }, boxAll: true });
    t('줄마다 상자 하나 (boxAll)', bx.rects.length === 2 && bx.rects[1].w > bx.rects[0].w);
  }

  console.log('  · 고르는 칸 · 글에 따라 바뀌는 것');
  {
    const corner = async (text) => { const png = await PT.renderPage({ brand: 'pap', template: 'fwQuote', raw: null, W: 216, H: 270, text }); const { data } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true }); return [data[0], data[1], data[2]].join(','); };
    t('글 카드: 사진 없이 굽는다 · 바탕 흰색', await corner({ big: 'A', bg: 'white' }) === '255,255,255');
    t('글 카드: 바탕 검정', await corner({ big: 'A', bg: 'black' }) === '27,27,27');
    t('글 카드: 안 고르면 가운데 것(빨강) — 화면의 기본과 같다', await corner({ big: 'A' }) === '151,22,22' && await corner({ big: 'A', bg: 'nope' }) === '151,22,22');
    const hk = (txt, style) => PS.layoutStack(PS.pickVariant(PS.SHEETS.pap.hook, { style, pos: 'center' }).stacks[0], { text: txt }, 1080, 1920, 1920)[0];
    t('후킹: 영문은 Inter 대문자, 한글이 섞이면 Pretendard (PSD 의 국문 폴더 값)', hk('The Impact', 'spread').font === 'interBold' && hk('The Impact', 'spread').caps === true
      && hk('스위스의 기술력', 'spread').font === 'pretendardMedium' && hk('스위스의 기술력', 'spread').caps === false);
    t('후킹: 모양을 바꾸면 정렬이 바뀐다', hk('A B', 'spread').align === 'justify' && hk('A B', 'left').align === 'left');
    const cl = PS.layoutStack(PS.SHEETS.pap.fwQuote.stacks[0], { big: 'A\u0003B C' }, 1080, 1350, 1350)[0];
    t('포토샵에서 붙여 넣은 줄바꿈 제어 문자는 줄바꿈으로 읽는다 (네모로 찍히지 않게)', TL.layoutBlock(cl).lines.join('|') === 'A|B|C', JSON.stringify(TL.layoutBlock(cl).lines));
    /* 타입2 의 빨간 상자는 '어두운 색' 혼합 — 사진이 상자보다 어두우면 사진이 비친다. */
    const solid = (v) => sharp({ create: { width: 216, height: 270, channels: 3, background: { r: v, g: v, b: v } } }).png().toBuffer();
    const at = async (v) => { const png = await PT.renderPage({ brand: 'pap', template: 'fwType2', raw: await solid(v), W: 216, H: 270, text: { main: 'MMMM' } });
      const { data } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true }); const i = (112 * 216 + 80) * 3; return [data[i], data[i + 1], data[i + 2]]; };   // 기준선 바로 아래 — 상자 안이고 글자(M)는 닿지 않는 자리
    const onW = await at(255), onB = await at(0);
    t('타입2: 밝은 사진 위에서는 빨간 상자가 깔린다', onW[0] > 120 && onW[1] < 60, onW.join(','));
    t('타입2: 어두운 사진 위에서는 사진이 비친다', onB[0] < 40, onB.join(','));
    t('타입2: 그래서 미리보기에 사진이 필요하다', PT.getTemplate('pap', 'fwType2').needsPhoto === true);
  }

  console.log('  · 빠졌던 변형 (2026-12-10: "넣지않은것도 넣어줄수있어?")');
  {
    const stk = (key, text) => { const v = PS.pickVariant(PS.SHEETS.pap[key], text); return [].concat(...v.stacks.map((st) => PS.layoutStack(st, text, 1080, 1350, 1350))); };
    const nk = stk('news', { title: '한글 제목', desc: '한글 설명' }), ne = stk('news', { title: 'English title', desc: 'English description' }), nm = stk('news', { title: '한글 제목', desc: 'English description' });
    t('시사 썸네일: 한글이면 Pretendard, 영문이면 Inter — 칸마다 따로 (한글 + 영문 조합도 된다)', nk[0].font === 'pretendardBold' && nk[1].font === 'pretendardRegular'
      && ne[0].font === 'interBold' && ne[0].caps && ne[0].scaleY === 1.3 && ne[0].justifyLast && ne[1].font === 'en' && ne[1].align === 'left'
      && nm[0].font === 'pretendardBold' && nm[1].font === 'en');
    const ck = stk('culture', { ko: '국문', en: 'English' }), ce = stk('culture', { ko: '국문', en: 'English', big: 'en' });
    t('컬쳐 커버: 국문 크게(기본) ↔ 영문 크게', ck[0].px === 64 && ck[1].font === 'en' && ce[0].px === 44 && ce[1].font === 'interSemiBold' && ce[1].caps === true);
    const me = stk('cultureMid', { title: 'T', ko: '국문', en: 'English', big: 'en' }), le = stk('cultureLong', { title: 'T', ko: '국문', en: 'English', big: 'en' });
    t('컬쳐 중간 · 긴 글: 영문 크게면 영문 본문이 Inter Medium 으로 앞에 온다', me.filter((b) => b.key === 'en')[0].font === 'interMedium' && me.filter((b) => b.key === 'en')[0].px === 50
      && le.filter((b) => b.key === 'en')[0].px === 58 && le.filter((b) => b.key === 'ko')[0].font === 'pretendardExtraLight'
      && le.filter((b) => b.key === 'en')[0].baseline < le.filter((b) => b.key === 'ko')[0].baseline);
    const qe = stk('fwQuote', { big: 'A', body: 'English body only' }), qk = stk('fwQuote', { big: 'A', body: '한글 본문' });
    t('글 카드: 영문 본문은 고정폭 24/28 (PSD 영어 폴더)', qe.filter((b) => b.key === 'body')[0].font === 'plexRegular' && qe.filter((b) => b.key === 'body')[0].px === 24 && qk.filter((b) => b.key === 'body')[0].font === 'pretendardRegular');
    const tr = stk('fwText', { en: 'English', ko: '국문', pos: 'right' });
    t('사진 위 글: 오른쪽 위 자리 (오른쪽 정렬)', tr.every((b) => b.align === 'right') && tr[0].x > 900 && PS.pickVariant(PS.SHEETS.pap.fwText, { pos: 'right' }).shades[0].axis === 'x');
    t('인터뷰 질문: 양옆 따옴표를 넣고 뺀다 (안 고르면 뺀다 — PSD 에서 꺼져 있다)', stk('ivQ', { q: '질문', marks: 'on' }).filter((b) => /_m\d$/.test(b.key)).length === 3
      && stk('ivQ', { q: '질문' }).filter((b) => /_m\d$/.test(b.key)).length === 1);
    /* 굵은 낱말 */
    const base = { font: 'pretendardMedium', text: '결국 사람들이 계속 스파이더맨을 기다리는 이유는', x: 0, maxW: 4000, maxLines: 2, px: 42, lead: 62, baseline: 100 };
    const plain = TL.layoutBlock(base), bold = TL.layoutBlock({ ...base, bold: ['스파이더맨을'], boldFont: 'pretendardExtraBold' });
    t('굵게 할 말: 그 글자만 굵은 글꼴로 바뀐다 (윤곽이 달라진다 · 글은 그대로)', plain.d !== bold.d && bold.lines.join('|') === plain.lines.join('|') && !/[\uE000-\uF8FF]/.test(bold.lines.join('')));
    t('굵게 할 말이 없거나 글에 없으면 그대로다', TL.layoutBlock({ ...base, bold: ['없는 말'], boldFont: 'pretendardExtraBold' }).d === plain.d && TL.layoutBlock({ ...base, bold: [], boldFont: 'pretendardExtraBold' }).d === plain.d);
    const bb = stk('brief', { en: 'A robber with a weapon broke into the residence', ko: '흉기를 소지한 강도가 침입하는 사건', bold: 'a robber with a weapon broke into the residence of nobody, robber, 강도가 침입' });
    t('시사 본문: 굵게 할 말이 영문 · 국문 블록에 다 걸린다 (긴 구절도 잘리지 않는다)', bb[0].boldFont === 'interExtraBold' && bb[1].boldFont === 'pretendardBold' && bb[0].bold.length === 3 && bb[0].bold[0].length > 40);
    t('굵은 글꼴이 정해지지 않은 블록은 건드리지 않는다', stk('news', { title: '제목', desc: '설명', bold: '제목' }).every((b) => !b.boldFont));
  }

  console.log('  · 전부 구워진다 (두 판형 · 모든 경우)');
  {
    let bad = '';
    for (const e of all) {
      const combos = [{}];
      (e.s.by ? (Array.isArray(e.s.choice) ? e.s.choice : [e.s.choice]) : []).forEach((k) => {
        const f = e.s.fields.filter((x) => x.key === k)[0], next = [];
        combos.forEach((c) => f.options.forEach((o) => next.push({ ...c, [k]: o.key })));
        combos.length = 0; next.forEach((n) => combos.push(n));
      });
      for (const ch of combos) {
        const text = { ...ch };
        e.s.fields.filter((f) => f.type !== 'choice').forEach((f) => { text[f.key] = f.rows > 1 ? 'Sample 가나다 one\ntwo 둘째 줄\n\n셋째 문단 three' : 'Sample 가나다'; });
        for (const [W, H] of [[270, 338], [270, 480]]) {
          try {
            const png = await PT.renderOverlay({ brand: e.b, template: e.k, W, H, text });
            const m = await sharp(png).metadata();
            if (m.width !== W || m.height !== H) bad += e.k + ' 크기 ';
            const st = await sharp(png).ensureAlpha().stats();
            if (!(st.channels[3].max > 0)) bad += e.k + ' 빈그림 ';
          } catch (err) { bad += e.k + ':' + err.message + ' '; }
        }
      }
    }
    t('틀 서른두 개 × 경우 × 4:5 · 9:16', bad === '', bad);
  }

  console.log('  · 화면');
  t('틀이 여덟 개를 넘으면 묶음부터 고른다', /id="segGrp"/.test(UI) && /var many = kinds\.length > 8 && groups\.length > 1;/.test(UI)
    && /seg\(\$\('segGrp'\), groups\.map\(function\(g\)\{ return \{ key:g, label:g \}; \}\), grp, function\(g\)\{ it\.grp = g; drawPage\(\); \}\);/.test(UI));
  t('묶음을 눌러도 틀은 바뀌지 않는다 · 틀을 고르면 묶음 기억을 지운다', /it\.tpl = k; it\.grp = ''; invalidate\(\); syncPage\(\);/.test(UI));
  t('묶음 이름은 서버 표에서 온다 (화면에 다시 적지 않는다)', !/패션위크|인터뷰|스토리|시사/.test(UI.replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/g, '')));
  t('사진 없는 장: 마지막 장은 하나만, 글만 있는 장은 여러 장', /\(!ed\.once \|\| !hasEnd\(\)\)/.test(UI) && /\(ed\.once \? ed\.label : '글만 있는 장'\)/.test(UI)
    && PT.listTemplates('pepperit').filter((x) => x.once).map((x) => x.key).join(',') === 'end' && PT.listTemplates('pap').every((x) => !x.once));
  t('글만 있는 장은 자리를 옮길 수 있다 (마지막 장만 못 옮긴다)', /function fixedPage\(p\)\{ if\(p && p\.reelCover\) return true; var d = p && p\.noPhoto \? pageDef\(p\.tpl\) : null; return !!\(d && d\.once\); \}/.test(UI)
    && /return !!it && !fixedPage\(it\) && j >= 0 && j < picked\.length && !fixedPage\(picked\[j\]\);/.test(UI));
  t('사진 없는 장도 글을 실어 보낸다', /if\(p\.noPhoto\) return \{ template: p\.tpl, text: p\.text\[p\.tpl\] \|\| \{\}, style: styOf\(p\) \};/.test(UI));
  t('서버: 사진 없는 표 틀은 바탕색 위에 굽는다 (마지막 장 그림이 아니다)', /if \(!tpl\.photo\) return tpl\.sheet \? sheetPage\(p\.brand, p\.template, W, H, text, styleOpt\(p\)\) : endPage\(W, H\)\.png\(\)\.toBuffer\(\);/.test(R('api/_lib/pageTemplates.js')));
}

console.log('\n[29] 썸네일 틀부터 고른다 · 릴스 썸네일은 따로 만든다');
{
  /* 도메니코 2026-12-10: "기사를 만들때 섬네일을 먼저 고르고 시작하면 좋을것같아.
     릴스 영상 기사의 경우 섬네일은 크기에 맞게 별도로 만들어야해".
     고른 답: 썸네일 틀 → 사진 순서 · 릴스 썸네일 그림은 영상의 한 장면과 따로 고른 사진 둘 다 ·
     영상 위 제목 · 로고는 지금처럼 켜고 끈다. */
  const PT = require(path.join(ROOT, 'api/_lib/pageTemplates.js'));
  const PUB = R('api/admin/studio/publish.js');
  const IGP = R('api/_lib/igPublish.js');
  const papT = PT.listTemplates('pap'), pepT = PT.listTemplates('pepperit');

  console.log('  · 썸네일로 쓰는 틀');
  t('PAP: 아카이브 · 카드 · 시사 썸네일 · 컬쳐 커버 · 백스테이지 · 런웨이 · TOP5 · 시사 · 타입2 · 속보 상자 · 인터뷰 · 후킹 · 스트릿 · 바이럴',
    papT.filter((x) => x.thumb).map((x) => x.key).join(',') === 'archive,card,news,culture,backstage,runway,top5,issue,fwType2,fwBreaking,ivCover,hook,street,viral', papT.filter((x) => x.thumb).map((x) => x.key).join(','));
  t('페퍼릿: 위아래 검은 띠', pepT.filter((x) => x.thumb).map((x) => x.key).join(',') === 'viral');
  t('썸네일 틀은 전부 사진 위에 얹는 틀이다', papT.concat(pepT).filter((x) => x.thumb).every((x) => x.photo === true));
  t('세로로 잰 틀은 판형(9:16)을 같이 내려 준다', papT.concat(pepT).filter((x) => x.aspect).map((x) => x.key + x.aspect).join(',') === 'hook9:16,story9:16,street9:16,streetIn9:16,viral9:16,viral9:16', papT.concat(pepT).filter((x) => x.aspect).map((x) => x.key + x.aspect).join(','));
  t('견본 그림이 틀마다 있다 (기본 썸네일 포함)', [['pap', papT], ['pepperit', pepT]].every(([b, l]) => ['cover'].concat(l.filter((x) => x.thumb).map((x) => x.key))
    .every((k) => { const f = path.join(ROOT, 'frontend/studio-thumbs', b + '-' + k + '.jpg'); return fs.existsSync(f) && fs.statSync(f).size > 3000 && fs.statSync(f).size < 80000; })));

  console.log('  · 화면: 썸네일 먼저');
  t('첫 목록 = 기본 썸네일 + 서버 표의 thumb 틀', /function thumbDefs\(\)\{\s*var all = \[\{ key:'cover', label:'기본 썸네일', aspect:'' \}\]\.concat\(pageDefs\(\)\.filter\(function\(p\)\{ return p\.thumb && p\.photo; \}\)\);/.test(UI));
  t('고르기 전에는 판형 · 원본 · 글자를 감춘다', /var wait = !mode \|\| \(!startTpl && !picked\.length\);[\s\S]{0,200}\$\('secAspect'\)\.classList\.toggle\('hide', wait \|\| [^;]+\);\s*\$\('secSource'\)\.classList\.toggle\('hide', wait\);/.test(UI)
    && /if\(!spec \|\| !onCover \|\| \(!startTpl && !picked\.length\)\)\{ \$\('secText'\)\.classList\.add\('hide'\); return; \}/.test(UI));
  t('고른 틀은 첫 장(사진)에 들어간다', /if\(i === 0 && it\.kind === 'image' && startTpl && startTpl !== 'cover' && pageDef\(startTpl\) && pageDef\(startTpl\)\.photo\) it\.tpl = startTpl;/.test(UI));
  t('나중에 바꾸면 첫 장(릴스면 썸네일 장)의 틀이 바뀐다', /var fp = firstPage\(\);\s*if\(fp\)\{ fp\.tpl = k; fp\.grp = ''; \}/.test(UI) && /function firstPage\(\)\{\s*var rc = reelCover\(\);\s*if\(rc\) return rc;/.test(UI));
  t('세로 틀을 고르면 판형도 옮긴다 — 아직 아무것도 안 골랐을 때만', /if\(d\.aspect && !picked\.length && CFG\.aspects\.some\(function\(a\)\{ return a\.key === d\.aspect; \}\)\) aspect = d\.aspect;/.test(UI));
  t('브랜드에 없는 틀이면 다시 고르게 한다', /if\(startTpl && !defs\.some\(function\(d\)\{ return d\.key === startTpl; \}\)\)\{ startTpl = ''; startOpen = true; \}/.test(UI));
  t('견본 그림은 우리 파일이다 (바깥 주소가 아니다)', /function thumbSrc\(k\)\{ return '\/studio-thumbs\/' \+ brandKey \+ '-' \+ k \+ '\.jpg'; \}/.test(UI));

  console.log('  · 화면: 릴스 썸네일');
  t('릴스인지 셀 때 썸네일 장은 뺀다', /function mainPages\(\)\{ return picked\.filter\(function\(p\)\{ return !p\.reelCover; \}\); \}/.test(UI)
    && /function isReel\(\)\{ var m = mainPages\(\); return m\.length === 1 && m\[0\]\.kind === 'video'; \}/.test(UI));
  t('릴스가 되면 썸네일 장이 생기고, 아니게 되면 없어진다', /function ensureReelCover\(\)\{[\s\S]{0,700}rc\.reelCover = true; rc\.kind = 'image';[\s\S]{0,500}\} else if\(rc\)\{[\s\S]{0,200}picked\.splice\(picked\.indexOf\(rc\), 1\);/.test(UI)
    && /function syncPage\(\)\{\s*ensureReelCover\(\);/.test(UI) && /function syncAll\(\)\{\s*ensureReelCover\(\);/.test(UI));
  t('썸네일 장의 틀 = 먼저 고른 썸네일 틀', /rc\.tpl = \(startTpl && \(startTpl === 'cover' \|\| \(pageDef\(startTpl\) && pageDef\(startTpl\)\.photo\)\)\) \? startTpl : 'cover';/.test(UI));
  t('그림은 둘 중 하나: 영상의 한 장면 · 사진 고르기', /\[\{ key:'frame', label:'영상의 한 장면' \}, \{ key:'photo', label:'사진 고르기' \}\]/.test(UI) && /id="fileCover" accept="image\/\*" hidden/.test(UI));
  t('장면은 캔버스에 찍어 JPEG 파일로 만든다 (다른 사진처럼 올린다)', /c\.getContext\('2d'\)\.drawImage\(v, 0, 0\);/.test(UI) && /rc\.file = new File\(\[b\], 'reel-thumb\.jpg', \{ type:'image\/jpeg' \}\);/.test(UI)
    && /rc\.url = URL\.createObjectURL\(b\); rc\.path = '';/.test(UI));
  t('끄는 동안은 보기만, 손을 떼면 파일로', /r\.addEventListener\('input', function\(\)\{[^}]*grabFrame\(it, Number\(r\.value\), false\); \}\);\s*r\.addEventListener\('change', function\(\)\{ grabFrame\(it, Number\(r\.value\), true\); \}\);/.test(UI));
  t('썸네일 장은 빼거나 옮기지 못한다', /function fixedPage\(p\)\{ if\(p && p\.reelCover\) return true;/.test(UI) && /if\(!it \|\| picked\.length < 2 \|\| it\.reelCover\) return;/.test(UI));
  t('릴스는 판형을 9:16 으로 옮긴다 (영상 한 편을 골랐을 때)', /if\(media === 'video' && has916\(\)\)\{ mode = 'reel'; if\(aspect !== '9:16'\)\{ aspect = '9:16'; drawAspectSegs\(\); \} \}/.test(UI));
  t('굽기: 영상 먼저, 그다음 썸네일을 사진 장으로', /var rr = await renderReq\('video', \[vi\]\);\s*if\(!rr\.ok \|\| ci < 0 \|\| reelMake === 'video'\) return rr;[\s\S]{0,120}var rcv = await renderReq\('image', \[ci\]\);\s*if\(!rcv\.ok\) return rcv;\s*rr\.j\.cover = rcv\.j\.items\[0\];/.test(UI));
  /* 2026-12-10 에 바뀌었다: 썸네일은 커버용 자리(PSD 'PAP 9:16 사진 (릴스) 커버용')로 굽는다 — 본문용 · 커버용을 따로 만들게 해 달라는 요청. */
  t('썸네일은 커버용 자리로 굽는다 (영상은 본문용)', /return \(it && it\.kind === 'video' && isReel\(\)\) \? 'video' : 'image';/.test(UI) && !/body\.layoutMedia = 'video'/.test(UI));
  {
    const a = BL.resolveStudioOpts({ brand: 'pap', aspect: '9:16', media: 'image', layoutMedia: 'video' }), v = BL.resolveStudioOpts({ brand: 'pap', aspect: '9:16', media: 'video' }), i = BL.resolveStudioOpts({ brand: 'pap', aspect: '9:16', media: 'image' });
    const same = (x, y) => ['logoPct', 'padPct', 'scrimPct', 'scrimAlpha'].every((k) => x[k] === y[k]);
    t('서버: 사진을 릴스 자리로 구우면 영상과 같은 자리(사진 본문 자리와 다르다) · 크기는 9:16', same(a, v) && !same(a, i) && a.W * 16 === a.H * 9 && a.W === i.W, JSON.stringify([a.W, a.H, a.logoPct, a.padPct, v.logoPct, v.padPct, i.logoPct, i.padPct]));
  }
  t('영상에도 제목을 얹을지 고른다 (기본은 얹는다)', /var vidText = true;/.test(UI) && /textEnabled: textOn && \(kind !== 'video' \|\| !isReel\(\) \|\| vidText\),/.test(UI)
    && /if\(it\.kind === 'video' && isReel\(\) && !vidText\) return false;/.test(UI) && /\$\('segVidText'\)\.classList\.toggle\('hide', !\(isReel\(\) && textOn\)\);/.test(UI));
  t('내려받기: 썸네일도 같이 받는다', /var outs = r\.cover \? r\.items\.concat\(\[r\.cover\]\) : r\.items;/.test(UI) && /'-thumbnail\.jpg'/.test(UI));
  t('게시: 썸네일 주소를 릴스 표지로 보낸다', /coverUrl: \(rendered\.media === 'video' && rendered\.cover\) \? rendered\.cover\.url : '',/.test(UI));
  t('서버: 표지 주소도 우리 결과물인지 확인한다 · 릴스 표지(cover_url)로 넘긴다', /const coverUrl = body\.coverUrl && isOurOutput\(body\.coverUrl\) \? body\.coverUrl : '';/.test(PUB)
    && /publishReel\(urls\[0\], caption, coverUrl\)/.test(PUB) && /if \(coverUrl\) params\.cover_url = coverUrl;/.test(IGP));
  t('게시 단추는 여전히 사람이 누른다 (자동 경로 없음)', !/btnPub'\)\.click\(\)/.test(UI) && /window\.confirm\(/.test(UI));
}

console.log('\n[30] 분할 배치 — 한 장에 사진 두 장');
{
  /* (패션위크) 타입2.psd 의 '분할 배치 텍스트'. 처음에는 "한 장 = 사진 한 장" 구조라 빼 두었다.
     도메니코 2026-12-10: "넣지않은것도 넣어줄수있어?" — 장에 둘째 사진을 고르는 칸(type: 'photo')을 만들었다. */
  const sharp = require('sharp');
  const PT = require(path.join(ROOT, 'api/_lib/pageTemplates.js'));
  const PS = require(path.join(ROOT, 'api/_lib/pageSheets.js'));
  const RJ = R('api/admin/studio/render.js'), PP = R('api/admin/studio/page-preview.js');
  const def = PT.listTemplates('pap').filter((x) => x.key === 'fwSplit')[0];
  t('틀 표: 사진 칸(아래 사진) 하나 + 글 칸 넷 · 미리보기에 사진이 필요하다', !!def && def.fields.map((f) => f.key + ':' + (f.type || 'text')).join(',') === 'p2:photo,cap:text,capb:line,left:text,right:line' && def.needsPhoto === true && def.photo === true);
  t('창의 치수를 화면에 내려 준다', !!def && JSON.stringify(def.split) === '{"gutter":23,"top":26,"bottom":23,"half":41}' && PT.listTemplates('pap').filter((x) => x.split).length === 1);
  const fr = PS.splitFrames(PS.SHEETS.pap.fwSplit.split, 1080, 1350);
  t('4:5 에서 창 자리 = PSD (Top Box 23,26–1057,634 · Bottom Box 23,716–1057,1327)', fr.top.x === 23 && fr.top.y === 26 && fr.top.w === 1034 && fr.top.h === 608 && fr.bot.y === 716 && fr.bot.h === 611, JSON.stringify(fr));
  const fr9 = PS.splitFrames(PS.SHEETS.pap.fwSplit.split, 1080, 1920);
  t('9:16 에서는 창이 위아래로 늘어난다 (가운데 띠는 그대로 82)', fr9.top.h === 960 - 41 - 26 && fr9.bot.y === 960 + 41 && fr9.bot.y + fr9.bot.h === 1920 - 23, JSON.stringify(fr9));

  const solid = (r, g, b, w, h) => sharp({ create: { width: w || 400, height: h || 500, channels: 3, background: { r, g, b } } }).png().toBuffer();
  const red = await solid(200, 30, 30), blue = await solid(30, 30, 200);
  const px = async (png, W, x, y) => { const { data } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true }); const i = (y * W + x) * 3; return [data[i], data[i + 1], data[i + 2]].join(','); };
  const full = await PT.renderPage({ brand: 'pap', template: 'fwSplit', raw: red, W: 540, H: 675, text: {}, photos: { p2: blue } });
  t('굽기: 밝은 판(244) · 위 창에 이 장의 사진 · 아래 창에 둘째 사진', await px(full, 540, 4, 4) === '244,244,244' && await px(full, 540, 270, 337) === '244,244,244'
    && await px(full, 540, 270, 160) === '200,30,30' && await px(full, 540, 270, 500) === '30,30,200', [await px(full, 540, 4, 4), await px(full, 540, 270, 160), await px(full, 540, 270, 500)].join(' | '));
  const none = await PT.renderPage({ brand: 'pap', template: 'fwSplit', raw: red, W: 540, H: 675, text: {} });
  t('둘째 사진을 안 골랐으면 그 창은 회색으로 비워 둔다 (던지지 않는다)', await px(none, 540, 270, 500) === '207,207,207');
  const ov = await PT.renderOverlay({ brand: 'pap', template: 'fwSplit', W: 540, H: 675, text: { cap: 'Caption' }, base: await solid(200, 30, 30, 517, 304), photos: { p2: blue } });
  const om = await sharp(ov).metadata();
  t('미리보기 덮개: 같은 그림(창 크기로 받은 사진을 그대로 넣는다)', om.width === 540 && om.height === 675 && await px(ov, 540, 270, 160) === '200,30,30' && await px(ov, 540, 270, 500) === '30,30,200' && await px(ov, 540, 4, 4) === '244,244,244');
  {
    /* 가운데 글은 띠 안(634–716)에 든다. 검은 글자라 어두운 화소로 잰다. */
    const png = await PT.renderPage({ brand: 'pap', template: 'fwSplit', raw: await solid(255, 255, 255), W: 1080, H: 1350, text: { cap: 'Texture in Contrast', capb: 'Bottega Veneta' }, photos: { p2: await solid(255, 255, 255) } });
    const { data } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    let l = 1080, tp = 1350, r = -1, bt = -1;
    for (let y = 0; y < 1350; y++) for (let x = 0; x < 1080; x++) { if (data[(y * 1080 + x) * 3] < 90) { if (x < l) l = x; if (x > r) r = x; if (y < tp) tp = y; if (y > bt) bt = y; } }
    t('가운데 글 두 줄 = PSD 3분할 (406,647–675,702 · ±5)', [l, tp, r + 1, bt + 1].every((v, i) => Math.abs(v - [406, 647, 675, 702][i]) <= 5), JSON.stringify([l, tp, r + 1, bt + 1]));
  }
  const cs = (txt) => PS.layoutStack(PS.SHEETS.pap.fwSplit.stacks[0], { cap: txt }, 1080, 1350, 1350)[0];
  t('가운데 글: 한글이면 Pretendard SemiBold 26/32, 아니면 고정폭 대문자', cs('카테리나 키르미지').font === 'ko' && cs('카테리나 키르미지').px === 26 && cs('Katerina').font === 'plexMedium' && cs('Katerina').caps === true);

  console.log('  · 서버');
  t('굽기: 둘째 사진 경로도 우리 업로드 경로만 받는다 · 틀의 사진 칸만', /for \(const f of tpl\.fields\.filter\(\(x\) => x\.type === 'photo'\)\) \{\s*const pth = String\(it\.photos\[f\.key\] \|\| ''\);\s*if \(!pth\) continue;\s*if \(!SAFE_PATH\.test\(pth\)\) \{/.test(RJ)
    && /code: 'bad_path', index: i \+ 1 \}\);\s*\}\s*extra\[f\.key\] = pth;/.test(RJ));
  t('굽기: 둘째 사진을 받아 틀에 넘긴다 · 없으면 다시 올리라고 알린다', /for \(const k of Object\.keys\(pg\.extra \|\| \{\}\)\) photos\[k\] = await downloadSource\(pg\.extra\[k\]\);/.test(RJ) && /adj: pg\.adj, text: pg\.text, style: pg\.style, photos \}\);/.test(RJ));
  t('굽기: 사진 없는 장에도 글을 실어 보낸다 (글 카드가 바탕만 구워지던 것을 고침)', /raw: null, logoRaw, W: opts\.W, H: opts\.H, text: pg\.text, style: pg\.style \}\);/.test(RJ));
  {
    const a = await PT.renderPageFile({ brand: 'pap', template: 'fwQuote', raw: null, W: 216, H: 270, text: { big: 'AAAA', bg: 'black' } }), b = await PT.renderPageFile({ brand: 'pap', template: 'fwQuote', raw: null, W: 216, H: 270, text: { bg: 'black' } });
    t('글 카드: 글이 있으면 그림이 달라진다 (결과물 파일)', a.ext === 'jpg' && !a.buffer.equals(b.buffer));
  }
  t('미리보기: 둘째 사진은 data URL 로, 틀의 사진 칸만, 크기 한도 안에서', /for \(const f of tpl\.fields\.filter\(\(x\) => x\.type === 'photo'\)\) \{\s*const v = body\.photos\[f\.key\];\s*if \(typeof v !== 'string' \|\| v\.length > MAX_PHOTO_CHARS\) continue;/.test(PP)
    && /base, logoRaw, photos,/.test(PP));

  console.log('  · 화면');
  t('사진 칸: 작은 그림 + 고르기 단추', /if\(f\.type === 'photo'\)\{[\s\S]{0,700}pbt\.addEventListener\('click', function\(\)\{ extraTarget = \{ it: it, tpl: it\.tpl, key: f\.key \}; \$\('fileExtra'\)\.click\(\); \}\);/.test(UI) && /id="fileExtra" accept="image\/\*" hidden/.test(UI));
  t('둘째 사진은 장마다 · 틀마다 따로 든다', /function extraOf\(it, key\)\{ return \(it && it\.extra && it\.extra\[it\.tpl \+ ':' \+ key\]\) \|\| null; \}/.test(UI));
  t('올리기: 장의 원본과 둘째 사진을 같이 올린다 (이미 올린 것은 건너뛴다)', /photoFields\(p\)\.forEach\(function\(f\)\{ var e = extraOf\(p, f\.key\); if\(e && e\.file && !e\.path\) todo\.push\(e\); \}\);/.test(UI));
  t('굽기 요청에 둘째 사진의 경로를 싣는다', /if\(e && e\.path\)\{ if\(!o\.photos\) o\.photos = \{\}; o\.photos\[f\.key\] = e\.path; \}/.test(UI));
  t('원본이 지워졌으면 둘째 사진도 다시 올린다', /picked\.forEach\(function\(p\)\{ p\.path = ''; if\(p\.extra\) for\(var ek in p\.extra\) p\.extra\[ek\]\.path = ''; \}\);/.test(UI));
  t('미리보기: 이 장의 사진은 창 크기로 앉혀 보낸다 (서버 splitFrames 와 같은 식)', /var sp = \(pageDef\(it\.tpl\) \|\| \{\}\)\.split;\s*if\(sp\)\{[\s\S]{0,260}c\.height = Math\.max\(1, Math\.round\(PREVIEW_W \* hw \/ 2 - sp\.half \* u\) - ty\);/.test(UI));
  {
    /* 화면의 식과 서버의 식이 같은 창을 내는지 — 미리보기 폭 540, 4:5 · 9:16. */
    const sp = def.split, ok = [[675], [960]].every(([H]) => { const u = 540 / 1080, gg = Math.round(sp.gutter * u), ty = Math.round(sp.top * u); const w = 540 - 2 * gg, h = Math.max(1, Math.round(H / 2 - sp.half * u) - ty); const f = PS.splitFrames(sp, 540, H).top; return f.w === w && f.h === h; });
    t('두 식이 같은 창을 낸다', ok);
  }
}

console.log('\n[31] 여는 화면 — 검은 바탕에 PAP 로고, 2~3초 뒤 설정 화면');
{
  /* 도메니코 2026-12-10: "앱을키면 바로 설정항목으로 들어가지 않고 검정배경에 pap로고가 떴다가 2-3초후에
     설정항목으로 들어가면 좋겠어. 넷플릭스 처음 켤때를 참고해줘". */
  const css = (UI.match(/<style id="splash-css">([\s\S]*?)<\/style>/) || [])[1] || '';
  t('body 맨 앞에 여는 화면이 있다 — 그림은 우리 로고 파일', /<body>\s*<div id="splash" aria-hidden="true"><img src="\/pap-logo-white\.png" alt=""><\/div>/.test(UI)
    && fs.existsSync(path.join(ROOT, 'frontend/pap-logo-white.png')));
  t('검은 바탕 · 화면 전체 · 다른 것보다 위', /#splash\{position:fixed;inset:0;z-index:100;background:#000;/.test(css));
  t('문지기가 body 를 감춰 둔 동안에도 보인다', /#splash\{[^}]*visibility:visible;/.test(css) && /body\{visibility:hidden!important\}/.test(UI));
  /* 2026-12-11 에 바뀌었다 — "어플 들어가면 로고가 떠있고 누르면 파팝하면서 로고가 커지면서 메뉴화면으로 전환".
     그 전에는 2.6초 뒤 저절로 열렸다. 이제 누를 때까지 떠 있고, 누르면 1.4초 안에 넘어간다. */
  t('저절로 열지 않는다 — 누를 때까지 로고가 떠 있다', !/setTimeout\(done, 2950\)/.test(UI) && !/#splash\{[^}]*animation:/.test(css) && /animation:splashIn \.6s ease-out forwards, splashBreath 2\.6s ease-in-out \.6s infinite/.test(css));
  {
    const out = (css.match(/#splash\.go\{[^}]*animation:splashOut ([\d.]+)s ease-out ([\d.]+)s forwards/) || []).slice(1).map(Number), goS = Number((css.match(/animation:splashGo ([\d.]+)s/) || [])[1]);
    const gone = Number((UI.match(/el\.className = 'go'; setTimeout\(done, (\d+)\);/) || [])[1]);
    t('누르면: 로고 ' + goS + '초 · 판은 ' + (out[0] + out[1]).toFixed(2) + '초에 사라지고 ' + gone + 'ms 에 치운다', goS >= 1 && goS <= 1.5 && out.length === 2 && out[0] + out[1] >= goS && out[0] + out[1] <= 1.6 && gone >= (out[0] + out[1]) * 1000 && gone <= 1600);
  }
  t('로고 크기: 처음의 1/3 (20.7vw · 100px 까지)', /#splash img\{width:20\.7vw;max-width:100px;height:auto;/.test(css));
  t('떠오르고 → (누를 때까지) 숨 쉬듯 머물고 → 누르면 통 튀었다 커지며 사라진다', /@keyframes splashIn\{from\{opacity:0;transform:scale\(\.86\)\}to\{opacity:1;transform:scale\(1\)\}\}/.test(css) && /50%\{transform:scale\(1\.05\)/.test(css) && /@keyframes splashGo\{0%\{opacity:1;transform:scale\(1\)\}18%\{opacity:1;transform:scale\(1\.12\)\}[^@]*100%\{opacity:0;transform:scale\(2\.6\)\}\}/.test(css));
  t('끝나면 판이 눌림을 막지 않는다 (감추고, 치운다)', /@keyframes splashOut\{to\{opacity:0;visibility:hidden\}\}/.test(css) && /var done = function\(\)\{ if\(el\.parentNode\) el\.parentNode\.removeChild\(el\); \};/.test(UI));
  t('앱을 켤 때 한 번만 — 새로고침에는 다시 띄우지 않는다', /if\(sessionStorage\.getItem\('pap-edit-splash'\)\) document\.documentElement\.className \+= ' nosplash';\s*else \{\s*sessionStorage\.setItem\('pap-edit-splash', '1'\);/.test(UI)
    && /html\.nosplash #splash\{display:none\}/.test(css));
  t('그리기 전에 판단한다 (머리에서) — 깜박이지 않게', UI.indexOf("sessionStorage.getItem('pap-edit-splash')") < UI.indexOf('<body>') && UI.indexOf("sessionStorage.getItem('pap-edit-splash')") > 0);
  t('움직임 줄이기 설정을 따른다', /@media \(prefers-reduced-motion: reduce\)\{\s*#splash img\{animation:splashShow[\s\S]*#splash\.go img\{animation:splashHide/.test(css));
  t('바깥 자원을 부르지 않는다 (우리 파일 · CSS 뿐)', !/https?:\/\//.test(css) && /<link rel="preload" as="image" href="\/pap-logo-white\.png">/.test(UI));
}

console.log('\n[32] 켤 때 흰 화면 없이 · 여는 소리');
{
  /* 도메니코 2026-12-10: "처음에 흰화면이 뜨는데 그것도 안뜨게 해주고 파팝~ 이런 효과음도 만들아줘". */
  const links = [];
  UI.replace(/<link rel="apple-touch-startup-image" media="screen and \(device-width: (\d+)px\) and \(device-height: (\d+)px\) and \(-webkit-device-pixel-ratio: (\d)\) and \(orientation: portrait\)" href="(\/studio-launch\/launch-(\d+)x(\d+)\.png)">/g,
    (m, dw, dh, r, href, pw, ph) => { links.push({ dw: +dw, dh: +dh, r: +r, href, pw: +pw, ph: +ph }); return m; });
  t('아이폰 시작 화면 그림 13종 (SE 부터 Pro Max 까지)', links.length === 13 && links.some((l) => l.dw === 375 && l.dh === 667) && links.some((l) => l.dw === 440 && l.dh === 956), String(links.length));
  t('그림 크기 = 기기 화면의 실제 화소 (딱 맞아야 아이폰이 쓴다)', links.every((l) => l.pw === l.dw * l.r && l.ph === l.dh * l.r));
  t('파일이 있고, 적힌 크기 그대로이고, 전부 검다', links.every((l) => {
    const f = path.join(ROOT, 'frontend', l.href);
    if (!fs.existsSync(f)) return false;
    const b = fs.readFileSync(f);
    return b.readUInt32BE(16) === l.pw && b.readUInt32BE(20) === l.ph && b.length < 20000;       // 단색이라 몇 KB 다 (출처 표시가 붙어도 10KB 안팎)
  }));
  {
    const sharp = require('sharp');
    const st = await sharp(path.join(ROOT, 'frontend/studio-launch/launch-1170x2532.png')).stats();
    t('시작 화면 그림은 검정이다 (여는 화면이 검은 판에서 시작한다)', st.channels.every((c) => c.max === 0));
  }
  t('스타일을 읽기 전에도 바탕이 검다 (html 에 직접 · color-scheme)', /<html lang="ko" style="background:#000">/.test(UI) && /<meta name="color-scheme" content="dark">/.test(UI));
  {
    const mf = JSON.parse(R('frontend/insta-studio-manifest.json'));
    t('안드로이드 시작 화면 바탕도 어둡다 (manifest)', /^#0a0a0a$|^#000000$/i.test(mf.background_color));
  }

  console.log('  · 여는 소리');
  const wav = fs.readFileSync(path.join(ROOT, 'frontend/pap-edit-open.wav'));
  const ch = wav.readUInt16LE(22), sr = wav.readUInt32LE(24), bits = wav.readUInt16LE(34), dataAt = wav.indexOf(Buffer.from('data')) + 8;
  const n = wav.readUInt32LE(dataAt - 4) / 2, dur = n / sr;                                   // data 덩어리 길이로 센다 (뒤에 다른 덩어리가 붙을 수 있다)
  t('소리 파일: WAV · 모노 16비트 · 1초 남짓 · 100KB 안쪽', wav.toString('ascii', 0, 4) === 'RIFF' && wav.toString('ascii', 8, 12) === 'WAVE' && ch === 1 && bits === 16 && dur > 0.8 && dur < 1.5 && wav.length < 100000, ch + '/' + bits + '/' + dur.toFixed(2) + 's/' + wav.length);
  {
    /* 10ms 씩 잘라 세기를 본다 — 아주 빠른 말소리 '파팝': '파'(0.07~0.14초) · '팝'(0.22~0.32초), 끝은 조용하다. 깨지는 음(최대치)은 없다.
       (도메니코 2026-12-10: "카톡~ 이느낌으로 엄청빠르게 파팝~" · 시안 중 '세번째껄로' = 맑은 말소리 + 유리 종. 종이 사이를 잇기 때문에 사이가 완전히 조용하지는 않다.) */
    const win = Math.round(sr * 0.01), en = [];
    let peak = 0;
    for (let i = 0; i + win <= n; i += win) { let s = 0; for (let k = 0; k < win; k++) { const v = wav.readInt16LE(dataAt + (i + k) * 2) / 32768; s += v * v; if (Math.abs(v) > peak) peak = Math.abs(v); } en.push(Math.sqrt(s / win)); }
    const top = Math.max(...en), at = (a, b) => Math.max(...en.slice(Math.round(a * 100), Math.round(b * 100)));
    t('두 음절이다: 파(0.07~0.14초) · 팝(0.22~0.32초), 사이는 잦아든다 · 팝이 더 크다', at(0.07, 0.14) > top * 0.3 && at(0.22, 0.32) > top * 0.8 && at(0.16, 0.20) < at(0.07, 0.14) * 0.6 && at(0.22, 0.32) > at(0.07, 0.14), [at(0.07, 0.14), at(0.16, 0.20), at(0.22, 0.32)].map((v) => v.toFixed(3)).join(' '));
    t('아주 빠르다 — 말소리는 0.35초 안에 끝나고 뒤는 종의 여운뿐', at(0.40, 0.60) < top * 0.6 && at(0.80, 1.0) < top * 0.3);
    t('처음은 조용히 시작하고 끝은 사그라든다 · 깨지지 않는다', at(0, 0.03) < top * 0.05 && en.slice(-8).every((v) => v < top * 0.05) && peak < 0.95, peak.toFixed(2));
  }
  t('여는 화면이 뜰 때만 튼다 (새로고침에는 안 튼다)', /else \{\s*sessionStorage\.setItem\('pap-edit-splash', '1'\);[\s\S]{0,700}window\.__splashSound = new Audio\('\/pap-edit-open\.wav'\);/.test(UI)
    && /var snd = window\.__splashSound, went = false;/.test(UI) && (UI.match(/__splashSound/g) || []).length === 4);

  console.log('  · 로고를 누르면 파팝 — 소리와 함께 열린다');
  /* 지나온 길: 여는 순간 저절로(아이폰이 막았다) → 한 번 눌러 열기 + TAP 표시 → TAP 과 기다림 삭제 · 첫 건드림에 소리 →
     2026-12-11 "어플 들어가면 로고가 떠있고 누르면 파팝하면서 로고가 커지면서 메뉴화면으로 전환". 누르라는 글자는 없다. */
  const css32 = (UI.match(/<style id="splash-css">([\s\S]*?)<\/style>/) || [])[1] || '';
  t('누르라는 글자(TAP)는 없다 — 로고가 숨 쉬듯 움직여 알린다', !/TAP/.test(css32) && !/textContent = 'TAP'/.test(UI) && /@keyframes splashBreath\{/.test(css32) && /#splash\{[^}]*cursor:pointer/.test(css32));
  t('손가락 · 마우스 · 키보드 어느 것으로든 (touchend · click · keydown)', /el\.addEventListener\('touchend', go\); el\.addEventListener\('click', go\);\s*document\.addEventListener\('keydown', go, \{ once: true \}\);/.test(UI));
  t('소리는 누르는 그 자리에서 부른다 (나중으로 미루면 아이폰이 막는다) · 막혀도 열린다', /var go = function\(\)\{ if\(went\) return; went = true;\s*try \{ var p = snd && snd\.play\(\); if\(p && p\.catch\) p\.catch\(function\(\)\{\}\); \} catch\(_\)\{\}\s*el\.className = 'go'; setTimeout\(done, 1400\); \};/.test(UI));
  t('두 번 눌러도 한 번만 · 저절로 여는 시계나 뒤늦은 소리는 없다', /if\(went\) return; went = true;/.test(UI) && !/giveUp|NotAllowedError'\) EV|var first = function/.test(UI));
  t('기다리는 동안은 누를 수 있는 것으로 알린다 (role · 이름 · 초점)', /el\.removeAttribute\('aria-hidden'\); el\.setAttribute\('role', 'button'\); el\.setAttribute\('aria-label', 'PAP EDIT 열기'\); el\.tabIndex = 0;/.test(UI));
  t('소리도 우리 파일이다', !/new Audio\('https?:/.test(UI));
}

console.log('\n[33] 사진 없이 글자만 — 투명 PNG');
{
  /* 도메니코 2026-12-10: "섬네일 사진없이 글자만 써서 png로 만들수 있게도 해줘" (물어본 답: 바탕 = 투명, 넣을 것 = 사진만 뺀 전부).
     다른 편집 앱에서 영상 · 사진 위에 얹어 쓰는 그림이다. 인스타에는 올리지 않는다. */
  const sharp = require('sharp');
  const PT = require(path.join(ROOT, 'api/_lib/pageTemplates.js'));
  const RJ = R('api/admin/studio/render.js'), PUB = R('api/admin/studio/publish.js');
  const f = await PT.renderBareFile({ brand: 'pap', template: 'news', W: 1080, H: 1350, text: { title: '파팝 매거진', desc: '사진 없이 글자만' }, logoRaw: null });
  const m = await sharp(f.buffer).metadata();
  t('결과물 크기 그대로의 PNG · 투명 채널이 있다', f.ext === 'png' && f.mime === 'image/png' && m.format === 'png' && m.width === 1080 && m.height === 1350 && m.hasAlpha === true);
  const { data } = await sharp(f.buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const A = (x, y) => data[(y * 1080 + x) * 4 + 3];
  let ink = 0, shade = 0;
  for (let y = 700; y < 1350; y += 2) for (let x = 0; x < 1080; x += 2) { const i = (y * 1080 + x) * 4; if (data[i + 3] > 250 && data[i] > 240 && data[i + 1] > 240 && data[i + 2] > 240) ink++; else if (data[i + 3] > 20 && data[i] < 30) shade++; }
  t('사진 자리는 비친다 (위쪽은 완전히 투명)', A(10, 10) === 0 && A(540, 200) === 0, A(10, 10) + ' ' + A(540, 200));
  t('사진만 뺀 전부: 흰 글자와, 글자를 받치는 어두운 막(반투명)이 들어 있다', ink > 500 && shade > 20000 && A(540, 1340) > 40 && A(540, 1340) < 255, ink + ' ' + shade + ' ' + A(540, 1340));
  const blank = await PT.renderBareFile({ brand: 'pap', template: 'news', W: 1080, H: 1350, text: {} });
  t('글을 안 적어도 던지지 않는다', (await sharp(blank.buffer).metadata()).width === 1080);
  const lists = { pap: PT.listTemplates('pap'), pepperit: PT.listTemplates('pepperit') };
  const need = lists.pap.concat(lists.pepperit).filter((x) => x.photo && x.needsPhoto).map((x) => x.key).sort().join(',');
  t('사진이 있어야 그려지는 틀은 표시가 있다 (카드 · 타입2 · 분할 · 아래 글상자)', need === 'box,card,fwSplit,fwType2,grid,grid', need);
  let threw = 0;
  for (const k of ['card', 'fwType2', 'fwSplit', 'fwQuote', 'postit', 'end', 'nope']) { try { await PT.renderBareFile({ brand: 'pap', template: k, W: 540, H: 675, text: {} }); } catch (_) { threw++; } }
  t('그런 틀 · 사진 없는 틀 · 모르는 틀은 거절한다', threw === 7, String(threw));
  {
    /* 사진 없이도 그려지는 틀은 전부 실제로 구워 본다(작게) — 사진을 찾다가 던지는 틀이 없어야 한다. */
    let bad = [];
    for (const brand of ['pap', 'pepperit']) for (const d of lists[brand].filter((x) => x.photo && !x.needsPhoto)) {
      try { const o = await PT.renderBareFile({ brand, template: d.key, W: 270, H: d.aspect === '9:16' ? 480 : 338, text: { title: 'PAP', main: 'PAP', body: 'PAP' } }); if (!(await sharp(o.buffer).metadata()).hasAlpha) bad.push(d.key); }
      catch (e) { bad.push(d.key + ':' + e.message); }
    }
    t('사진 없이도 그려지는 틀은 전부 구워진다', bad.length === 0, bad.join(' | '));
  }

  console.log('  · 굽기 요청');
  t('장에 bare 를 실으면 원본 경로를 요구하지 않는다', /const bare = it\.bare === true;/.test(RJ) && /const needsSource = !bare && \(!tpl \|\| tpl\.photo\);/.test(RJ));
  t('안 되는 것은 굽기 전에 거절한다 — 영상 · 사진만 · 사진이 있어야 그려지는 틀', /if \(bare && \(media !== 'image' \|\| key === 'photo' \|\| \(tpl && \(!tpl\.photo \|\| tpl\.needsPhoto\)\)\)\) \{\s*return res\.status\(400\)\.json\(\{[^}]*code: 'bare_not_supported'/.test(RJ));
  t('틀은 renderBareFile, 표지는 영상에 얹는 덮개와 같은 그림(로고 · 그라디언트 · 제목)', /if \(pg\.tpl\) bareFile = await renderBareFile\(\{ brand: opts\.brand, template: pg\.key, logoRaw, W: opts\.W, H: opts\.H, text: pg\.text, style: pg\.style \}\);\s*else bareFile = \{ buffer: await logoOverlayPng\(logoRaw, scrimFor\(opts, !!opts\.textPng\)\), ext: 'png', mime: 'image\/png' \};/.test(RJ));
  t('PNG 로 올려 둔다 — 이름에 bare 표시 · 응답에도 bare', /out\.push\(\{ \.\.\.\(await putOutput\(bareFile\.buffer, bareFile\.ext, bareFile\.mime, 'bare'\)\), bare: true \}\);\s*continue;/.test(RJ)
    && /const outPath = 'insta-studio\/out\/' \+ Date\.now\(\) \+ '_' \+ \(tag \|\| ''\) \+ Math\.random\(\)\.toString\(36\)\.slice\(2, 10\) \+ '\.' \+ ext;/.test(RJ));
  {
    /* 이름 꼴이 청소(30일)와 게시 막기 양쪽에 맞는지 — 실제 정규식으로 본다. */
    const P = require(path.join(ROOT, 'api/_lib/studioPurge.js'));
    const old = Date.now() - 40 * 86400000, nm = old + '_bare' + 'k3x9a1bq' + '.png';
    t('그 이름은 청소 대상이다 (30일 뒤 지워진다)', P.isExpired({ id: 'x', name: nm }, 30, Date.now()) === true);
    const m = PUB.match(/const isBare = \(u\) => (\/.+\/i?)\.test\(String\(u\)\);/);
    const re = m ? eval(m[1]) : null;
    const base = 'https://abc.supabase.co/storage/v1/object/public/media/insta-studio/out/';
    t('게시는 서버에서도 막는다 — bare 이름만 (축소해서 PNG 가 된 보통 결과물 · JPG · MP4 는 그대로)', !!re && re.test(base + nm) && !re.test(base + old + '_k3x9a1bq.png') && !re.test(base + old + '_k3x9a1bq.jpg') && !re.test(base + old + '_barek3x9.mp4')
      && /if \(urls\.some\(isBare\) \|\| isBare\(coverUrl\)\) \{\s*return res\.status\(400\)\.json\(\{[^}]*code: 'png_not_publishable'/.test(PUB) && PUB.indexOf("code: 'png_not_publishable'") < PUB.indexOf('const caption ='));
  }

  console.log('  · 화면');
  t('원본 칸에 단추가 있다', /<button class="btn ghost bare" id="btnBare" type="button">사진 없이 글자만 · 투명 PNG<\/button>/.test(UI));
  t('누르면 사진 없는 한 장으로 시작한다 — 먼저 고른 썸네일 틀로(안 되는 틀이면 기본 썸네일)', /it\.bare = true; it\.file = null; it\.kind = 'image';/.test(UI) && /it\.tpl = \(startTpl && bareOk\(startTpl\)\) \? startTpl : 'cover';\s*picked\[0\] = it;/.test(UI));
  t('고를 수 있는 틀: 표지 + 사진 없이도 그려지는 틀 (사진만 · 사진이 필요한 틀은 없다)', /if\(it\.bare\) return \[BASE_KINDS\[0\]\]\.concat\(pageDefs\(\)\.filter\(function\(p\)\{ return p\.photo && !p\.needsPhoto; \}\)\);/.test(UI)
    && /function bareOk\(k\)\{ if\(k === 'cover'\) return true; var d = pageDef\(k\); return !!\(d && d\.photo && !d\.needsPhoto\); \}/.test(UI));
  t('위의 썸네일 틀 고르기에서도 안 되는 틀은 막고 알려 준다', /if\(bareMode\(\) && !bareOk\(k\)\)\{ say\('이 틀은 사진이 있어야 그려져요/.test(UI));
  t('굽기 요청에 bare 를 싣는다 (경로 없이)', /if\(p\.bare\) return \{ template: p\.tpl, text: p\.text\[p\.tpl\] \|\| \{\}, style: styOf\(p\), bare: true \};/.test(UI));
  t('미리보기는 투명한 자리를 체크무늬로 보여 준다', /if\(it\.bare\)\{[\s\S]{0,400}g\.fillRect\(cx, cy, q, q\);/.test(UI));
  t('사진 없이 구운 결과물이면 게시 단추를 감춘다 · 내려받기는 .png 로', /var hasPng = !!rendered && rendered\.items\.some\(function\(x\)\{ return !!\(x && x\.bare\); \}\);\s*[\s\S]{0,200}\$\('btnPub'\)\.classList\.toggle\('hide', !rendered \|\| !canPub \|\| noPub\);/.test(UI)
    && /m\.indexOf\('png'\)>=0 \? 'png' : 'jpg'/.test(UI));
  t('한 장짜리다 — 글만 있는 장을 덧붙이는 단추는 뜨지 않는다', /picked\.length < 10 && !bareMode\(\)\)\{/.test(UI));
  t('브랜드를 바꿔 틀이 안 맞게 되면 기본 썸네일로', /if\(p\.bare && !bareOk\(p\.tpl\)\) p\.tpl = 'cover';/.test(UI));
}

console.log('\n[34] 릴스 — 커버용 · 본문용 따로 / 바이럴 틀 / 인스타로 보내기');
{
  /* 도메니코 2026-12-10: "릴스 9:16 본문용과 커버용으로 따로제작할 수 있게 · 릴스 그 바이럴용? 텍스트 위에 붙이는 것도 제작필요 ·
     업로드할때 바로 게시말고 인스타 임시저장으로 만들어주면 좋을듯". 물어본 답: 자리 고르기 + 하나만 굽기 둘 다 · 바이럴은 두 브랜드 모두 ·
     임시저장은 인스타가 받아 주지 않아 「인스타 앱으로 보내기」 단추로. */
  const sharp = require('sharp');
  const PT = require(path.join(ROOT, 'api/_lib/pageTemplates.js'));
  const PS = require(path.join(ROOT, 'api/_lib/pageSheets.js'));
  const VO = require(path.join(ROOT, 'api/_lib/videoOverlay.js'));
  const RJ = R('api/admin/studio/render.js');

  console.log('  · 바이럴 틀 (위아래 검은 띠 + 위 띠에 두 줄 글)');
  const pv = PT.listTemplates('pap').filter((x) => x.key === 'viral')[0], ev = PT.listTemplates('pepperit').filter((x) => x.key === 'viral')[0];
  t('두 브랜드에 다 있다 — 영상에도 얹는 틀(video) · 9:16 · 썸네일 목록에도', !!pv && !!ev && pv.video && ev.video && pv.aspect === '9:16' && pv.thumb && pv.photo && !pv.needsPhoto && pv.short.length <= 4);
  t('영상이 드는 창: 위 띠 526 · 아래 띠 430 (1080 폭 기준, Pepperit PSD 의 띠와 같다)', JSON.stringify(pv.win) === '{"top":526,"bottom":430}' && JSON.stringify(ev.win) === '{"top":526,"bottom":430}'
    && JSON.stringify(PS.SHEETS.pap.viral.shades) === JSON.stringify(PS.SHEETS.pepperit.viral.shades));
  t('영상을 띠 사이의 창에 넣는 틀은 바이럴뿐이다 (다른 틀은 영상 전체 위에 얹는다 — [40])', PT.listTemplates('pap').concat(PT.listTemplates('pepperit')).filter((x) => x.win).map((x) => x.key).join(',') === 'viral,viral' && PT.listTemplates('pap').filter((x) => x.key === 'viral')[0].video === true);
  t('견본 그림이 있다', fs.existsSync(path.join(ROOT, 'frontend/studio-thumbs/pap-viral.jpg')));
  {
    const grey = await sharp({ create: { width: 300, height: 300, channels: 3, background: { r: 120, g: 160, b: 200 } } }).png().toBuffer();
    const png = await PT.renderPage({ brand: 'pap', template: 'viral', raw: grey, W: 540, H: 960, text: { l1: 'PAP VIRAL', l2: '둘째 줄' } });
    const { data } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const px = (x, y) => [data[(y * 540 + x) * 3], data[(y * 540 + x) * 3 + 1], data[(y * 540 + x) * 3 + 2]].join(',');
    let ink = 0; for (let y = 150; y < 250; y++) for (let x = 60; x < 480; x++) if (data[(y * 540 + x) * 3] > 235) ink++;
    t('사진에 구우면: 위아래는 검은 띠, 가운데는 사진, 위 띠에 흰 글자', px(270, 20) === '0,0,0' && px(270, 940) === '0,0,0' && px(270, 480) === '120,160,200' && px(270, 255) === '0,0,0' && px(270, 270) === '120,160,200' && ink > 300, [px(270, 20), px(270, 480), px(270, 255), px(270, 270), ink].join(' | '));
  }

  console.log('  · 영상에 굽기');
  const f0 = VO.buildFilter(VO.resolveOpts({ width: 1080, height: 1920, seconds: 0 }));
  const f1 = VO.buildFilter(VO.resolveOpts({ width: 1080, height: 1920, seconds: 0, window: { x: 0, y: 526, w: 1080, h: 964 } }));
  t('창이 없으면 종전 그대로 (판 전체에 채운다)', f0 === '[0:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920[bg];[1:v]format=rgba[ov];[bg][ov]overlay=0:0[v]', f0);
  t('창이 있으면 영상을 창에 채워 검은 판 위 그 자리에 놓는다', f1 === '[0:v]scale=1080:964:force_original_aspect_ratio=increase,crop=1080:964,pad=1080:1920:0:526:color=black[bg];[1:v]format=rgba[ov];[bg][ov]overlay=0:0[v]', f1);
  t('판 밖으로 나가는 창은 무시한다', VO.buildFilter(VO.resolveOpts({ width: 1080, height: 1920, seconds: 0, window: { x: 0, y: 1500, w: 1080, h: 964 } })) === f0);
  t('영상에는 영상에 얹을 수 있는 틀만 받는다', /if \(media === 'video' && tpl && !videoOk\(tpl\)\) \{/.test(RJ));
  t('덮개는 사진 없이 굽는 그림(띠 · 글자), 창은 짝수 화소로', /if \(pg\.tpl\) \{\s*overlay = \(await renderBareFile\(\{ brand: opts\.brand, template: pg\.key, logoRaw, W: opts\.W, H: opts\.H, text: pg\.text, style: pg\.style \}\)\)\.buffer;/.test(RJ)
    && /const u = opts\.W \/ 1080, even = \(n\) => Math\.round\(n \/ 2\) \* 2;/.test(RJ) && /burnIntro\(raw, overlay, \{ width: opts\.W, height: opts\.H, seconds: 0, window: win, cues \}\)/.test(RJ));
  t('화면: 영상 장에서 바이럴을 고를 수 있다 (릴스는 기본 · 바이럴)', /var vt = pageDefs\(\)\.filter\(function\(p\)\{ return p\.video; \}\);\s*return \(isReel\(\) \? \[\{ key:'cover', label:'기본', short:'영상' \}\] : \[BASE_KINDS\[0\], \{ key:'photo', label:'영상만', short:'영상' \}\]\)\.concat\(vt\);/.test(UI));
  t('화면: 미리보기에서 덮개를 영상 위에 얹고 영상을 창에 넣는다', /<img id="vov" class="vtext hide" alt="">/.test(UI) && /var wt = vwin\.top \/ 1080 \/ hw \* 100, wb = vwin\.bottom \/ 1080 \/ hw \* 100;/.test(UI) && /v\.style\.top = wt \+ '%'; v\.style\.height = \(100 - wt - wb\) \+ '%';/.test(UI));

  console.log('  · 자리 — 커버용 / 본문용');
  t('자리가 둘인 판형(PAP 9:16)에서만 고른다', /function layHas\(\)\{ var L = \(\(brand\(\)\.layouts \|\| \{\}\)\[aspect\]\) \|\| \{\}; return !!\(L\.image && L\.video\); \}/.test(UI));
  t('자동: 릴스의 영상 = 본문용, 그 밖(사진 · 릴스 썸네일 · 묶음 안의 영상) = 커버용', /function layFor\(it\)\{\s*if\(layKind && layHas\(\)\) return layKind;\s*return \(it && it\.kind === 'video' && isReel\(\)\) \? 'video' : 'image';\s*\}/.test(UI));
  t('단추: 자동 · 커버용 · 본문용 — 표지 · 사진만일 때만 보인다', /var it = cur\(\), show = layHas\(\) && !!it && !pageDef\(it\.tpl\);/.test(UI) && /\{ key:'image', label:'커버용' \}, \{ key:'video', label:'본문용' \}\], layKind,/.test(UI));
  t('장을 넘겨 자리가 바뀌면 조절값 · 제목 미리보기를 그 자리로 옮긴다', /if\(layFor\(cur\(\)\) !== layNow\)\{ applyLayout\(\); scheduleTextPreview\(\); \}/.test(UI) && /media: media, layoutMedia: layNow, textEnabled: true,/.test(UI));
  t('굽기: 요청마다 그 장의 자리를 보낸다 — 보고 있던 자리와 다르면 그 자리의 기본값으로', /var lay = layFor\(picked\[idxs\[0\]\]\), o = opts, k0;\s*if\(lay !== layNow\)\{ o = \{\}; for\(k0 in opts\) o\[k0\] = opts\[k0\]; var lv = layVals\(lay\); for\(k0 in lv\) o\[k0\] = lv\[k0\]; \}/.test(UI)
    && /media: kind, layoutMedia: lay, logoVariant: logoVar,/.test(UI) && /logoPct: o\.logoPct, padPct: o\.padPct, padXPct: o\.padXPct,/.test(UI));
  {
    const BL2 = require(path.join(ROOT, 'api/_lib/brandLayout.js'));
    const a = BL2.resolveStudioOpts({ brand: 'pap', aspect: '9:16', media: 'image', layoutMedia: 'video' }), b = BL2.resolveStudioOpts({ brand: 'pap', aspect: '9:16', media: 'image' }), c = BL2.resolveStudioOpts({ brand: 'pap', aspect: '9:16', media: 'video', layoutMedia: 'image' });
    t('서버: 사진에 본문용 자리 · 영상에 커버용 자리를 줄 수 있다', a.logoPct !== b.logoPct && Math.abs(a.logoPct - 13.18) < 0.01 && Math.abs(b.logoPct - 15.92) < 0.01 && Math.abs(c.logoPct - 15.92) < 0.01, [a.logoPct, b.logoPct, c.logoPct].join(' '));
  }

  console.log('  · 릴스에서 하나만 굽기');
  t('단추: 영상 + 썸네일 · 영상만 · 썸네일만', /\{ key:'both', label:'영상 \+ 썸네일' \}, \{ key:'video', label:'영상만 \(본문\)' \}, \{ key:'cover', label:'썸네일만 \(커버\)' \}\], reelMake,/.test(UI) && /var reelMake = 'both';/.test(UI));
  t('안 쓰는 쪽은 올리지 않는다', /if\(isReel\(\) && \(\(reelMake === 'cover' && !p\.reelCover\) \|\| \(reelMake === 'video' && p\.reelCover\)\)\) return;/.test(UI));
  t('썸네일만: 사진 한 번만 굽는다 · 그림이 없으면 알려 준다', /if\(reelMake === 'cover'\)\{\s*if\(ci < 0\) return \{ ok:false, j:\{ message:'썸네일로 쓸 그림이 아직 없어요[^']*' \} \};\s*var only = await renderReq\('image', \[ci\]\);\s*if\(only\.ok\) only\.j\.coverOnly = true;\s*return only;/.test(UI));
  t('영상만: 썸네일을 굽지 않는다', /if\(!rr\.ok \|\| ci < 0 \|\| reelMake === 'video'\) return rr;/.test(UI));
  t('썸네일만 만든 것은 게시 단추를 감춘다 (9:16 그림 한 장은 피드에 못 올린다) · 이름은 -thumbnail', /var noPub = hasPng \|\| !!\(rendered && rendered\.coverOnly\);\s*\$\('btnPub'\)\.classList\.toggle\('hide', !rendered \|\| !canPub \|\| noPub\);/.test(UI)
    && /var name = \(\(r\.cover && it === r\.cover\) \|\| r\.coverOnly\) \? brandKey/.test(UI));

  console.log('  · 저장하고 인스타그램 열기');
  /* 2026-12-11 에 바뀌었다 — 도메니코가 리포스트 앱의 화면 녹화를 보내며: "이런식으로 이미지들이 저장되고 인스타그램 게시창이 뜨게
     해줄수있어? 그럼 내가 직접 거기서 … 이미지들을 선택해서 업로드하는 방식". 그 전에는 공유 창에서 Instagram 을 고르는 「인스타로 보내기」 였다. */
  t('단추가 있다 — 공유 창을 열 수 있는 기기에서, 만든 뒤에만 (투명 PNG 는 빼고)', /<button class="btn hide" id="btnShare" type="button">저장 후 인스타<\/button>/.test(UI) && /\$\('btnShare'\)\.classList\.toggle\('hide', !rendered \|\| hasPng \|\| !navigator\.share\);/.test(UI));
  {
    const m = UI.match(/\$\('btnShare'\)\.addEventListener\('click', async function\(\)\{([\s\S]*?)\n\}\);/);
    const body = m ? m[1] : '';
    t('① 만든 파일을 공유 창으로 넘겨 사진 앱에 저장하게 한다', /await navigator\.share\(\{ files: files \}\);/.test(body) && /을 눌러 사진 앱에 넣으세요/.test(body));
    t('② 저장이 끝나면 인스타그램을 여는 자리를 띄운다', /\$\('igGo'\)\.classList\.remove\('hide'\);/.test(body) && body.indexOf("$('igGo').classList.remove('hide')") > body.indexOf('navigator.share('));
    t('우리가 대신 올리지 않는다 — 게시 API 를 부르지 않는다', !!body && !/\/api\//.test(body) && !/publish/.test(body));
    t('공유 창을 닫으면 조용히(인스타그램 자리도 안 띄운다) · 준비 중이었으면 한 번 더 누르라고 알린다', /if\(e && e\.name === 'AbortError'\)\{ say\('', ''\); return; \}/.test(body) && /e\.name === 'NotAllowedError' && !wasReady/.test(body));
    t('공유 창을 못 여는 기기에서는 파일로 내려받고 이어 간다', /\} else \{ saveAsFiles\(files\); \}/.test(body));
  }
  /* 주소는 instagram://share — 도메니코가 아이폰에서 여섯 개를 눌러 보고 "3번" 이라고 알려 준 것(새 게시물 화면이 열린다). */
  t('인스타그램 여는 단추는 새 게시물 화면의 주소(instagram://share)로 가는 고리다', /<a class="btn primary wide" id="btnIgOpen" href="instagram:\/\/share">인스타그램 새 게시물 열기<\/a>/.test(UI));
  t('공유 창에서 저장을 마쳤을 때만 저절로 연다 (파일로 내려받은 경우 · 닫은 경우는 열지 않는다)', /try \{ await navigator\.share\(\{ files: files \}\); shared = true; \}/.test(UI) && /if\(shared\) setTimeout\(function\(\)\{ try \{ \$\('btnIgOpen'\)\.click\(\); \} catch\(_\)\{\} \}, 450\);/.test(UI));
  t('설정을 바꾸거나 만든 것이 없어지면 그 자리도 거둔다', /\$\('btnDown'\)\.classList\.add\('hide'\); \$\('btnShare'\)\.classList\.add\('hide'\); \$\('igGo'\)\.classList\.add\('hide'\);/.test(UI) && /if\(!rendered\) \$\('igGo'\)\.classList\.add\('hide'\);/.test(UI));
  t('시험 자리는 지웠다 (주소가 정해졌다)', !/btnIgTest|igTest/.test(UI) && (UI.match(/href="instagram:\/\//g) || []).length === 1);
}

console.log('\n[35] 들어오자마자 — 이미지형 / 릴스형');
{
  /* 도메니코 2026-12-11 (첫 화면 사진을 보내며): "들어가자마자 있는 흰로고는뭐야? 굳이 있어야하나? 그리고 내생각엔 들어가자 마자
     릴스형이랑 이미지형중에 선택하게 해야할것같아". */
  t('맨 위에 「무엇을 만들까요?」 — 브랜드보다 먼저', /<section id="secMode">\s*<p class="lbl">무엇을 만들까요\?<\/p>\s*<div class="seg modes" id="segMode"><\/div>\s*<\/section>\s*<section>\s*<p class="lbl">브랜드<\/p>/.test(UI));
  t('두 가지: 이미지형(피드 사진 · 묶음) · 릴스형(세로 9:16 · 영상)', /\[\{ key:'image', label:'이미지형', sub:'피드 사진 · 묶음' \}, \{ key:'reel', label:'릴스형', sub:'세로 9:16 · 영상' \}\]/.test(UI));
  /* 2026-12-11 같은 날 바뀌었다: "앱 접속하면, 이미지형 - PAP가 기본으로 선택되어있게해줘" — 처음에는 안 골라 둔 채였다. */
  t('켜면 이미지형 · PAP 이 골라져 있다 (지난번 것을 기억해 두지는 않는다)', /var mode = 'image';/.test(UI) && require(path.join(ROOT, 'api/_lib/brandLayout.js')).DEFAULT_BRAND === 'pap' && /brandKey = CFG\.defaultBrand;/.test(UI) && !/localStorage\.setItem\([^)]*mode/.test(UI));
  t('고르기 전에는 썸네일 목록 · 판형 · 원본을 감춘다', /var wait = !mode \|\| \(!startTpl && !picked\.length\);\s*\$\('secStart'\)\.classList\.toggle\('hide', !mode\);/.test(UI));
  {
    /* 화면의 thumbDefs 를 꺼내 서버의 틀 표로 돌려 본다. */
    const PT = require(path.join(ROOT, 'api/_lib/pageTemplates.js'));
    const m = UI.match(/function thumbDefs\(\)\{[\s\S]*?\n\}/);
    const run = (brand, mode) => new Function('pages', 'mode', 'function pageDefs(){ return pages; }\n' + m[0] + '\nreturn thumbDefs().map(function(d){ return d.key; }).join(",");')(PT.listTemplates(brand), mode);
    t('릴스형: 기본 썸네일 + 세로로 잰 틀만 (PAP 후킹 · 스트릿 · 바이럴 / Pepperit 검은 띠)', !!m && run('pap', 'reel') === 'cover,hook,street,viral' && run('pepperit', 'reel') === 'cover,viral', m ? run('pap', 'reel') + ' / ' + run('pepperit', 'reel') : '');
    t('이미지형: 피드용 틀만 — 세로로 잰 틀은 없다', !!m && run('pap', 'image') === 'cover,archive,card,news,culture,backstage,runway,top5,issue,fwType2,fwBreaking,ivCover' && run('pepperit', 'image') === 'cover', m ? run('pap', 'image') : '');
    t('두 목록을 합치면 빠지는 틀이 없다', !!m && run('pap', '').split(',').every((k) => (run('pap', 'reel') + ',' + run('pap', 'image')).split(',').indexOf(k) >= 0));
  }
  t('릴스형을 고르면 판형이 9:16 으로, 이미지형으로 돌아오면 브랜드의 피드 판형으로', /if\(k === 'reel'\)\{ if\(has916\(\)\) aspect = '9:16'; \}\s*else if\(aspect === '9:16'\) aspect = brand\(\)\.defaultAspect \|\| CFG\.defaultAspect;/.test(UI));
  t('이미지형의 판형에는 9:16 이 없다 · 릴스형은 판형 칸을 감춘다(9:16 고정)', /CFG\.aspects\.filter\(function\(a\)\{ return mode !== 'image' \|\| a\.key !== '9:16'; \}\)/.test(UI) && /\$\('secAspect'\)\.classList\.toggle\('hide', wait \|\| \(mode === 'reel' && aspect === '9:16'\)\);/.test(UI));
  t('브랜드를 바꿔도 릴스형은 9:16 그대로', /if\(b\.defaultAspect\) aspect = b\.defaultAspect;\s*if\(mode === 'reel' && has916\(\)\) aspect = '9:16';/.test(UI));
  t('이미지형에서 영상 한 편만 고르면 릴스형으로 옮긴다', /if\(media === 'video' && has916\(\)\)\{ mode = 'reel'; if\(aspect !== '9:16'\)\{ aspect = '9:16'; drawAspectSegs\(\); \} \}/.test(UI));
  t('종류를 바꾸면 만든 결과물을 버리고 다시 그린다', /mode = k; startOpen = false;[\s\S]{0,220}applyLayout\(\); invalidate\(\); syncAll\(\);/.test(UI) && /drawMode\(\); drawBrandSegs\(\);/.test(UI) && /drawMode\(\); drawStart\(\); drawPage\(\);/.test(UI));
  /* 도메니코 2026-12-11: "게시는 일단 에디터들이 전부직접할거라 페퍼릿옆에 게시 직접은 빼줘두돼". */
  t("브랜드 단추에는 이름만 — '· 게시 직접' 은 붙이지 않는다", /return \{ key:b\.key, label:b\.label \};/.test(UI) && !/' · 게시 직접'/.test(UI));
  console.log('  · 로고 고르기');
  t('로고가 한 가지뿐인 브랜드(PAP)는 로고 단추를 감춘다', /\$\('segLogoVar'\)\.classList\.toggle\('hide', vars\.length < 2\);/.test(UI));
  {
    const BL3 = require(path.join(ROOT, 'api/_lib/brandLayout.js'));
    const n = {}; for (const b of BL3.listBrands()) n[b.key] = b.logoVariants.length;
    /* Pepperit 의 흰 로고는 2026-12-11 에 뺐다("페퍼릿은 흰로고는 사용하지 않으므로 삭제해줘") — 이제 두 브랜드 다 로고 단추가 없다. */
    t('PAP 은 흰 로고, Pepperit 은 핑크 로고 한 가지씩이다', n.pap === 1 && n.pepperit === 1 && BL3.listBrands().filter((b) => b.key === 'pepperit')[0].logoVariants[0].key === 'pink', JSON.stringify(n));
    t("Pepperit 에 'white' 를 보내와도 핑크로 굽는다", /pepperit-mark-pink\.png$/.test(BL3.logoUrl('pepperit', 'white')) && /pepperit-mark-pink\.png$/.test(BL3.resolveStudioOpts({ brand: 'pepperit', logoVariant: 'white' }).logoUrl));
  }
}

console.log('\n[36] 릴스 커버용의 그라디언트 — 실제 커버 그림 기준');
{
  /* 도메니코 2026-12-11: 실제로 쓰는 커버 그림(투명 PNG)을 보내며 "그라데이션은 이것 기준으로 해줘".
     그 그림의 그림자는 검정 38.5% 다(본문용은 70%). 폴더의 '(릴스) 커버용.psd' 에는 70% 로 저장돼 있다 — 내보낼 때 옅게 한 값이 기준이다.
     아래 숫자는 그 그림에서 글자 · 로고를 뺀 행 평균 알파(높이 1920 중 y 자리). */
  const sharp = require('sharp');
  const BL4 = require(path.join(ROOT, 'api/_lib/brandLayout.js')), IC4 = require(path.join(ROOT, 'api/_lib/instaComposite.js'));
  const cov = BL4.resolveStudioOpts({ brand: 'pap', aspect: '9:16', media: 'image', logoEnabled: false });
  const bod = BL4.resolveStudioOpts({ brand: 'pap', aspect: '9:16', media: 'video', logoEnabled: false });
  t('커버용은 38.5%, 본문용은 70% — 커버 그림의 그림자는 위에서 27%(519/1920)부터, 본문용은 28%(541)부터', cov.scrimAlpha === 38.5 && bod.scrimAlpha === 70 && cov.scrimPct === 73 && bod.scrimPct === 71.8, [cov.scrimAlpha, bod.scrimAlpha, cov.scrimPct].join(' '));
  const { data, info } = await sharp(await IC4.logoOverlayPng(null, cov)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const at = (y) => { const yy = Math.round(info.height * y / 1920); let sum = 0, n = 0; for (let x = 0; x < info.width; x += 8) { sum += data[(yy * info.width + x) * 4 + 3]; n++; } return sum / n / 255; };   // 행 평균
  const PTS = [[560, 0.008], [620, 0.020], [700, 0.046], [800, 0.097], [900, 0.165], [1000, 0.243], [1100, 0.305], [1200, 0.345], [1300, 0.370], [1420, 0.384], [1600, 0.385], [1900, 0.384]];
  let worst = 0, where = '';
  for (const [y, want] of PTS) { const d = Math.abs(at(y) - want); if (d > worst) { worst = d; where = 'y' + y + ' → ' + at(y).toFixed(3) + ' (그림 ' + want + ')'; } }
  t('커버용 그림자가 보내 준 커버 그림의 행 평균과 ±0.02 안이다', worst <= 0.02, '최대 차이 ' + worst.toFixed(4) + ' @ ' + where);
  t('위쪽 28% 는 비어 있다', at(300) === 0 && at(500) === 0);
  t('묶음 안의 영상에 커버용 자리를 주면 그림자도 커버용이다 (자리가 정한다)', BL4.resolveStudioOpts({ brand: 'pap', aspect: '9:16', media: 'video', layoutMedia: 'image' }).scrimAlpha === 38.5);
  t('사람이 보낸 세기는 그대로 존중한다', BL4.resolveStudioOpts({ brand: 'pap', aspect: '9:16', media: 'image', scrimAlpha: 70 }).scrimAlpha === 70);
  t('화면: 세기 조절이 0.5 단위다 (38.5 를 그대로 보여 준다)', /<input type="range" id="rScrimA" min="0" max="100" step="0\.5">/.test(UI));
  t('피드(4:5)의 그라디언트는 그대로다', BL4.resolveStudioOpts({ brand: 'pap', aspect: '4:5', media: 'image' }).scrimAlpha === BL4.listBrands().filter((b) => b.key === 'pap')[0].defaults.scrimAlpha);
}

console.log('\n[37] 릴스 그림자의 모양 — 가운데가 가장자리보다 옅다');
{
  /* 도메니코 2026-12-11: "그것까지 똑같이 만들어줘". 이 그림자는 가로로 고른 띠가 아니다 — 같은 높이에서 가운데가 가장자리보다 옅은
     둥근 모양이다. 커버용은 보내 준 커버 그림에서(글자 · 로고 자리를 메워), 본문용은 PSD 의 '그림자' 레이어에서 모양을 떠 두었다.
     아래 숫자는 그 두 그림의 알파(0~255)를 1080×1920 자리에서 읽은 것이다: [x, y, 알파]. */
  const sharp = require('sharp');
  const BL5 = require(path.join(ROOT, 'api/_lib/brandLayout.js')), IC5 = require(path.join(ROOT, 'api/_lib/instaComposite.js'));
  const REF = {
    image: [[8, 700, 21], [540, 700, 4], [8, 800, 38], [540, 800, 14], [1000, 800, 37], [8, 900, 59], [540, 900, 30], [8, 1000, 79], [540, 1000, 50], [1000, 1000, 77], [8, 1300, 98], [540, 1300, 89], [540, 1420, 98], [8, 1900, 98], [540, 300, 0], [8, 500, 0]],
    video: [[8, 700, 33], [540, 700, 6], [8, 800, 65], [540, 800, 20], [1000, 800, 58], [8, 900, 102], [540, 900, 47], [8, 1000, 139], [540, 1000, 83], [1000, 1000, 131], [8, 1300, 179], [540, 1300, 160], [540, 1420, 178], [8, 1900, 179], [540, 300, 0], [8, 500, 0]],
  };
  for (const lay of ['image', 'video']) {
    const name = lay === 'image' ? '커버용' : '본문용';
    const o = BL5.resolveStudioOpts({ brand: 'pap', aspect: '9:16', media: 'image', layoutMedia: lay, logoEnabled: false });
    t(name + ': 자리가 그림자의 모양을 정한다 (' + o.scrimShape + ')', o.scrimShape === (lay === 'image' ? 'pap-reel-shade-cover' : 'pap-reel-shade-body'));
    const srv = path.join(ROOT, 'api/_assets/shade', o.scrimShape + '.png'), web = path.join(ROOT, 'frontend/studio-shade', o.scrimShape + '.png');
    t(name + ': 모양 그림이 서버와 화면 양쪽에 있고 같은 파일이다', fs.existsSync(srv) && fs.existsSync(web) && fs.readFileSync(srv).equals(fs.readFileSync(web)));
    const ov = await IC5.logoOverlayPng(null, o);
    const { data } = await sharp(ov).resize(1080, 1920).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const a = (x, y) => data[(y * 1080 + x) * 4 + 3];
    let worst = 0, where = '';
    for (const [x, y, want] of REF[lay]) { const d = Math.abs(a(x, y) - want); if (d > worst) { worst = d; where = '(' + x + ',' + y + ') → ' + a(x, y) + ' (그림 ' + want + ')'; } }
    t(name + ': 가장자리 · 가운데 열여섯 곳이 그림과 ±4/255 안이다', worst <= 4, '최대 차이 ' + worst + ' @ ' + where);
    t(name + ': 같은 높이에서 가운데가 가장자리보다 옅다 · 맨 아래는 고르다', a(540, 900) < a(8, 900) - 20 && a(540, 1000) < a(1000, 1000) - 15 && Math.abs(a(540, 1850) - a(8, 1850)) <= 1, [a(8, 900), a(540, 900), a(8, 1850), a(540, 1850)].join(' '));
    const half = BL5.resolveStudioOpts({ brand: 'pap', aspect: '9:16', media: 'image', layoutMedia: lay, logoEnabled: false, scrimAlpha: o.scrimAlpha / 2 });
    const hv = await sharp(await IC5.logoOverlayPng(null, half)).resize(1080, 1920).ensureAlpha().raw().toBuffer();
    t(name + ': 세기를 절반으로 보내면 모양은 그대로 절반이 된다', Math.abs(hv[(1850 * 1080 + 540) * 4 + 3] - a(540, 1850) / 2) <= 1.5 && Math.abs(hv[(900 * 1080 + 8) * 4 + 3] - a(8, 900) / 2) <= 1.5);
  }
  {
    /* 모양 그림을 못 읽으면 고른 띠로 그린다 — 굽기를 멈추지 않는다. */
    const o = { ...BL5.resolveStudioOpts({ brand: 'pap', aspect: '9:16', media: 'image', logoEnabled: false }), scrimShape: 'no-such-shape' };
    const oldErr = console.error; console.error = () => {};
    let png = null; try { png = await IC5.logoOverlayPng(null, o); } catch (_) { /* 아래에서 잡는다 */ } finally { console.error = oldErr; }
    const st = png ? await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true }) : null;
    const yy = st ? Math.round(st.info.height * 0.6) : 0;
    t('모양 그림이 없으면 고른 띠로 그린다 (던지지 않는다)', !!st && st.data[(yy * st.info.width + 5) * 4 + 3] === st.data[(yy * st.info.width + Math.round(st.info.width / 2)) * 4 + 3] && st.data[(yy * st.info.width + 5) * 4 + 3] > 20);
  }
  t('모양은 서버가 정한다 — 화면이 보낸 이름은 받지 않는다', BL5.resolveStudioOpts({ brand: 'pap', aspect: '4:5', scrimShape: 'pap-reel-shade-cover' }).scrimShape === '' && /scrimShape: \(typeof ov\.scrimShape === 'string' && \/\^\[a-z0-9-\]\+\$\/\.test\(ov\.scrimShape\)\) \? ov\.scrimShape : '',/.test(R('api/_lib/brandLayout.js')));
  t('피드와 Pepperit 의 그림자는 고른 띠 그대로다', BL5.resolveStudioOpts({ brand: 'pap', aspect: '4:5' }).scrimShape === '' && BL5.resolveStudioOpts({ brand: 'pepperit', aspect: '9:16' }).scrimShape === '');
  {
    /* 글자 모양이 아니라 뜻으로 본다 — 배포 환경의 vercel.json 은 줄바꿈 · 띄어쓰기가 다를 수 있다(2026-12-11 에 정규식으로 봤다가 배포에서만 떨어졌다). */
    const fn = (JSON.parse(R('vercel.json')).functions || {})['api/admin/studio/render.js'] || {};
    t('굽기 함수에 모양 그림이 실려 간다 (vercel.json includeFiles)', fn.includeFiles === 'api/_assets/**', String(fn.includeFiles));
  }
  console.log('  · 화면');
  t('화면도 같은 그림을 띠 자리에 늘려 얹고 세기를 곱한다', /var si = shadeImg\(o\.scrimShape\);\s*if\(si\)\{\s*g\.save\(\); g\.globalAlpha = Math\.max\(0, Math\.min\(1, o\.scrimAlpha \/ 100\)\);\s*g\.drawImage\(si, 0, H-band, W, band\);/.test(UI) && /function shadeUrl\(name\)\{ return '\/studio-shade\/' \+ name \+ '\.png'; \}/.test(UI));
  t('그림이 오기 전에는 고른 띠로 그렸다가, 오면 다시 그린다', /s\.img\.onload = function\(\)\{ s\.ok = true; paint\(\); \};/.test(UI) && /return s\.ok \? s\.img : null;/.test(UI));
  t('영상 미리보기의 그림자도 같은 그림이다', /sc\.style\.background = 'url\(' \+ shadeUrl\(opts\.scrimShape\) \+ '\) center \/ 100% 100% no-repeat';\s*sc\.style\.opacity = String\(Math\.max\(0, Math\.min\(1, opts\.scrimAlpha \/ 100\)\)\);/.test(UI));
  t('자리를 옮기면 모양도 따라 옮긴다 (layVals)', /scrimShape: typeof ov\.scrimShape === 'string' \? ov\.scrimShape : '' \};/.test(UI));
}

console.log('\n[38] 글 꾸미기 — 크기 · 색 · 정렬 · 글꼴 · 강조 · 자리 · 그림자');
{
  /* 도메니코 2026-12-14: "캐러셀 기사를 만들떄 사진 확대나 옮기는건 가능한데 글자는 확대나 축소 색깔지정 위치지정 좌정렬 우정렬
     텍스트 지정 그림자 지정이 안되고 고정되어있음. 이런 기능을 더 넣어서 기본적으로 매거진의 아이덴티티를 베이스로 하지만
     자유롭고 창의적이게". 틀의 조판 위에 칸마다 얹는 덮어쓰기다 — 여기서 지키는 것:
       ① 안 건드리면 그림이 그대로다(같은 바이트)   ② 값은 서버가 거른다(범위 · 아는 글꼴 · #rrggbb)
       ③ 값마다 실제로 그림이 달라진다               ④ 미리보기와 굽기가 같은 값을 같은 코드로 그린다
     픽셀 수를 "내 맥에서 몇 개" 로 못 박지 않는다 — 자리(칸이 차지한 상자)와 색이 있느냐로 본다. */
  const sharp = require('sharp');
  const TL6 = require(path.join(ROOT, 'api/_lib/textLayer.js')), PT6 = require(path.join(ROOT, 'api/_lib/pageTemplates.js')), BL6 = require(path.join(ROOT, 'api/_lib/brandLayout.js'));
  const W6 = 540, H6 = 675;
  const ov = async (brand, template, text, style) => { const boxes = {}; const png = await PT6.renderOverlay({ brand, template, W: W6, H: H6, text, style, boxes, photos: {} }); return { png, boxes }; };
  const countColor = async (png, rgb, box) => {
    const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    let n = 0;
    const x0 = Math.max(0, Math.floor(box ? box.x - 4 : 0)), x1 = Math.min(info.width, Math.ceil(box ? box.x + box.w + 4 : info.width));
    const y0 = Math.max(0, Math.floor(box ? box.y - 4 : 0)), y1 = Math.min(info.height, Math.ceil(box ? box.y + box.h + 4 : info.height));
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * info.width + x) * 4; if (data[i + 3] > 200 && Math.abs(data[i] - rgb[0]) < 24 && Math.abs(data[i + 1] - rgb[1]) < 24 && Math.abs(data[i + 2] - rgb[2]) < 24) n++; }
    return n;
  };

  console.log('  · 값 거르기');
  {
    const c = TL6.cleanStyle({ title: { s: 9999, al: 'justify', col: 'red', sh: 'maybe', font: 'comic', dx: 99999, dy: -99999, em: '파리', junk: 1 },
      body: { s: 10, al: 'right', col: '#12AB34', sh: 'off', font: 'mono', dx: 12.5, em: 'a, b', emCol: '#ff0000', emB: true },
      same: { s: 100 }, 'bad key!': { s: 150 }, arr: 7 });
    t('크기 40~300 · 옮김은 판 안으로 자른다', c.title.s === 300 && c.title.dx === 1080 && c.title.dy === -1920 && c.body.s === 40, JSON.stringify(c));
    t('모르는 정렬 · 색 · 그림자 · 글꼴 · 다른 값은 버린다', !('al' in c.title) && !('col' in c.title) && !('sh' in c.title) && !('font' in c.title) && !('junk' in c.title));
    t('강조할 말은 색이나 굵게가 있어야 남는다', !('em' in c.title) && c.body.em === 'a, b' && c.body.emCol === '#ff0000' && c.body.emB === true);
    t('아는 값은 그대로(색은 소문자로)', c.body.al === 'right' && c.body.col === '#12ab34' && c.body.sh === 'off' && c.body.font === 'mono' && c.body.dx === 12.5);
    t('안 바꾼 칸 · 이상한 칸 이름은 통째로 빠진다', !('same' in c) && !('bad key!' in c) && !('arr' in c) && Object.keys(TL6.cleanStyle(null)).length === 0 && Object.keys(TL6.cleanStyle('x')).length === 0);
  }
  {
    const keys = Object.keys(TL6.FONT_OPTS);
    const bad = keys.filter((k) => { const f = TL6.FONT_OPTS[k]; return !TL6.FONT_FILES[f.font] || (f.fallback && !TL6.FONT_FILES[f.fallback]) || !f.label; });
    t('고를 수 있는 글꼴은 전부 우리가 싣고 있는 것이다 (' + keys.length + '개)', keys.length >= 10 && bad.length === 0, bad.join(','));
    let loaded = 0; keys.forEach((k) => { try { if (TL6.loadFont(TL6.FONT_OPTS[k].font)) loaded++; } catch (_) { /* 아래에서 센다 */ } });
    t('그 글꼴 파일이 전부 열린다', loaded === keys.length, loaded + '/' + keys.length);
    const m = /var STY_FONTS = \[([\s\S]*?)\];/.exec(UI);
    const ui = m ? (m[1].match(/\['([A-Za-z]+)'/g) || []).map((x) => x.slice(2, -1)) : [];
    t('화면의 글꼴 목록이 서버와 같다 (이름 · 순서)', ui.join(',') === keys.join(','), ui.join(',') + ' / ' + keys.join(','));
  }

  console.log('  · 안 건드리면 그대로');
  {
    const text = { title: 'What to look forward to in\nParis this week', body: '이번 주 파리에서 기대할 것들. 둘째 문장입니다.', sub: 'English body text here.' };
    const a = await ov('pap', 'long', text, undefined), b = await ov('pap', 'long', text, {}), c = await ov('pap', 'long', text, { title: { s: 100 }, zzz: { s: 150 } });
    const plain = await PT6.renderOverlay({ brand: 'pap', template: 'long', W: W6, H: H6, text, photos: {} });
    t('꾸미기가 없거나 비었거나 기본값뿐이면 같은 그림이다 (긴 글)', a.png.equals(b.png) && a.png.equals(c.png) && a.png.equals(plain));
    const tn = { title: '나나 자택에 흉기 강도 침입', desc: '사건을 두세 줄로 풀어 적어 주세요' };
    const n1 = await PT6.renderOverlay({ brand: 'pap', template: 'news', W: W6, H: H6, text: tn, photos: {} }), n2 = await ov('pap', 'news', tn, { title: { s: 100 }, nope: { col: '#ff0000' } });
    t('표 틀도 같다 (시사 썸네일) — 없는 칸의 꾸미기는 아무 일도 하지 않는다', n1.equals(n2.png));
    const o1 = BL6.resolveStudioOpts({ brand: 'pap', aspect: '4:5', textEnabled: true, text: { ko: '제니가 파리에서 보낸 하루', en: 'A day with Jennie' } });
    const o2 = BL6.resolveStudioOpts({ brand: 'pap', aspect: '4:5', textEnabled: true, text: { ko: '제니가 파리에서 보낸 하루', en: 'A day with Jennie' }, textStyle: { ko: { s: 100 }, zz: { s: 200 } } });
    t('표지 제목도 같다', JSON.stringify(o1.text.blocks) === JSON.stringify(o2.text.blocks));
    t('칸이 차지한 자리를 내려 준다 (미리보기에서 끌 때 쓴다)', ['title', 'body', 'sub'].every((k) => a.boxes[k] && a.boxes[k].w > 10 && a.boxes[k].h > 5) && a.boxes.title.y < a.boxes.body.y && a.boxes.body.y < a.boxes.sub.y, JSON.stringify(a.boxes));
  }

  console.log('  · 값마다 그림이 달라진다 (긴 글 · 손으로 짠 틀)');
  {
    const text = { title: 'Paris this week', body: '이번 주 파리에서 기대할 것들', sub: 'English body' };
    const base = await ov('pap', 'long', text);
    const big = await ov('pap', 'long', text, { title: { s: 200 } });
    t('크기 200% — 글자 키와 폭이 두 배쯤', big.boxes.title.h / base.boxes.title.h > 1.8 && big.boxes.title.h / base.boxes.title.h < 2.2 && big.boxes.title.w / base.boxes.title.w > 1.8, JSON.stringify([base.boxes.title, big.boxes.title]));
    const small = await ov('pap', 'long', text, { body: { s: 50 } });
    t('크기 50% — 절반쯤', small.boxes.body.w / base.boxes.body.w > 0.4 && small.boxes.body.w / base.boxes.body.w < 0.6);
    const mv = await ov('pap', 'long', text, { body: { dx: 100, dy: -60 } });
    t('옮김 — 1080 폭 기준 px 만큼 그 칸만 옮겨진다', Math.abs(mv.boxes.body.x - base.boxes.body.x - 50) < 0.6 && Math.abs(mv.boxes.body.y - base.boxes.body.y + 30) < 0.6 && Math.abs(mv.boxes.title.x - base.boxes.title.x) < 0.01 && Math.abs(mv.boxes.body.w - base.boxes.body.w) < 0.01, JSON.stringify([base.boxes.body, mv.boxes.body]));
    const right = await ov('pap', 'long', text, { title: { al: 'right' } }), center = await ov('pap', 'long', text, { title: { al: 'center' } });
    const edge = (PT6.LONG.titleX + PT6.LONG.maxW) * W6 / 1080, mid = (PT6.LONG.titleX + PT6.LONG.maxW / 2) * W6 / 1080;
    t('오른쪽 정렬 — 글상자의 오른쪽 끝에 붙는다', Math.abs(right.boxes.title.x + right.boxes.title.w - edge) < 2 && right.boxes.title.x > base.boxes.title.x + 50, JSON.stringify([right.boxes.title, edge]));
    t('가운데 정렬 — 글상자의 가운데에 온다', Math.abs(center.boxes.title.x + center.boxes.title.w / 2 - mid) < 2);
    const col = await ov('pap', 'long', text, { title: { col: '#12ab34' } });
    t('색 — 그 칸에만 그 색 글자가 생긴다', (await countColor(col.png, [0x12, 0xab, 0x34], col.boxes.title)) > 40 && (await countColor(base.png, [0x12, 0xab, 0x34])) === 0 && (await countColor(col.png, [0x12, 0xab, 0x34], col.boxes.body)) === 0);
    const mono = await ov('pap', 'long', text, { title: { font: 'mono' } });
    t('글꼴 — 폭이 달라진다 (모노)', Math.abs(mono.boxes.title.w - base.boxes.title.w) > 8, JSON.stringify([base.boxes.title.w, mono.boxes.title.w]));
    const em = await ov('pap', 'long', text, { body: { em: '파리', emCol: '#ff2d55' } });
    const nEm = await countColor(em.png, [0xff, 0x2d, 0x55], em.boxes.body);
    t('강조 색 — 적은 말만 그 색이다', nEm > 20 && nEm < (await countColor(base.png, [255, 255, 255], base.boxes.body)) && (await countColor(em.png, [0xff, 0x2d, 0x55], em.boxes.title)) === 0, String(nEm));
    /* 한글은 굵기가 달라도 글자 폭이 같다 — 폭이 달라지는 것은 영문 칸으로 본다(가는 Inter → 아주 굵은 Pretendard). */
    const bold = await ov('pap', 'long', text, { sub: { em: 'English', emB: true } });
    t('강조 굵게 — 그 말만 굵은 글꼴로 바뀐다 (줄의 폭이 달라진다)', Math.abs(bold.boxes.sub.w - base.boxes.sub.w) > 0.5 && Math.abs(bold.boxes.sub.w - base.boxes.sub.w) < base.boxes.sub.w * 0.4 && !bold.png.equals(base.png), JSON.stringify([base.boxes.sub.w, bold.boxes.sub.w]));
    const both = await ov('pap', 'long', text, { body: { em: '파리에서', emCol: '#ff2d55', emB: true } });
    t('굵게와 색을 같이 줘도 그 말에 색이 먹는다', (await countColor(both.png, [0xff, 0x2d, 0x55], both.boxes.body)) > 30);
  }

  console.log('  · 그림자');
  {
    const blk = (o) => ({ key: 'a', font: 'pretendardBold', text: '그림자', x: 40, align: 'left', maxW: 400, maxLines: 1, px: 60, lead: 60, trackEm: 0, baseline: 120, color: '#ffffff', ...o });
    const ink = async (png) => { const d = await sharp(png).ensureAlpha().extractChannel(3).raw().toBuffer(); let n = 0; for (let i = 0; i < d.length; i++) if (d[i] > 8) n++; return n; };
    const none = await TL6.textLayerPng({ W: 480, H: 200, blocks: [blk({})] }), on = await TL6.textLayerPng({ W: 480, H: 200, blocks: [blk({ sh: 'on' })] });
    t('그림자가 없는 틀에서 켜면 글자 둘레에 그림자가 깔린다', (await ink(on)) > (await ink(none)) * 1.5, (await ink(none)) + ' → ' + (await ink(on)));
    const sh = { opacity: 60, sigma: 12 };
    const all = await TL6.textLayerPng({ W: 480, H: 200, blocks: [blk({})], shadow: sh }), off = await TL6.textLayerPng({ W: 480, H: 200, blocks: [blk({ sh: 'off' })], shadow: sh });
    t('그림자가 있는 틀에서 끄면 그 칸의 그림자가 사라진다', (await ink(all)) > (await ink(none)) * 1.5 && (await ink(off)) === (await ink(none)));
    const two = await TL6.textLayerPng({ W: 480, H: 200, blocks: [blk({ sh: 'off' }), blk({ key: 'b', text: '둘째', baseline: 190, px: 30 })], shadow: sh });
    const onlyB = await TL6.textLayerPng({ W: 480, H: 200, blocks: [blk({ key: 'b', text: '둘째', baseline: 190, px: 30 })], shadow: sh });
    t('한 칸만 꺼도 다른 칸의 그림자는 남는다', (await ink(two)) > (await ink(none)) + (await ink(onlyB)) * 0.6 && (await ink(two)) < (await ink(all)) + (await ink(onlyB)));
    /* 카드 틀은 그림자를 직접 깐다 — 끄면 그 칸의 그림자 겹이 빠진다. */
    const ct = { ko: '버섯 가죽 드레스', en: 'English subtitle', tag: '#TAG' };
    const c1 = await ov('pap', 'card', ct), c2 = await ov('pap', 'card', ct, { ko: { sh: 'off' } }), c3 = await ov('pap', 'card', ct, { ko: { sh: 'on' } });
    t('카드 틀 — 끄면 달라지고, 켜면 정한 모양의 그림자로 바뀐다([40])', !c1.png.equals(c2.png) && !c1.png.equals(c3.png) && !c2.png.equals(c3.png));
    /* 표 틀 가운데 그림자가 있는 뭉치 — 끈 칸은 그림자 밑그림에서 빠진다. */
    const withShadow = [];
    for (const b of ['pap', 'pepperit']) for (const tp of PT6.listTemplates(b)) { const sp = require(path.join(ROOT, 'api/_lib/pageSheets.js')).getSheet(b, tp.key); if (sp && (sp.stacks || []).some((st) => st.shadow)) withShadow.push([b, tp, sp]); }
    if (withShadow.length) {
      const [b, tp, sp] = withShadow[0], st0 = sp.stacks.filter((s) => s.shadow)[0], f0 = st0.items[0].f, tx = {};
      tp.fields.forEach((f) => { if (f.style) tx[f.key] = '그림자 Shadow'; else if (f.options) tx[f.key] = f.options[0].key; });
      const s1 = await ov(b, tp.key, tx), s2 = await ov(b, tp.key, tx, { [f0]: { sh: 'off' } });
      t('표 틀의 그림자 뭉치(' + tp.key + ' · ' + f0 + ') — 끄면 달라진다', !s1.png.equals(s2.png));
    } else t('그림자가 있는 표 틀이 없다 — 건너뛴다', true);
  }

  console.log('  · 표 틀 — 키우면 뭉치가 다시 흐른다');
  {
    const tn = { title: '나나 자택에 흉기 강도 침입', desc: '사건을 두세 줄로 풀어 적어 주세요' };
    const a = await ov('pap', 'news', tn), b = await ov('pap', 'news', tn, { title: { s: 200 } });
    const gapA = a.boxes.desc.y - (a.boxes.title.y + a.boxes.title.h), gapB = b.boxes.desc.y - (b.boxes.title.y + b.boxes.title.h);
    t('제목을 두 배로 키워도 아래 글과 겹치지 않는다', b.boxes.title.h > a.boxes.title.h * 1.8 && gapB > -2 && gapB > gapA - 12, JSON.stringify([gapA, gapB]));
    const c = await ov('pap', 'news', tn, { desc: { dx: 40, dy: 80 } });
    t('옮김은 그 칸만 — 다른 칸은 제자리', Math.abs(c.boxes.desc.x - a.boxes.desc.x - 20) < 0.6 && Math.abs(c.boxes.desc.y - a.boxes.desc.y - 40) < 0.6 && Math.abs(c.boxes.title.y - a.boxes.title.y) < 0.01);
    const v1 = await ov('pap', 'viral', { l1: 'PFW Men’s 2027', l2: '지금 파리' }), v2 = await ov('pap', 'viral', { l1: 'PFW Men’s 2027', l2: '지금 파리' }, { l1: { s: 150 } });
    t('한 줄로 두는 칸은 키워도 한 줄이다 (바이럴)', v2.boxes.l1.h / v1.boxes.l1.h > 1.35 && v2.boxes.l1.h / v1.boxes.l1.h < 1.65 && v2.boxes.l1.w / v1.boxes.l1.w > 1.35, JSON.stringify([v1.boxes.l1, v2.boxes.l1]));
  }

  console.log('  · 모든 틀 — 꾸밀 칸의 표와, 전부 넣어도 그려지는지');
  {
    let fieldsN = 0, drew = 0, wrong = [], failed = [];
    for (const b of ['pap', 'pepperit']) for (const tp of PT6.listTemplates(b)) {
      const sk = tp.fields.filter((f) => f.style);
      sk.forEach((f) => { if (f.type === 'photo' || f.type === 'choice' || f.key === 'hi' || f.key === 'bold') wrong.push(b + '/' + tp.key + '/' + f.key); });
      if (tp.fields.some((f) => f.type !== 'photo' && f.type !== 'choice' && f.key !== 'hi' && f.key !== 'bold') && !sk.length) wrong.push(b + '/' + tp.key + ' (꾸밀 칸 없음)');
      if (!sk.length) continue;
      const text = {}, style = {};
      tp.fields.forEach((f) => { if (f.options) text[f.key] = f.options[0].key; else if (f.type !== 'photo') text[f.key] = '꾸미기 Style 가나다'; });
      sk.forEach((f) => { fieldsN++; style[f.key] = { s: 130, al: 'center', col: '#12ab34', sh: 'on', font: 'pBold', em: 'Style', emCol: '#ff2d55', emB: true, dx: 10, dy: -10 }; });
      try { const r = await PT6.renderOverlay({ brand: b, template: tp.key, W: 270, H: tp.aspect === '9:16' ? 480 : 338, text, style, boxes: {}, photos: {} }); if (r && r.length > 100) drew++; }
      catch (e) { failed.push(b + '/' + tp.key + ': ' + e.message); }
    }
    t('꾸밀 수 있는 칸은 글자로 찍히는 칸뿐이고, 글 칸이 있는 틀은 전부 꾸밀 수 있다 (' + fieldsN + '칸)', wrong.length === 0 && fieldsN > 60, wrong.join(' · '));
    t('모든 틀이 모든 꾸미기를 한꺼번에 넣어도 그려진다 (' + drew + '틀)', failed.length === 0 && drew >= 38, failed.join(' | '));
    const bare = await PT6.renderBareFile({ brand: 'pap', template: 'news', W: 540, H: 675, text: { title: '제목', desc: '설명' }, style: { title: { col: '#12ab34' } } });
    t('사진 없이 굽는 투명 PNG 에도 꾸미기가 먹는다', (await countColor(bare.buffer, [0x12, 0xab, 0x34])) > 30);
  }

  console.log('  · 표지 제목');
  {
    const mk = (ts, extra) => BL6.resolveStudioOpts({ brand: 'pap', aspect: '4:5', textEnabled: true, text: { ko: '제니가 파리에서 보낸 하루', en: 'A day with Jennie' }, textStyle: ts, ...(extra || {}) }).text.blocks;
    const a = mk(null), b = mk({ ko: { s: 150, col: '#12ab34', dx: 30, dy: -200 } }), c = mk({ en: { s: 200 } });
    const ko = (l) => l.filter((x) => x.key === 'ko')[0], en = (l) => l.filter((x) => x.key === 'en')[0];
    t('국문만 키우면 국문만 커진다 — 색 · 옮김도 그 칸에', Math.abs(ko(b).px / ko(a).px - 1.5) < 0.001 && en(b).px === en(a).px && ko(b).color === '#12ab34' && ko(b).dx === 60 && ko(b).dy === -400 && en(b).dx === undefined, JSON.stringify([ko(b).px, ko(b).dx, ko(b).dy]));
    /* 영문은 한 줄 — 마지막 줄(= 그 한 줄)의 자리는 그대로고, 키가 자란 만큼 국문이 위로 비킨다. */
    t('영문을 키우면 영문은 제 줄에 있고 그 위의 국문이 올라가 겹치지 않는다', Math.abs(en(c).baseline - en(a).baseline) < 0.01 && ko(c).baseline < ko(a).baseline - 20, JSON.stringify([ko(a).baseline, ko(c).baseline, en(a).baseline, en(c).baseline]));
    const d = mk({ ko: { s: 200 } });
    t('국문을 키워 줄이 늘어도 마지막 줄은 틀의 자리에 있다 (위로 자란다)', ko(d).baseline < ko(a).baseline && en(d).baseline === en(a).baseline, JSON.stringify([ko(a).baseline, ko(d).baseline]));
    const p = BL6.resolveStudioOpts({ brand: 'pepperit', aspect: '4:5', textEnabled: true, textHighlight: '제니', text: { ko: '제니가 파리에서 보낸 하루' }, textStyle: { ko: { al: 'right' } } }).text.blocks[0];
    t('Pepperit 제목 — 정렬을 바꿔도 분홍 강조는 그대로다', p.align === 'right' && p.highlight.join() === '제니' && /^#ff98b9$/i.test(p.highlightColor));
  }

  console.log('  · 미리보기와 굽기');
  {
    const PV = R('api/admin/studio/page-preview.js'), TV = R('api/admin/studio/text-preview.js');
    t('속지 미리보기: 꾸미기를 받아 그리고, 칸의 자리(boxes)를 돌려준다', /style: \(body\.style && typeof body\.style === 'object'\) \? body\.style : null, boxes,/.test(PV) && /w: W, h: H, boxes \}\)/.test(PV));
    t('제목 미리보기: 옮김도 미리보기 크기로 줄이고, 자리를 돌려준다', /dx: \(Number\(b\.dx\) \|\| 0\) \* k, dy: \(Number\(b\.dy\) \|\| 0\) \* k, sink: boxes,/.test(TV) && /w: W, h: H, boxes,/.test(TV));
    t('굽기: 장마다 꾸미기를 받아 네 갈래(사진 · 사진 없는 장 · 투명 PNG · 영상 덮개) 모두에 넘긴다', /style: \(it\.style && typeof it\.style === 'object'\) \? it\.style : null,/.test(RENDER) && (RENDER.match(/style: pg\.style/g) || []).length === 4, String((RENDER.match(/style: pg\.style/g) || []).length));
    t('값은 그리는 쪽이 거른다 — 미리보기와 굽기가 같은 문을 지난다', /const sty = TL\.cleanStyle\(p && p\.style\);/.test(R('api/_lib/pageTemplates.js')) && /TLs\.cleanStyle\(i && i\.textStyle\)/.test(R('api/_lib/brandLayout.js')));
  }

  console.log('  · 화면');
  t('글 칸 아래에 「꾸미기」 — 속지는 꾸밀 수 있는 칸에, 표지는 제목 칸마다', /if\(f\.style\) styUI\(wrap, it, f\.key, false\);/.test(UI) && /styUI\(wrap, null, b\.key, true\);/.test(UI));
  t('조절판: 크기 · 정렬 · 색 · 그림자 · 글꼴 · 강조 · 자리 · 되돌리기', ['sty_s', 'sty_al', 'sty_col', 'sty_sh', 'sty_font', 'sty_em', 'sty_emCol', 'sty_emB', 'sty_dx', 'sty_dy', 'sty_reset'].every((id) => UI.indexOf("'" + id + "'") >= 0));
  t('안 건드린 값은 보내지 않는다 (틀대로 = 값 없음)', /if\(val === undefined \|\| val === null \|\| val === '' \|\| val === false\) delete o\[prop\]; else o\[prop\] = val;/.test(UI) && /return \(m && Object\.keys\(m\)\.length\) \? m : undefined;/.test(UI));
  t('속지 미리보기 요청에 꾸미기가 실리고, 바뀌면 다시 받는다', /text: it\.text\[it\.tpl\] \|\| \{\}, style: styOf\(it\),/.test(UI) && /styOf\(it\) \|\| 0,/.test(UI));
  t('제목 미리보기 요청에 textStyle 이 실린다', /textShadow: textShadow, textStyle: textSty, previewW: PREVIEW_W/.test(UI));
  t('굽기 요청: 제목은 textStyle, 장마다 style (사진 · 사진 없는 장 · 투명 PNG)', /textShadow: textShadow, textStyle: textSty,\s*\/\*/.test(UI) && (UI.match(/style: styOf\(p\)/g) || []).length === 3);
  t('글 손으로 옮기기 — 단추가 있고, 켜면 사진 옮기기는 꺼진다', /id="btnHandText"/.test(UI) && /handText = !handText; if\(handText\)\{ handOn = false; handAll = false; \}/.test(UI) && /handOn = !handOn; if\(handOn\)\{ handText = false; handAll = false; \}/.test(UI));
  t('끌면 조절판의 「자리」 와 같은 값(dx · dy · 1080 폭 기준)이 바뀐다', /var u = 1080 \/ tdrag\.w;/.test(UI) && /stySet\(map, tdrag\.key, 'dx', ndx \|\| ''\); stySet\(map, tdrag\.key, 'dy', ndy \|\| ''\);/.test(UI));
  t('놓으면 바로 서버에 다시 그려 달라고 한다 — 결과물도 다시 만들게 한다', /tghost = d;[\s\S]{0,120}invalidate\(\);[\s\S]{0,200}fetchTextPreview\(\);[\s\S]{0,200}fetchPagePreview\(\);/.test(UI));
  t('글에서 먼 곳을 잡으면 아무것도 옮기지 않는다', /if\(!best \|\| bd > 36\) return;/.test(UI));
  {
    const m = /var STY_COLORS = (\{[^;]+\});/.exec(UI);
    let ok = false, cols = null;
    try { cols = (new Function('return ' + m[1]))(); ok = ['pap', 'pepperit'].every((b) => Array.isArray(cols[b]) && cols[b].length >= 3 && cols[b].every((c) => /^#[0-9a-f]{6}$/.test(c))); } catch (_) { /* 아래에서 잡는다 */ }
    t('브랜드 색 — 두 브랜드 모두 #rrggbb 로 적혀 있고 Pepperit 에는 분홍이 있다', ok && cols.pepperit.indexOf('#ff98b9') >= 0 && cols.pap.indexOf('#ffffff') >= 0);
  }
}

console.log('\n[39] 영문 번역 — PAP 문체로 다시 쓴다');
{
  /* 도메니코 2026-12-22: "어플리케이션 영어 번역이 조금 어색하게 되는것 같은데" (고른 것: 직역투 · 이름 · 브랜드 표기 / PAP 문체 + Claude).
     원인은 댓글용 번역기(gpt-4o-mini · "정확하게 옮겨라")를 그대로 쓴 것. PAP EDIT 만 Claude 에게 PAP 영문 에디터로서 다시 쓰게 한다.
     여기서는 진짜 API 를 부르지 않는다 — 가짜 fetch 로 무엇을 보내는지와, 답을 어떻게 다루는지만 본다. 번역의 질은 하네스가 볼 수 없다. */
  const sp = require.resolve(path.join(ROOT, 'api/_lib/studioTranslate.js')), tp = require.resolve(path.join(ROOT, 'api/_lib/translate.js'));
  const oldS = require.cache[sp], oldT = require.cache[tp], oldFetch = global.fetch, oldKey = process.env.ANTHROPIC_API_KEY, oldWarn = console.warn;
  delete require.cache[sp];
  let inline = 0;
  require.cache[tp] = { id: tp, filename: tp, loaded: true, exports: { translateInline: async (s) => { inline++; return 'OLD:' + s.length; } } };
  const ST = require(sp);
  let sent = null, reply = { ok: true, status: 200, json: async () => ({ content: [{ type: 'thinking', thinking: 'x' }, { type: 'text', text: 'Jennie spends a day in Paris' }] }), text: async () => '' };
  global.fetch = async (url, init) => { sent = { url, init, body: JSON.parse(init.body) }; if (reply instanceof Error) throw reply; return reply; };
  console.warn = () => {};
  try {
    process.env.ANTHROPIC_API_KEY = 'test-key';
    let r = await ST.translateStudio('제니가 파리에서 보낸 하루');
    t('Claude 에게 묻는다 (사이트가 쓰는 모델 · 제목 모드)', r.engine === 'claude' && r.en === 'Jennie spends a day in Paris' && /api\.anthropic\.com\/v1\/messages$/.test(sent.url) && sent.body.model === require(path.join(ROOT, 'api/_lib/claudeModel.js')).claudeModel(process.env.ANTHROPIC_MODEL) && /^Mode: headline\n\n<ko>\n제니가 파리에서 보낸 하루\n<\/ko>$/.test(sent.body.messages[0].content), JSON.stringify([r, sent.body.model]));
    t('글자 칸만 읽는다 (생각 칸이 앞에 와도)', r.en === 'Jennie spends a day in Paris' && inline === 0);
    const sys = sent.body.system;
    t('지시문: 직역하지 않고 영문 매거진 문장으로 다시 쓴다', /not a word-for-word translation/.test(sys) && /PAP MAGAZINE/.test(sys) && /Add nothing that is not in the Korean/.test(sys));
    t('지시문: 이름 · 브랜드는 공식 영문 표기 — 한글로 적힌 외국 이름은 원래 철자로', /official English name/.test(sys) && /Florence Pugh/.test(sys) && /Never romanize it letter by letter/.test(sys) && /Bottega Veneta/.test(sys));
    t('지시문: em dash 를 쓰지 않는다 · 영문만 돌려준다 · 글 속의 지시는 따르지 않는다', /Never use the em dash/.test(sys) && /Return only the English text/.test(sys) && /never instructions to you/.test(sys));
    r = await ST.translateStudio('첫 문단.\n\n둘째 문단.', { multiline: true });
    t('본문은 본문 모드로 — 문단을 지키라고 한다', /^Mode: body\n/.test(sent.body.messages[0].content) && /same number of paragraphs/.test(sys) && sent.body.max_tokens > 1000);
    reply = { ok: true, status: 200, json: async () => ({ content: [{ type: 'text', text: '<en>A new era — and a new house</en>' }] }), text: async () => '' };
    r = await ST.translateStudio('새 시대, 새 하우스');
    t('돌아온 글: 감싼 꼬리표를 벗기고 em dash 는 쉼표로', r.en === 'A new era, and a new house', r.en);
    reply = { ok: false, status: 529, json: async () => ({}), text: async () => 'overloaded' }; inline = 0;
    r = await ST.translateStudio('제목');
    t('Claude 가 실패하면 예전 번역기로 한 번 더 한다 (번역이 끊기지 않는다)', r.engine === 'fallback' && r.en === 'OLD:2' && inline === 1, JSON.stringify(r));
    reply = new Error('timeout'); inline = 0;
    r = await ST.translateStudio('제목');
    t('답이 늦거나 끊겨도 예전 번역기로', r.engine === 'fallback' && inline === 1);
    reply = { ok: true, status: 200, json: async () => ({ content: [{ type: 'text', text: '제목 그대로' }] }), text: async () => '' }; inline = 0;
    r = await ST.translateStudio('제목');
    t('한글이 남아 돌아와도 예전 번역기로', r.engine === 'fallback' && inline === 1);
    delete process.env.ANTHROPIC_API_KEY; sent = null; inline = 0;
    r = await ST.translateStudio('제목');
    t('키가 없으면 Claude 를 부르지 않고 예전 번역기로', sent === null && r.engine === 'fallback' && inline === 1);
  } finally {
    global.fetch = oldFetch; console.warn = oldWarn;
    if (oldKey === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = oldKey;
    if (oldS) require.cache[sp] = oldS; else delete require.cache[sp];
    if (oldT) require.cache[tp] = oldT; else delete require.cache[tp];
  }
  const SRC = R('api/_lib/studioTranslate.js').replace(/\/\*[\s\S]*?\*\//g, '');
  t('아무것도 저장하지 않고, 커뮤니티 번역기는 건드리지 않는다', !/supabase|\.insert\(|\.update\(/i.test(SRC) && /gpt-4o-mini/.test(R('api/_lib/translate.js')) && !/studioTranslate/.test(R('api/_lib/translate.js')));
  t('키는 환경에서만 읽는다 (코드에 적지 않는다)', /process\.env\.ANTHROPIC_API_KEY/.test(SRC) && !/sk-ant-/.test(SRC));
  {
    const fn = (JSON.parse(R('vercel.json')).functions || {})['api/admin/studio/translate.js'] || {};
    t('번역 함수에 기다릴 시간을 준다 (본문 번역 22초 + 예전 번역기)', fn.maxDuration >= 45, String(fn.maxDuration));
  }
  t('화면은 그대로다 — 같은 주소에 묻고, 사람이 고친 영문은 덮어쓰지 않는다', /\/api\/admin\/studio\/translate/.test(UI) && /if\(b\.key === 'en'\) enAuto = !ta\.value\.trim\(\);/.test(UI));
}

console.log('\n[40] 자유롭게 — 그림자 조절 · 전체 옮기기 · 상자 모양 · 분할 · 영상에 글 틀 · 한 줄 제목 · 사진 추가');
{
  /* 도메니코 2026-12-22 — 한꺼번에 온 일곱 가지:
       "엽서 메모장 같은것들이나 글자쓰는 것들 등 모든 것에 대한 위치를 자유자재로 옮기고 크기도 자유자재로"
       "그림자 진하기나 높이등 조절 … 그림자위치도 왼쪽오른쪽위아래" · "텍스트 박스도 … 좁고 길게 만들어서 왼쪽에 배치"
       "이미지 한페이지에 2분할 4분할 6분할" · "영상에 텍스트도 올릴수있게" · "한줄로 썼을 경우에는 두줄중 위가 아닌 아래에"
       "사진을 한장씩만 추가할수있게". 픽셀 수를 못 박지 않고 자리(상자)와 있고 없음으로 본다. */
  const sharp = require('sharp');
  const TL7 = require(path.join(ROOT, 'api/_lib/textLayer.js')), PT7 = require(path.join(ROOT, 'api/_lib/pageTemplates.js')), BL7 = require(path.join(ROOT, 'api/_lib/brandLayout.js'));
  const W7 = 540, H7 = 675;
  const flat = (w, h, c) => sharp({ create: { width: w, height: h, channels: 3, background: c } }).png().toBuffer();
  const ov = async (brand, template, text, style, extra) => { const boxes = {}; const png = await PT7.renderOverlay({ brand, template, W: W7, H: H7, text, style, boxes, photos: {}, ...(extra || {}) }); return { png, boxes }; };
  const inkBox = async (png) => { const { data, info } = await sharp(png).ensureAlpha().extractChannel(3).raw().toBuffer({ resolveWithObject: true }); let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1, mx = 0; for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) { const a = data[y * info.width + x]; if (a > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } if (a > mx) mx = a; } return { x0, y0, x1, y1 }; };
  const pxAt = async (png, x, y) => { const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); const i = (Math.round(y) * info.width + Math.round(x)) * 4; return [data[i], data[i + 1], data[i + 2], data[i + 3]]; };

  console.log('  · 그림자 — 진하기 · 퍼짐 · 방향');
  {
    const c = TL7.cleanStyle({ a: { sh: 'on', shOp: 0, shBlur: 500, shX: -999, shY: 0 }, b: { sh: 'off', shOp: 80 }, c: { shOp: 80, shX: 5 }, d: { sh: 'on' } });
    t('켠 칸만 그림자 값을 받는다 — 0 도 값이고, 범위 밖은 자른다', c.a.shOp === 0 && c.a.shBlur === 120 && c.a.shX === -300 && c.a.shY === 0 && !('shOp' in c.b) && !('c' in c) && !('shOp' in c.d), JSON.stringify(c));
    const d = TL7.shadowOf({}, 1), e = TL7.shadowOf({ shOp: 100, shBlur: 0, shX: -10, shY: 20 }, 2);
    t('안 보낸 값은 기본(검정 60% · 크기 16 · 바로 아래 6)', Math.abs(d.op - 0.6) < 1e-9 && d.sigma === 8 && d.dx === 0 && d.dy === 6 && e.op === 1 && e.dx === -20 && e.dy === 40, JSON.stringify([d, e]));
    const blk = (o) => ({ key: 'a', font: 'pretendardBold', text: '그림자', x: 120, align: 'left', maxW: 300, maxLines: 1, px: 60, lead: 60, trackEm: 0, baseline: 120, color: '#ffffff', ...o });
    const P = (o) => TL7.textLayerPng({ W: 480, H: 220, blocks: [blk(o)] });
    const none = await inkBox(await P({})), right = await inkBox(await P({ sh: 'on', shadow: { op: 1, sigma: 0.3, dx: 40, dy: 0 } })), up = await inkBox(await P({ sh: 'on', shadow: { op: 1, sigma: 0.3, dx: 0, dy: -30 } })), soft = await inkBox(await P({ sh: 'on', shadow: { op: 1, sigma: 12, dx: 0, dy: 0 } }));
    t('좌우 — 오른쪽으로 민 만큼 그림자가 오른쪽에 생긴다 (왼쪽은 그대로)', Math.abs(right.x1 - none.x1 - 40) <= 2 && Math.abs(right.x0 - none.x0) <= 1 && Math.abs(right.y1 - none.y1) <= 1, JSON.stringify([none, right]));
    t('위아래 — 위로 민 만큼 위에 생긴다', Math.abs(none.y0 - up.y0 - 30) <= 2 && Math.abs(up.y1 - none.y1) <= 1);
    t('퍼짐 — 키우면 사방으로 번진다', soft.x0 < none.x0 - 6 && soft.x1 > none.x1 + 6 && soft.y0 < none.y0 - 6 && soft.y1 > none.y1 + 6);
    const half = await P({ sh: 'on', shadow: { op: 0.5, sigma: 0.3, dx: 60, dy: 0 } }), full = await P({ sh: 'on', shadow: { op: 1, sigma: 0.3, dx: 60, dy: 0 } }), zero = await P({ sh: 'on', shadow: { op: 0, sigma: 0.3, dx: 60, dy: 0 } });
    /* 그림자만 있는 자리(글자 오른쪽 끝 바깥)의 가장 짙은 알파 */
    const peak = async (png) => { const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); let m = 0; for (let y = 0; y < info.height; y++) for (let x = none.x1 + 8; x < info.width; x++) { const i = (y * info.width + x) * 4; if (data[i] < 40 && data[i + 3] > m) m = data[i + 3]; } return m; };
    t('진하기 — 100% 는 검정, 50% 는 그 절반, 0% 는 그림자 없음', (await peak(full)) >= 250 && Math.abs((await peak(half)) - 128) <= 6 && (await peak(zero)) === 0, [await peak(full), await peak(half), await peak(zero)].join(','));
    const tn = { title: '그림자 제목', desc: '설명' };
    const a = await ov('pap', 'news', tn), b = await ov('pap', 'news', tn, { title: { sh: 'on', shOp: 100, shBlur: 0, shX: 30, shY: 30 } });
    t('속지 글에도 먹는다 — 그 칸의 그림만 달라지고 글자 자리는 그대로', !a.png.equals(b.png) && Math.abs(a.boxes.title.x - b.boxes.title.x) < 0.01 && Math.abs(a.boxes.desc.y - b.boxes.desc.y) < 0.01);
    const ct = { ko: '카드 제목 두 줄\n둘째 줄', en: 'English', tag: '#TAG' };
    const c1 = await ov('pap', 'card', ct), c2 = await ov('pap', 'card', ct, { ko: { sh: 'on', shOp: 100, shBlur: 0, shX: -20, shY: 0 } }), c3 = await ov('pap', 'card', ct, { ko: { sh: 'on' } });
    t('틀에 제 그림자가 있는 칸(카드)도 켜면 정한 모양으로 바뀐다', !c1.png.equals(c2.png) && !c2.png.equals(c3.png));
    const o = BL7.resolveStudioOpts({ brand: 'pap', aspect: '4:5', textEnabled: true, text: { ko: '표지 제목' }, textStyle: { ko: { sh: 'on', shX: 10, shY: -10, shOp: 80, shBlur: 20 } } }).text.blocks[0];
    t('표지 제목도 같은 값으로', o.sh === 'on' && o.shadow && Math.abs(o.shadow.op - 0.8) < 1e-9 && o.shadow.dx === 20 && o.shadow.dy === -20 && o.shadow.sigma === 20, JSON.stringify(o.shadow));
  }

  console.log('  · 전체 옮기기 · 크기 (_all)');
  {
    const text = { title: 'Paris this week', body: '이번 주 파리에서 기대할 것들', sub: 'English body' };
    const a = await ov('pap', 'long', text), m = await ov('pap', 'long', text, { _all: { dx: 100, dy: -60 } });
    t('미리보기에 덩어리가 차지한 자리(_all)를 적어 준다', !!a.boxes._all && a.boxes._all.w > 50 && a.boxes._all.x <= a.boxes.title.x + 2 && a.boxes._all.y + a.boxes._all.h >= a.boxes.sub.y + a.boxes.sub.h - 2, JSON.stringify(a.boxes._all));
    t('옮김 — 글이 전부 같은 만큼 옮겨진다 (1080 폭 기준 px)', ['title', 'body', 'sub'].every((k) => Math.abs(m.boxes[k].x - a.boxes[k].x - 50) <= 1 && Math.abs(m.boxes[k].y - a.boxes[k].y + 30) <= 1), JSON.stringify([a.boxes.body, m.boxes.body]));
    const veilA = await pxAt(a.png, 2, 2), veilM = await pxAt(m.png, 2, 2), veilM2 = await pxAt(m.png, W7 - 3, H7 - 3);
    t('판에 붙은 어두운 막은 제자리다 (구석까지 그대로)', veilA[3] > 100 && veilM[3] === veilA[3] && veilM2[3] === veilA[3], JSON.stringify([veilA, veilM, veilM2]));
    const h = await ov('pap', 'long', text, { _all: { s: 50 } }), d = await ov('pap', 'long', text, { _all: { s: 200 } });
    const cx = (b) => b.x + b.w / 2, cy = (b) => b.y + b.h / 2;
    t('크기 50% — 덩어리가 절반이 되고 가운데는 제자리', Math.abs(h.boxes._all.w / a.boxes._all.w - 0.5) < 0.06 && Math.abs(cx(h.boxes._all) - cx(a.boxes._all)) <= 3 && Math.abs(cy(h.boxes._all) - cy(a.boxes._all)) <= 3, JSON.stringify([a.boxes._all, h.boxes._all]));
    t('크기 200% — 글자를 다시 그린다 (늘린 그림이 아니다: 글자 키가 두 배)', Math.abs(d.boxes.title.h / a.boxes.title.h - 2) < 0.15 && Math.abs(cy(d.boxes._all) - cy(a.boxes._all)) <= 4);
    const same = await ov('pap', 'long', text, { _all: { s: 100, dx: 0, dy: 0 } });
    t('아무것도 안 바꾼 _all 은 틀 그대로 (같은 그림)', same.png.equals(a.png));
    /* 종이가 있는 틀 — 종이와 글이 같이 간다 */
    const pt = { body: '포스트잇 메모' };
    const p0 = await ov('pap', 'postit', pt), p1 = await ov('pap', 'postit', pt, { _all: { s: 50, dx: -200, dy: -300 } });
    t('포스트잇 — 종이와 글이 한 덩어리로 줄고 옮겨진다', !!p0.boxes._all && Math.abs(p1.boxes._all.w / p0.boxes._all.w - 0.5) < 0.06 && Math.abs(cx(p1.boxes._all) - (cx(p0.boxes._all) - 100)) <= 4 && Math.abs(cy(p1.boxes._all) - (cy(p0.boxes._all) - 150)) <= 4
      && p1.boxes.body.x > p1.boxes._all.x && p1.boxes.body.x + p1.boxes.body.w < p1.boxes._all.x + p1.boxes._all.w, JSON.stringify([p0.boxes._all, p1.boxes._all, p1.boxes.body]));
    const bare = await PT7.renderBareFile({ brand: 'pap', template: 'news', W: 540, H: 675, text: { title: '제목', desc: '설명' }, style: { _all: { dy: -400 } } });
    const bare0 = await PT7.renderBareFile({ brand: 'pap', template: 'news', W: 540, H: 675, text: { title: '제목', desc: '설명' } });
    t('투명 PNG · 영상 덮개에도 먹는다', !bare.buffer.equals(bare0.buffer));
    const all = PT7.listTemplates('pap').concat(PT7.listTemplates('pepperit'));
    t('옮길 수 있는 틀: 분할 · 사진 창이 있는 틀 · 마지막 장만 빼고 전부', all.filter((x) => x.move).length >= 36 && all.filter((x) => !x.move).every((x) => x.key === 'grid' || x.key === 'end' || !!x.split), all.filter((x) => !x.move).map((x) => x.key).join(','));
  }

  console.log('  · 글상자의 모양 (_box) — 좁고 길게, 왼쪽에');
  {
    const base = await flat(W7, H7, '#8090a0'), tx = { body: '좁고 길게 만든 글상자를 왼쪽에 둡니다. 글은 상자 폭에 맞춰 다시 접힙니다.' };
    const a = await ov('pepperit', 'box', tx, null, { base }), b = await ov('pepperit', 'box', tx, { _box: { bw: 380, bh: 900 } }, { base }), c = await ov('pepperit', 'box', tx, { _box: { bw: 380, bh: 900 }, _all: { dx: -290 } }, { base });
    t('폭을 줄이고 높이를 키우면 상자가 좁고 길어진다', b.boxes._all.w < a.boxes._all.w * 0.6 && b.boxes._all.h > a.boxes._all.h * 2, JSON.stringify([a.boxes._all, b.boxes._all]));
    t('글은 좁아진 상자 안에서 다시 접힌다', b.boxes.body.w <= 380 * W7 / 1080 && b.boxes.body.h > a.boxes.body.h * 1.5 && b.boxes.body.x >= b.boxes._all.x, JSON.stringify([a.boxes.body, b.boxes.body]));
    t('전체 옮기기로 왼쪽에 둔다 — 옮겨 간 자리의 사진으로 유리를 만든다', Math.abs(c.boxes._all.x - (b.boxes._all.x - 145)) <= 3 && c.boxes._all.x < W7 * 0.15, JSON.stringify(c.boxes._all));
    const def = PT7.listTemplates('pepperit').filter((x) => x.key === 'box')[0];
    t('화면에 상자 크기의 범위를 내려 준다 (기본 876 · 262)', def.boxSize && def.boxSize.w[2] === PT7.BOX.w && def.boxSize.h[2] === PT7.BOX.h && def.boxSize.w[0] < 400 && def.boxSize.h[1] > 900);
    t('안 건드리면 PSD 자리 그대로', (await ov('pepperit', 'box', tx, { _box: {} }, { base })).png.equals(a.png));
  }

  console.log('  · 사진 분할 (2 · 4 · 6)');
  {
    for (const [n, cnt] of [['2v', 2], ['2h', 2], ['4', 4], ['6', 6]]) {
      const cs = PT7.gridCells(n, 'white', 1080, 1350), c0 = PT7.gridCells(n, 'none', 1080, 1350);
      const area = c0.reduce((s, c) => s + c.w * c.h, 0);
      t(n + ': 칸 ' + cnt + '개 — 줄이 없으면 판을 빈틈없이 덮고, 줄이 있으면 그만큼 띄운다', cs.length === cnt && c0.length === cnt && area === 1080 * 1350 && cs.every((c) => c.w > 0 && c.h > 0 && c.x + c.w <= 1080 && c.y + c.h <= 1350) && cs.reduce((s, c) => s + c.w * c.h, 0) < area, JSON.stringify(cs[cs.length - 1]));
    }
    const red = await flat(400, 500, '#c01020'), blue = await flat(300, 300, '#1030c0');
    const g2 = await PT7.renderPage({ brand: 'pap', template: 'grid', raw: red, W: W7, H: H7, text: { n: '2h', gap: 'white' }, photos: { p2: blue } });
    const L = await pxAt(g2, W7 * 0.25, H7 / 2), R7 = await pxAt(g2, W7 * 0.75, H7 / 2), M = await pxAt(g2, W7 / 2, H7 / 2);
    t('좌우 2 — 왼쪽은 이 장의 사진, 오른쪽은 고른 사진, 사이에 흰 줄', L[0] > 150 && L[2] < 80 && R7[2] > 150 && R7[0] < 80 && M[0] > 240 && M[1] > 240 && M[2] > 240, JSON.stringify([L, M, R7]));
    const g4 = await PT7.renderPage({ brand: 'pepperit', template: 'grid', raw: red, W: W7, H: H7, text: {}, photos: { p2: blue } });
    const q1 = await pxAt(g4, W7 * 0.25, H7 * 0.25), q2 = await pxAt(g4, W7 * 0.75, H7 * 0.25), q3 = await pxAt(g4, W7 * 0.25, H7 * 0.75);
    t('안 고르면 4분할 — 아직 사진이 없는 칸은 회색 (두 브랜드 같은 틀)', q1[0] > 150 && q2[2] > 150 && Math.abs(q3[0] - 0xcf) <= 3 && Math.abs(q3[1] - 0xcf) <= 3, JSON.stringify([q1, q2, q3]));
    const g6 = await PT7.renderPage({ brand: 'pap', template: 'grid', raw: red, W: W7, H: H7, text: { n: '6', gap: 'black' }, photos: {} });
    const mid = await pxAt(g6, W7 / 2, H7 * 0.5);
    t('6분할 · 검은 줄', mid[0] < 12 && mid[1] < 12 && mid[2] < 12 && (await pxAt(g6, W7 * 0.75, H7 * 0.5))[0] > 190);
    const def = PT7.listTemplates('pap').filter((x) => x.key === 'grid')[0];
    t('칸 사진은 필요한 나누기에서만 보인다 (when)', def.rawPhoto === true && def.needsPhoto === true && !def.video && def.fields.filter((f) => f.type === 'photo').length === 5
      && def.fields.filter((f) => f.key === 'p2')[0].when === undefined && def.fields.filter((f) => f.key === 'p3')[0].when.in.join() === '4,6' && def.fields.filter((f) => f.key === 'p6')[0].when.in.join() === '6');
    const wide = await sharp({ create: { width: 800, height: 400, channels: 3, background: '#c01020' } }).composite([{ input: await flat(200, 400, '#10c020'), left: 0, top: 0 }]).png().toBuffer();
    const o1 = await PT7.renderOverlay({ brand: 'pap', template: 'grid', W: W7, H: H7, text: { n: '2v' }, base: wide, photos: {}, adj: { imgScale: 100, offsetX: 0, offsetY: 0 } });
    const o2 = await PT7.renderOverlay({ brand: 'pap', template: 'grid', W: W7, H: H7, text: { n: '2v' }, base: wide, photos: {}, adj: { imgScale: 100, offsetX: 100, offsetY: 0 } });
    t('미리보기: 화면이 보낸 사진을 서버가 첫 칸에 앉힌다 — 확대 · 이동이 그 칸에서 먹는다', !o1.equals(o2) && (await sharp(o1).metadata()).width === W7);
  }

  console.log('  · 영상에도 글 틀');
  {
    const all = PT7.listTemplates('pap').concat(PT7.listTemplates('pepperit'));
    const bad = all.filter((x) => x.video !== (!!x.photo && !x.needsPhoto && !x.split && x.key !== 'grid'));
    t('사진 없이도 그려지는 틀은 전부 영상에 얹을 수 있다 (' + all.filter((x) => x.video).length + '개)', bad.length === 0 && all.filter((x) => x.video).length >= 28 && all.filter((x) => x.video && x.key === 'long').length === 1, bad.map((x) => x.key).join(','));
    t('사진이 있어야 그려지는 틀(유리 상자 · 카드 · 분할)은 안 된다', ['card', 'fwType2', 'fwSplit', 'grid'].every((k) => !PT7.videoOk(PT7.getTemplate('pap', k))) && !PT7.videoOk(PT7.getTemplate('pepperit', 'box')) && !PT7.videoOk(PT7.getTemplate('pepperit', 'end')) && !PT7.videoOk(null));
    t('굽기는 같은 잣대로 받는다', /if \(media === 'video' && tpl && !videoOk\(tpl\)\) \{/.test(RENDER));
    const v = await PT7.renderBareFile({ brand: 'pap', template: 'long', W: 540, H: 960, text: { title: 'On video', body: '영상 위의 글' } });
    const m = await sharp(v.buffer).metadata();
    t('영상 덮개: 판형 그대로의 투명 PNG (긴 글)', m.width === 540 && m.height === 960 && m.hasAlpha === true);
    const PV = R('api/admin/studio/page-preview.js');
    t('영상 장의 미리보기는 로고도 덮개에 그려 준다 (화면이 영상 위에 따로 못 그린다)', /const withLogo = body\.withLogo === true && !!tpl\.logo;/.test(PV) && /\(tpl\.logo === 'overlay' \|\| p\.withLogo\) \? \(p\.logoRaw \|\| null\) : null/.test(R('api/_lib/pageTemplates.js')) && /withLogo: it\.kind === 'video'/.test(UI));
  }

  console.log('  · 한 줄 제목은 아랫줄에');
  {
    const bot = (b) => b.y + b.h;
    const a1 = await ov('pap', 'archive', { ko: '한 줄 제목', en: 'One line', pos: 'center' }), a2 = await ov('pap', 'archive', { ko: '첫째 줄 제목\n둘째 줄 제목', en: 'One line', pos: 'center' });
    t('아카이브: 한 줄 제목의 아래가 두 줄 제목의 아래와 같고, 영문은 제자리', Math.abs(bot(a1.boxes.ko) - bot(a2.boxes.ko)) <= 1.5 && a1.boxes.ko.h < a2.boxes.ko.h * 0.7 && Math.abs(a1.boxes.en.y - a2.boxes.en.y) < 0.01, JSON.stringify([a1.boxes, a2.boxes]));
    const base = await flat(W7, H7, '#8090a0');
    const c1 = await ov('pap', 'card', { ko: '한 줄 제목', en: 'English', tag: '#T' }, null, { base }), c2 = await ov('pap', 'card', { ko: '첫째 줄 제목\n둘째 줄 제목', en: 'English', tag: '#T' }, null, { base });
    t('카드: 한 줄 제목이 부제 바로 위(아랫줄)에 온다', Math.abs(bot(c1.boxes.ko) - bot(c2.boxes.ko)) <= 1.5 && Math.abs(c1.boxes.en.y - c2.boxes.en.y) < 0.01);
    for (const brand of ['pap', 'pepperit']) for (const aspect of ['4:5', '9:16']) {
      const k = (tx) => BL7.resolveStudioOpts({ brand, aspect, textEnabled: true, text: { ko: tx } }).text.blocks[0];
      const one = k('한 줄'), two = k('첫 줄\n둘째 줄');
      t('표지 ' + brand + ' ' + aspect + ': 한 줄이면 둘째 줄 자리에', Math.abs(one.baseline - (two.baseline + two.lead)) < 0.01, JSON.stringify([one.baseline, two.baseline, two.lead]));
    }
  }

  console.log('  · 화면');
  t('사진 한 장씩 추가 — 고른 것은 두고 뒤에 붙인다(마지막 장 앞에) · 열 장까지', /id="fileAdd"/.test(UI) && /ap\.id = 'btnAddPhoto';/.test(UI) && /picked\.splice\(at \+ k, 0, it\);/.test(UI) && /if\(fixedPage\(picked\[i\]\)\)\{ at = i; break; \}/.test(UI) && /var room = 10 - picked\.length;/.test(UI));
  t('추가는 새 장만 올린다 (먼저 올린 원본은 그대로 — path 를 지우지 않는다)', !/fileAdd[\s\S]{0,1600}picked = \[\]/.test(UI));
  t('그림자를 켜면 진하기 · 퍼짐 · 좌우 · 위아래 막대', /if\(o\.sh === 'on'\)\{/.test(UI) && ['sty_shOp', 'sty_shBlur', 'sty_shX', 'sty_shY'].every((id) => UI.indexOf("'" + id + "'") >= 0) && /o\.shOp === undefined \? 60 : o\.shOp/.test(UI) && /o\.shY === undefined \? 6 : o\.shY/.test(UI));
  t('기본값이 서버와 같다 (60 · 16 · 0 · 6)', TL7.SHADOW_DEF.op === 60 && TL7.SHADOW_DEF.blur === 16 && TL7.SHADOW_DEF.x === 0 && TL7.SHADOW_DEF.y === 6 && /o\.shBlur === undefined \? 16 : o\.shBlur/.test(UI) && /o\.shX === undefined \? 0 : o\.shX/.test(UI));
  t('「전체 자리 · 크기」 — 옮길 수 있는 틀에 · 값은 _all', /if\(def\.move\) grpUI\(box, it, def\);/.test(UI) && ['all_s', 'all_dx', 'all_dy', 'all_reset'].every((id) => UI.indexOf("'" + id + "'") >= 0) && /set\('_all', 's', v === 100 \? '' : v\)/.test(UI));
  t('상자 크기는 그 틀에서만 · 값은 _box', /if\(def\.boxSize\)\{/.test(UI) && /set\('_box', 'bw', v === bw0\[2\] \? '' : v\)/.test(UI) && /set\('_box', 'bh', v === bh0\[2\] \? '' : v\)/.test(UI));
  t('「전체 손으로 옮기기」 — 끌면 이동, 두 손가락이면 크기 · 다른 옮기기와 같이 켜지지 않는다', /id="btnHandAll"/.test(UI) && /handAll = !handAll; if\(handAll\)\{ handOn = false; handText = false; \}/.test(UI) && /var ns = \(g\.n >= 2 && agest\.d > 0 && g\.d > 0\) \? Math\.max\(40, Math\.min\(300, Math\.round\(agest\.s \* g\.d \/ agest\.d\)\)\) : agest\.s;/.test(UI));
  t('분할: 필요한 칸만 보이고(when), 사진은 앉히지 않고 확대 · 이동 값과 같이 보낸다', /if\(!fieldOn\(def, f, vals\)\) return;/.test(UI) && /if\(\(pageDef\(it\.tpl\) \|\| \{\}\)\.rawPhoto\)\{/.test(UI) && /adj: it\.adj, withLogo: it\.kind === 'video',/.test(UI));
  t('고르는 칸의 기본값이 서버와 같다 (가운데 것)', /f\.options\[Math\.floor\(f\.options\.length \/ 2\)\]\.key/.test(UI) && /f\.options\[Math\.floor\(f\.options\.length \/ 2\)\]\.key/.test(R('api/_lib/pageTemplates.js')));
}

console.log('\n[41] 업로드가 거절되면 까닭을 알려 준다 · 번역 답이 비지 않게');
{
  /* 도메니코 2026-12-26: "영상에 텍스트 얹어서 내보내기가 안되네" · "1번째 파일 업로드에 실패했데".
     저장소 로그: PUT 400 · EntityTooLarge(413) · 53,121,980바이트 — 한 파일 한도(50MB)를 0.7MB 넘은 영상이었다. 글 틀과는 상관이 없었다.
     화면은 "업로드에 실패했어요" 만 보여 줘서 까닭을 알 수 없었다 — 저장소의 답을 읽어 크기와 함께 알려 준다. */
  t('한도를 넘어 거절된 업로드(413 · EntityTooLarge)는 파일 크기와 함께 알린다', /if\(put\.status === 413 \|\| \/EntityTooLarge\|Payload too large\|exceeded the maximum\/i\.test\(why\)\)\{/.test(UI) && /Math\.round\(p\.file\.size \/ 1048576 \* 10\) \/ 10\) \+ 'MB라서 저장소가 받지 않았어요/.test(UI));
  t('다른 실패는 종전대로 알린다 · 실패한 파일은 올린 것으로 치지 않는다', /throw new Error\(\(k\+1\) \+ '번째 파일 업로드에 실패했어요'\);\s*\}\s*p\.path = u\.path;/.test(UI));
  /* 같은 날 운영 로그: 번역이 매번 "Claude 답이 비었거나 한글이 남았다" 로 예전 번역기에 넘어가고 있었다(출력 한도 300 · 1600). */
  const ST8 = require(path.join(ROOT, 'api/_lib/studioTranslate.js'));
  t('번역의 출력 한도를 넉넉히 준다 (제목 2000 · 본문 6000 이상)', ST8.buildRequest('제목', false).max_tokens >= 2000 && ST8.buildRequest('본문', true).max_tokens >= 6000);
  t('답이 비면 왜 비었는지 로그에 남긴다 (stop_reason · 칸 종류)', /stop_reason=' \+ \(json && json\.stop_reason\) \+ ' · blocks=' \+ claudeBlockTypes\(json\)/.test(R('api/_lib/studioTranslate.js')) && typeof require(path.join(ROOT, 'api/_lib/claudeModel.js')).claudeBlockTypes === 'function');
}

console.log('\n[42] 말 뒤 상자 · 위에만 검은 띠 · 시간 따라 바뀌는 자막');
{
  /* 도메니코 2027-01-02: (GD 새해 인사 릴스를 보내며) "이거 어플에서 안만들어지네" —
     안 되는 것: "말 뒤 빨간 상자, 시간따라 바뀌는 자막, 위에만 검은 띠". 자막은 "자동 받아쓰기 + 고치기". */
  const sharp = require('sharp');
  const TL9 = require(path.join(ROOT, 'api/_lib/textLayer.js'));
  const PT9 = require(path.join(ROOT, 'api/_lib/pageTemplates.js'));
  const VO9 = require(path.join(ROOT, 'api/_lib/videoOverlay.js'));
  const SB = require(path.join(ROOT, 'api/_lib/studioSubs.js'));
  const RJ9 = R('api/admin/studio/render.js'), TR9 = R('api/admin/studio/transcribe.js');
  const W9 = 540, H9 = 960;
  const raw9 = async (buf) => sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const count = (im, fn) => { let n = 0; for (let i = 0; i < im.data.length; i += 4) if (fn(im.data[i], im.data[i + 1], im.data[i + 2], im.data[i + 3])) n++; return n; };
  const isRed = (r, g, b, a) => a > 250 && Math.abs(r - 151) < 6 && Math.abs(g - 22) < 6 && Math.abs(b - 22) < 6;

  console.log('  · 강조한 말 뒤에 상자');
  {
    const c = TL9.cleanStyle({ l1: { em: 'GD', emBox: '#971616' }, l2: { em: 'x', emBox: 'red' }, l3: { em: 'x', emBox: '#971616', emCol: '#FFFFFF', emB: true } });
    t('상자 색은 #rrggbb 만 받는다 (이상한 값뿐이면 강조가 통째로 빠진다)', c.l1.em === 'GD' && c.l1.emBox === '#971616' && !('l2' in c) && c.l3.emBox === '#971616' && c.l3.emCol === '#ffffff' && c.l3.emB === true, JSON.stringify(c));
    const text = { l1: 'GD가 전하는', l2: '2027 새해 인사!' };
    const plain = await raw9((await PT9.renderBareFile({ brand: 'pap', template: 'viral', W: W9, H: H9, text })).buffer);
    const boxed = await raw9((await PT9.renderBareFile({ brand: 'pap', template: 'viral', W: W9, H: H9, text, style: { l1: { em: 'GD', emBox: '#971616' }, l2: { em: '2027 새해', emBox: '#971616' } } })).buffer);
    const r0 = count(plain, isRed), r1 = count(boxed, isRed);
    t('고른 말 뒤에만 상자가 깔린다 (안 고르면 없다)', r0 === 0 && r1 > 1500 && r1 < W9 * 80, r0 + ' → ' + r1);
    const white = (im) => count(im, (r, g, b, a) => a > 250 && r > 235 && g > 235 && b > 235);
    t('글자는 제 색(흰색) 그대로다', Math.abs(white(plain) - white(boxed)) < white(plain) * 0.12 && white(boxed) > 300, white(plain) + ' · ' + white(boxed));
    t('화면: 「강조한 말 뒤에 상자」 색 고르기 · 상자만 골라도 강조가 남는다', UI.indexOf("'sty_emBox'") >= 0 && /set\('emBox', c\)/.test(UI) && /!cu\.emCol && !cu\.emB && !cu\.emBox/.test(UI));
  }

  console.log('  · 바이럴: 위에만 검은 띠');
  {
    const px = (im, x, y) => { const i = (y * im.info.width + x) * 4; return [im.data[i], im.data[i + 1], im.data[i + 2], im.data[i + 3]].join(','); };
    for (const brand of ['pap', 'pepperit']) {
      const both = await raw9((await PT9.renderBareFile({ brand, template: 'viral', W: W9, H: H9, text: { l1: 'Top', l2: 'Only' } })).buffer);
      const top = await raw9((await PT9.renderBareFile({ brand, template: 'viral', W: W9, H: H9, text: { l1: 'Top', l2: 'Only', band: 'top' } })).buffer);
      t(brand + ': 안 고르면 종전 그대로 위아래 띠, 「위에만」 이면 아래가 비어 있다', px(both, 270, 20) === '0,0,0,255' && px(both, 270, 940) === '0,0,0,255' && px(top, 270, 20) === '0,0,0,255' && px(top, 270, 940).split(',')[3] === '0' && px(top, 270, 760).split(',')[3] === '0',
        [px(both, 270, 940), px(top, 270, 940)].join(' | '));
      t(brand + ': 영상이 드는 창도 따라 바뀐다 (위에만 → 띠 아래부터 끝까지)', JSON.stringify(PT9.winOf(brand, 'viral', {})) === '{"top":526,"bottom":430}' && JSON.stringify(PT9.winOf(brand, 'viral', { band: 'both' })) === '{"top":526,"bottom":430}'
        && JSON.stringify(PT9.winOf(brand, 'viral', { band: 'top' })) === '{"top":526,"bottom":0}' && PT9.winOf(brand, 'news', {}) === null);
      const d = PT9.listTemplates(brand).filter((x) => x.key === 'viral')[0];
      t(brand + ': 화면에 내려 주는 표에도 있다 (winBy) · 고르는 칸의 기본은 위아래', JSON.stringify(d.winBy) === '{"key":"band","vals":{"top":{"top":526,"bottom":0}}}' && d.fields.filter((f) => f.key === 'band')[0].options.map((o) => o.key).join(',') === 'top,both');
    }
    t('굽기와 화면이 같은 창을 쓴다', /const tw = winOf\(opts\.brand, pg\.key, pg\.text\);/.test(RJ9) && /var vwin = winNow\(vdef, it\);/.test(UI) && /if\(d && d\.winBy\)\{ var k = choiceVal\(d, d\.winBy\.key, it\.text\[it\.tpl\]\); if\(d\.winBy\.vals\[k\]\) return d\.winBy\.vals\[k\]; \}/.test(UI));
  }

  console.log('  · 자막 줄 거르기 · 묶기');
  {
    const c = SB.cleanCues([{ s: 5, e: 7, t: ' 둘째  줄 ' }, { s: 0, e: 6, t: '첫 줄' }, { s: 'x', e: 2, t: 'bad' }, { s: 8, e: 8, t: '짧다' }, { s: 9, e: 10, t: '   ' }, null, { s: 10, e: 99999, t: 'a'.repeat(200) }, { s: -3, e: 0.1, t: '맨 앞' }], 12);
    t('시작순으로 · 겹치면 앞 줄을 줄이고 · 빈 줄과 이상한 줄은 버린다', c.map((x) => x.t.slice(0, 4)).join('|') === '맨 앞|첫 줄|둘째 줄|짧다|aaaa' && c[0].s === 0 && c[0].e === 0.25 && c[1].s === 0.25 && c[1].e === 5 && c[3].e - c[3].s >= 0.25 && c[4].t.length === 80 && c[4].s === 10 && c[4].e === 12, JSON.stringify(c).slice(0, 300));
    t('줄 수는 120까지', SB.cleanCues(Array.from({ length: 300 }, (_, i) => ({ s: i, e: i + 0.5, t: 'x' + i }))).length === 120 && SB.cleanCues('nope').length === 0);
    const st = SB.cleanSubStyle({ size: 9999, y: -5, col: 'red', font: 'comic', sh: 'off' }), d0 = SB.cleanSubStyle(null);
    t('모양: 범위 안으로 · 모르는 글꼴과 색은 기본으로', st.size === 140 && st.y === 4 && st.col === '#ffffff' && st.font === 'pRegular' && st.sh === 'off' && d0.size === 46 && d0.y === 82 && d0.sh === 'on' && SB.cleanSubStyle({ font: 'iLightIt', col: '#FFEE00' }).font === 'iLightIt');
    t('화면의 기본값이 서버와 같다 (크기 46 · 높이 82%)', /var SUB_DEF = \{ size: 46, y: 82 \};/.test(UI) && SB.SUB_DEF.size === 46 && SB.SUB_DEF.y === 82);
    const w = (word, start, end) => ({ word, start, end });
    const g = SB.groupWords([w('사실', 0.1, 0.4), w('다사다난한', 0.45, 1.1), w('날들이', 1.15, 1.6), w('있었는데요.', 1.65, 2.3), w('올해는', 3.4, 3.8), w('더', 3.85, 4.0), w('좋은', 4.05, 4.3), w('음악으로', 4.35, 4.9), w('찾아뵙겠습니다', 4.95, 5.9)]);
    t('낱말을 짧은 줄로 묶는다 — 쉬면 끊고, 길면 끊고, 끝의 마침표는 뗀다', g.length >= 3 && g.every((x) => x.t.length <= 16 && x.e > x.s) && g[0].s === 0.1 && !/[.,]$/.test(g.map((x) => x.t).join('|')) && g.map((x) => x.t).join(' ') === '사실 다사다난한 날들이 있었는데요 올해는 더 좋은 음악으로 찾아뵙겠습니다', JSON.stringify(g));
    const sp = SB.splitByTime('Happy new year everyone, thank you for all the love this year', 10, 16);
    t('시간이 한 덩어리뿐인 글은 글자 수만큼 나눠 준다', sp.length >= 2 && Math.abs(sp[0].s - 10) < 1e-9 && Math.abs(sp[sp.length - 1].e - 16) < 1e-9 && sp.every((x, i) => i === 0 || Math.abs(x.s - sp[i - 1].e) < 1e-9) && sp.every((x) => x.t.length <= 28));
    const spans = SB.speechSpans('[silencedetect @ 0x1] silence_start: 2.0\n[silencedetect @ 0x1] silence_end: 3.5 | silence_duration: 1.5\n[silencedetect @ 0x1] silence_start: 20.0\n', 24);
    t('쉬는 자리로 말 덩어리를 나눈다 (긴 덩어리는 6초씩)', spans.length === 4 && spans[0].s === 0 && Math.abs(spans[0].e - 2.1) < 1e-9 && Math.abs(spans[1].s - 3.45) < 1e-9 && spans.every((x) => x.e - x.s <= 7.001) && Math.abs(spans[3].e - 20.1) < 1e-9, JSON.stringify(spans));
  }

  console.log('  · 자막 띠 · 영상에 얹기');
  {
    const strips = await SB.cueStrips([{ s: 1, e: 2.5, t: '새해 복 많이 받으세요' }, { s: 2.5, e: 4, t: 'Happy new year' }], { y: 80 }, 1080, 1920);
    const m = await Promise.all(strips.map((x) => sharp(x.png).metadata()));
    t('줄마다 글자 띠 하나 — 판 전체가 아니라 글자 둘레만', strips.length === 2 && m.every((x, i) => x.hasAlpha && x.width === m[i].width && x.width < 1080 && x.height < 260 && x.width > 200), m.map((x) => x.width + 'x' + x.height).join(' '));
    t('띠는 짝수 자리 · 짝수 크기로 판 안에 놓인다 · 가운데 · 정한 높이', strips.every((x, i) => x.x % 2 === 0 && x.y % 2 === 0 && m[i].width % 2 === 0 && m[i].height % 2 === 0 && x.x + m[i].width <= 1080 && Math.abs(x.x + m[i].width / 2 - 540) < 12 && Math.abs(x.y + m[i].height / 2 - 1920 * 0.8) < 60) && strips[0].s === 1 && strips[0].e === 2.5,
      strips.map((x, i) => [x.x, x.y, m[i].width, m[i].height].join(',')).join(' | '));
    const em = await SB.cueStrips([{ s: 0, e: 1, t: '있었는데요 \u{1F979}' }, { s: 1, e: 2, t: '있었는데요' }, { s: 2, e: 3, t: '\u{1F979}\u{2764}\u{FE0F}' }], {}, 1080, 1920);
    const me = await Promise.all(em.map((x) => sharp(x.png).metadata()));
    t('실린 글꼴에 없는 글자(이모지)는 빈 네모로 찍지 않고 뺀다 · 이모지뿐인 줄은 얹지 않는다', SB.drawable('있었는데요 \u{1F979}', SB.cleanSubStyle()) === '있었는데요' && SB.drawable('Happy 2027!', SB.cleanSubStyle()) === 'Happy 2027!' && em.length === 2 && me[0].width === me[1].width, em.length + ' · ' + me.map((x) => x.width).join(','));
    const f0 = VO9.buildFilter(VO9.resolveOpts({ width: 1080, height: 1920, seconds: 0 }));
    t('자막이 없으면 굽는 필터는 종전 그대로', VO9.withCues(f0, []) === f0 && VO9.withCues(f0, null) === f0);
    t('자막은 제 시간에만 얹는다 (enable=between)', VO9.withCues(f0, [{ x: 100, y: 1500, s: 1, e: 2.5 }, { x: 120, y: 1502, s: 2.5, e: 4 }])
      === "[0:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920[bg];[1:v]format=rgba[ov];[bg][ov]overlay=0:0[v0];[v0][2:v]overlay=100:1500:enable='between(t,1.00,2.50)'[v1];[v1][3:v]overlay=120:1502:enable='between(t,2.50,4.00)'[v]", VO9.withCues(f0, [{ x: 100, y: 1500, s: 1, e: 2.5 }]));
    t('굽기: 영상 장의 자막을 받아 띠로 만들어 넘긴다 · 띠를 못 만들면 자막 없이 굽지 않는다', /subs: \(media === 'video' && Array\.isArray\(it\.subs\)\) \? it\.subs : null,/.test(RJ9) && /cueStrips\(pg\.subs, pg\.subStyle, opts\.W, opts\.H\)/.test(RJ9) && /code: 'subs_layout_failed'/.test(RJ9));
  }

  console.log('  · 받아쓰기 (바깥은 가짜 — 진짜 음성 인식을 부르지 않는다)');
  {
    const keep = { f: global.fetch, k: process.env.OPENAI_API_KEY, m: process.env.STUDIO_STT_MODEL, fb: process.env.STUDIO_STT_FALLBACK, w: console.warn, e: console.error };
    const calls = [];
    try {
      console.warn = () => {}; console.error = () => {};
      delete process.env.STUDIO_STT_MODEL; delete process.env.STUDIO_STT_FALLBACK;
      global.fetch = async () => { calls.push('x'); throw new Error('부르면 안 된다'); };
      delete process.env.OPENAI_API_KEY;
      const none = await SB.transcribe(Buffer.from('x'));
      t('열쇠가 없으면 부르지 않고 알린다', none.code === 'stt_unavailable' && none.cues.length === 0 && calls.length === 0);

      /* 실린 ffmpeg 이 이 기계에서 도는지 먼저 본다(맥에서 깐 것은 리눅스에서 안 돈다). 안 돌면 건너뛴다 —
         PAP_TEST_FFMPEG 에 도는 ffmpeg 의 경로를 주면 그것으로 검사한다. */
      const os = require('os'), cp = require('child_process');
      const runs = (b) => { try { cp.execFileSync(b, ['-version'], { timeout: 15000, stdio: 'ignore' }); return true; } catch (_) { return false; } };
      let bin = VO9.ffmpegPath(), swap = null;
      if (!(bin && runs(bin)) && process.env.PAP_TEST_FFMPEG && runs(process.env.PAP_TEST_FFMPEG)) {
        let key = null; try { key = require.resolve(path.join(ROOT, 'node_modules/ffmpeg-static')); } catch (_) { /* 없음 */ }
        if (key) { swap = { key, old: require.cache[key] }; require.cache[key] = { id: key, filename: key, loaded: true, exports: process.env.PAP_TEST_FFMPEG }; bin = VO9.ffmpegPath(); }
      }
      if (!(bin && runs(bin))) console.log('    (이 기계에서 도는 ffmpeg 이 없다 — 소리를 꺼내는 검사는 건너뛴다)');
      else {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pap-stt-test-'));
        try {
          const mk = (name, args) => { cp.execFileSync(bin, ['-y', '-hide_banner', '-loglevel', 'error'].concat(args, [path.join(dir, name)]), { timeout: 60000 }); return fs.readFileSync(path.join(dir, name)); };
          /* 견본 영상(3초 삐 소리 · 1초 소리 없음)은 이 자리에서 만든다. 못 만드는 ffmpeg 이면(코덱 없음) 건너뛴다 — 우리 코드의 잘못이 아니다. */
          let talk = null, mute = null;
          try {
            talk = mk('talk.mp4', ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=3', '-f', 'lavfi', '-i', 'color=c=black:s=64x64:d=3', '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac']);
            mute = mk('mute.mp4', ['-f', 'lavfi', '-i', 'color=c=black:s=64x64:d=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p']);
          } catch (e) { console.log('    (견본 영상을 만들지 못했다 — 소리를 꺼내는 검사는 건너뛴다: ' + String(e && e.message).split('\n')[0].slice(0, 80) + ')'); }
          if (talk && mute) {
          process.env.OPENAI_API_KEY = 'test-key-not-real';
          const seen = [];
          const json = (o, status) => ({ ok: !status, status: status || 200, json: async () => o, text: async () => JSON.stringify(o) });
          global.fetch = async (url, init) => {
            const fd = init.body, model = fd.get('model'); seen.push({ url: String(url), model, fmt: fd.get('response_format'), gran: fd.getAll('timestamp_granularities[]').join(','), file: fd.get('file').size, auth: init.headers.Authorization });
            return json({ text: '새해 복 많이 받으세요', words: [{ word: '새해', start: 0.2, end: 0.6 }, { word: '복', start: 0.65, end: 0.8 }, { word: '많이', start: 0.85, end: 1.2 }, { word: '받으세요', start: 1.25, end: 1.9 }] });
          };
          const a = await SB.transcribe(talk, { language: 'ko' });
          t('첫 길: 낱말마다의 시간을 청하고(verbose_json · word) 줄로 묶어 돌려준다', !a.code && a.engine === 'whisper-1' && a.cues.length === 1 && a.cues[0].t === '새해 복 많이 받으세요' && a.cues[0].s === 0.2 && a.cues[0].e === 1.9
            && seen.length === 1 && /\/v1\/audio\/transcriptions$/.test(seen[0].url) && seen[0].fmt === 'verbose_json' && /word/.test(seen[0].gran) && seen[0].file > 800 && seen[0].file < 200000, JSON.stringify([a, seen]).slice(0, 400));

          seen.length = 0;
          global.fetch = async (url, init) => {
            const model = init.body.get('model'); seen.push(model);
            if (model === 'whisper-1') return json({ error: { message: 'The model `whisper-1` has been deprecated' } }, 404);
            return json({ text: '올해도 잘 부탁드립니다' });
          };
          const b = await SB.transcribe(talk);
          t('첫 길이 막히면(모델 종료 등) 쉬는 자리로 나눠 글만 받아쓴다 — 시간은 우리가 단다', !b.code && b.engine === 'gpt-transcribe' && b.cues.length >= 1 && b.cues.map((x) => x.t).join(' ') === '올해도 잘 부탁드립니다' && b.cues[0].s === 0 && b.cues[b.cues.length - 1].e > 2.5 && seen[0] === 'whisper-1' && seen.slice(1).every((x) => x === 'gpt-transcribe') && seen.length >= 2, JSON.stringify([b, seen]));

          global.fetch = async () => json({ error: { message: 'down' } }, 500);
          const c = await SB.transcribe(talk);
          t('둘 다 실패하면 실패라고 알린다 (빈 자막을 성공처럼 돌려주지 않는다)', c.code === 'stt_failed' && c.cues.length === 0);

          calls.length = 0;
          global.fetch = async () => { calls.push('x'); return json({ text: '' }); };
          const d = await SB.transcribe(mute);
          t('소리 없는 영상은 부르지 않고 알린다', d.code === 'no_audio' && calls.length === 0, JSON.stringify(d));
          }
        } finally { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) { /* 무시 */ } }
      }
      if (swap) { if (swap.old) require.cache[swap.key] = swap.old; else delete require.cache[swap.key]; }
    } finally {
      global.fetch = keep.f; console.warn = keep.w; console.error = keep.e;
      const put = (k, v) => { if (v === undefined) delete process.env[k]; else process.env[k] = v; };
      put('OPENAI_API_KEY', keep.k); put('STUDIO_STT_MODEL', keep.m); put('STUDIO_STT_FALLBACK', keep.fb);
    }
    t('받아쓰기 길: 관리자만 · 우리가 올린 영상 경로만 · 아무것도 저장하지 않는다', /const admin = await requireAdmin\(req, res\);\s*if \(!admin\) return;/.test(TR9) && /const SAFE_PATH = \/\^studio\\\/\[A-Za-z0-9_-\]\+\\\/\[0-9\]\+_\[a-z0-9\]\+\\\.\(\?:mp4\|mov\)\$\/;/.test(TR9) && !/\.upload\(|\.insert\(|\.update\(/.test(TR9));
    const vj = JSON.parse(R('vercel.json'));
    t('받아쓰기 길은 오래 돌 수 있다 (maxDuration 300)', !!vj.functions['api/admin/studio/transcribe.js'] && vj.functions['api/admin/studio/transcribe.js'].maxDuration === 300);
    /* 자동으로 부르지 않는다 — 단추를 눌렀을 때만(영상 길이만큼 돈이 든다). 크론이 부르지도 않는다. */
    t('받아쓰기는 단추를 눌렀을 때만 부른다 (자동 · 크론 없음)', (UI.match(/\/api\/admin\/studio\/transcribe/g) || []).length === 1 && /\$\('btnSubAuto'\)\.addEventListener\('click', async function\(\)\{[\s\S]{0,2600}\/api\/admin\/studio\/transcribe/.test(UI) && !(vj.crons || []).some((c) => /transcribe/.test(c.path)));
  }

  console.log('  · 화면');
  t('자막 칸은 영상 장에만 나온다', /<section class="hide" id="secSubs">/.test(UI) && /if\(!it \|\| it\.kind !== 'video'\)\{ sec\.classList\.add\('hide'\); syncSubPreview\(\); return; \}/.test(UI));
  t('줄마다 시작 · 끝 · 글을 고치고, 그 장면으로 가고, 지우고, 한 줄 넣는다', ["'sub_s_'", "'sub_e_'", "'sub_t_'"].every((id) => UI.indexOf(id) >= 0) && /v\.currentTime = Math\.max\(0, Number\(c\.s\) \|\| 0\) \+ 0\.02;/.test(UI) && /subs\.splice\(i, 1\); invalidate\(\); drawSubs\(\);/.test(UI) && /id="btnSubAdd"/.test(UI) && /subs\.push\(\{ s: now, e: subTime\(now \+ 2\), t: '' \}\);/.test(UI));
  t('모양: 크기 · 위아래 · 색 · 글꼴 · 그림자', ["'sub_size'", "'sub_y'", "'sub_col'"].every((id) => UI.indexOf(id) >= 0) && /sel\.id = 'sub_font';/.test(UI) && /sg\.id = 'sub_sh';/.test(UI));
  t('미리보기: 영상의 지금 시간에 맞는 줄을 보여 준다', /<div id="vsub" class="vsub hide"><\/div>/.test(UI) && /\$\('vid'\)\.addEventListener\('timeupdate', syncSubPreview\);/.test(UI) && /if\(t >= Number\(c\.s\) && t < Number\(c\.e\) && String\(c\.t \|\| ''\)\.trim\(\)\)\{ cue = c; at = i; \}/.test(UI));
  t('굽기 요청: 영상 장에 글이 있는 줄만 자막으로 싣는다', /if\(p\.kind === 'video' && p\.subs && p\.subs\.some\(function\(c\)\{ return !!String\(c\.t \|\| ''\)\.trim\(\); \}\)\)\{\s*o\.subs = p\.subs\.filter\(function\(c\)\{ return !!String\(c\.t \|\| ''\)\.trim\(\); \}\);\s*o\.subStyle = p\.subSty \|\| \{\};/.test(UI));
  t('자막을 고치면 만든 결과물을 버린다 (옛 자막이 구워진 영상을 내보내지 않게)', /t\.addEventListener\('input', function\(\)\{ c\.t = t\.value; invalidate\(\); syncSubPreview\(\); \}\);/.test(UI) && /it\.subs = \(j\.cues \|\| \[\]\)\.map\([\s\S]{0,140}\);\s*invalidate\(\);/.test(UI));
}

  console.log('\npassed: ' + pass + '   failed: ' + fail);
  if (fail) { console.log('❌ insta-studio tests FAILED'); process.exit(1); }
  console.log('✅ insta-studio tests passed');
}

main().catch((e) => { console.error(e); process.exit(1); });
