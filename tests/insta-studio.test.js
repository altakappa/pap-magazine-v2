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
    t('흰 변형', /pepperit-mark-white\.png$/.test(BL.logoUrl('pepperit', 'white')));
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
    t('화면 스크림도 같은 2차 램프', /peak\*t\*t/.test(UI) && /peak \* t \* t/.test(COMP));
    t('왜 같아야 하는지 주석이 있다', /미리보기와 결과물이 다르다/.test(UI));
  }

  console.log('\n[8] 게시는 사람이 누를 때만 · 브랜드 게이트');
  {
    t('publish 가 brandLayout.canPublish 를 본다', /canPublish\(brandKey\)/.test(PUBLISH));
    t('막힐 때 사람이 읽을 문구를 준다', /brand_publish_unavailable/.test(PUBLISH)
      && /내려받아 인스타 앱에서 직접 올려/.test(PUBLISH));
    t('우리 결과물 URL 만 받는다', /function isOurOutput/.test(PUBLISH)
      && /storage\\\/v1\\\/object\\\/public\\\/media\\\/studio\\\/out\\\//.test(PUBLISH));
    t('요청마다 requireAdmin', /await requireAdmin\(req, res\)/.test(PUBLISH)
      && /await requireAdmin\(req, res\)/.test(RENDER)
      && /await requireAdmin\(req, res\)/.test(UPLOAD));
    t('게시 기록을 텔레그램에 남긴다', /스튜디오에서 인스타 게시/.test(PUBLISH));
    t('캡션 상한 2200', /MAX_CAPTION = 2200/.test(PUBLISH));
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
    t('로그인 복귀 주소가 /insta-studio', /encodeURIComponent\('\/insta-studio'\)/.test(UI));
    t('CSP 가 있다', /Content-Security-Policy/.test(UI));
    t('검색 제외', /noindex, nofollow/.test(UI));
    t('폰 우선 — safe-area 를 쓴다', /env\(safe-area-inset-bottom\)/.test(UI));
    t('설정이 바뀌면 결과물을 버린다', /function invalidate\(\)/.test(UI));
    t('서버 config 로 브랜드 표를 받는다', /\/api\/studio\/config/.test(UI));

    const v = JSON.parse(R('vercel.json'));
    const srcs = v.rewrites.map((r) => r.source);
    t('vercel 라우팅 /insta-studio', srcs.indexOf('/insta-studio') >= 0);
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
    ['PAP 검정 로고', 'pap',      'dark',  '4:5', 'frontend/pap-logo.png',          { w: 13.0, bottom: 3.8, cx: 50.0 }],
    ['페퍼릿 핑크',   'pepperit', 'pink',  '3:4', 'frontend/pepperit-mark-pink.png', { w: 22.6, left: 6.5, top: 4.4 }],
    ['페퍼릿 흰',     'pepperit', 'white', '3:4', 'frontend/pepperit-mark-white.png',{ w: 22.6, left: 6.5, top: 4.4 }],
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
  /* 스크림 세기는 PSD 에서 못 뽑았다 — 그 사실을 주석으로 남겨 두었는지 본다. */
  t('스크림 세기가 추정값임을 밝혀 둔다', /세기는 PSD 의 그라디언트 레이어를 꺼내지 못해/.test(R('api/_lib/brandLayout.js')));
}

  console.log('\npassed: ' + pass + '   failed: ' + fail);
  if (fail) { console.log('❌ insta-studio tests FAILED'); process.exit(1); }
  console.log('✅ insta-studio tests passed');
}

main().catch((e) => { console.error(e); process.exit(1); });
