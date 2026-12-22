'use strict';
/**
 * PAP · 페퍼릿 레이아웃 브랜드 레지스트리 — 인스타 스튜디오 (2026-12-07 신설)
 *
 * 도메니코: "PAP와 페퍼릿의 레이아웃을 이미지나 영상위에 얹어서 인스타그램에
 * 올리는 어플리케이션이야."
 *
 * 합성 엔진은 이미 다 있었다 — 이미지는 instaComposite(sharp), 영상은
 * videoOverlay(ffmpeg). 빠져 있던 건 "어느 브랜드로 얹느냐" 였다:
 * instaComposite 가 pap-logo-white.png 를 기본값으로 박아 두고 있었고,
 * 선택지가 아예 없었다. 이 파일이 그 하나뿐인 길을 표로 바꾼다.
 *
 * ── 게시 권한은 브랜드마다 다르다 ─────────────────────────────
 * 인스타 자격증명(IG_USER_ID / IG_ACCESS_TOKEN)은 @pap_magazine 한 쌍뿐이다.
 * 페퍼릿 계정 토큰은 없다 — 도메니코 2026-12-07: "게시는 에디터가 직접".
 * 그래서 페퍼릿은 canPublish=false 이고 결과물을 다운로드로만 내준다.
 * 나중에 페퍼릿 토큰이 생기면 이 표에 두 줄 더하는 일이 된다(아래 주석 참고).
 *
 * ⚠️ 자동 발행 경로는 여기에도, 스튜디오 어디에도 없다. 게시는 사람이 화면에서
 *    버튼을 눌렀을 때만 일어난다(api/studio/publish.js). CLAUDE.md 절대 규칙.
 */

const { NUM_RANGES } = require('./instaLogoSettings');

/* 캔버스 기준 폭. instaComposite 의 CANVAS_W 와 같은 값이어야 한다 —
   2026-11-02 도메니코 "이미지 전부 2160x2700 으로". */
const BASE_W = 2160;

/* 판형. 원본 템플릿(PSD)은 전부 1080 폭이고, 우리는 이미지 2배(2160)로 굽는다.
   videoW/videoH 는 영상용으로 따로 둔다: 영상을 2160 으로 재인코딩하면 함수
   시간이 몇 배로 뛰는데, 인스타는 어차피 1080 으로 다시 줄인다.
   3:4 를 추가한 이유 — 페퍼릿 현행 메인 템플릿이 1080×1440 이다. */
const ASPECTS = {
  '4:5':  { label: '4:5 피드',   W: BASE_W, H: 2700, videoW: 1080, videoH: 1350 },
  '3:4':  { label: '3:4',        W: BASE_W, H: 2880, videoW: 1080, videoH: 1440 },
  '1:1':  { label: '1:1 정방형', W: BASE_W, H: 2160, videoW: 1080, videoH: 1080 },
  '9:16': { label: '9:16 릴스',  W: BASE_W, H: 3840, videoW: 1080, videoH: 1920 },
};
const DEFAULT_ASPECT = '4:5';

/* 로고 자리. instaComposite._logoLayer 가 해석한다. */
const ANCHORS = ['bottom-center', 'bottom-left', 'top-left', 'top-center'];

/* 화면에서 조절하는, instaLogoSettings 에는 없는 값들의 범위. */
const EXTRA_RANGES = {
  padXPct:    { min: 0, max: 40 },
  scrimPct:   { min: 0, max: 100 },
  scrimAlpha: { min: 0, max: 100 },
  scrimKnee:  { min: 1, max: 100 },   // 화면에서 조절하지 않는다 — 브랜드 상수
};

/* 스크림 곡선 — PSD 의 Gradient 레이어를 꺼내 잰 모양 (2026-12-08).
   그라디언트는 띠 꼭대기에서 0 으로 시작해 S 자로 짙어지다가 **띠 중간쯤(무릎)
   에서 최대치에 닿고, 거기서 바닥까지는 평평하다.** 종전 t² 램프는 바닥에서만
   최대였다 — 글자가 놓이는 가운데는 원본보다 옅고 바닥은 원본보다 짙었다.

     a(t) = peak · smoothstep( min(1, t / knee) ^ 1.5 )      t: 0=띠 위, 1=바닥

   두 템플릿 모두 이 식 하나로 맞는다(실제 알파와의 최대 오차):
     PAP  (일반) 썸네일   knee 63%  peak 50%   0.008
     페퍼릿 Main 3:4      knee 55%  peak 50%   0.016
   재는 법: python3 scripts/layout-probe.py <PSD> --scrim */
const SCRIM_CURVE_P = 1.5;
/* pow 는 곡선이 얼마나 늦게 짙어지는지다. 피드 템플릿의 Gradient 는 1.5,
   PAP 릴스 템플릿의 '그림자' 레이어는 0.96(더 일찍 짙어진다). */
function scrimCurve(t, kneePct, pow) {
  const k = Math.max(1, Math.min(100, Number(kneePct) || 100)) / 100;
  const u = Math.pow(Math.min(1, Math.max(0, t / k)), Number(pow) > 0 ? Number(pow) : 1.5);
  return u * u * (3 - 2 * u);
}

function origin() {
  const raw = String(process.env.SITE_ORIGIN || process.env.NEXT_PUBLIC_SITE_URL || '').trim();
  const cleaned = raw.replace(/\/+$/, '');
  return /^https:\/\/[a-z0-9.-]+$/i.test(cleaned) ? cleaned : 'https://www.pap-magazine.com';
}

/* ── 브랜드 표 ───────────────────────────────────────────────────
   2026-12-08 — 숫자를 추측하지 않고 **원본 레이아웃 PSD 를 재서** 넣었다.
   (도메니코가 iCloud 레이아웃 폴더를 열어 주며 "레이아웃 디자인은 여기서
    파악하면 돼".)

     PAP · (일반) 썸네일.psd — 1080×1350
       로고   아래 가운데 · 글자 폭 13.0% · 아래 여백 3.8%
       스크림 아래 63.9%
       (본문 글자는 왼쪽 여백 8.3% — 글자 얹기는 아직 안 한다)

     페퍼릿 · [Pepperit]Main_3X4_2026.psd — 1080×1440
       로고   왼쪽 위 · 폭 22.6% · 왼쪽 6.5% · 위 4.4%
       스크림 아래 55.5%

   ⚠️ 로고 파일마다 투명 여백이 있고 없고가 달라, 같은 숫자가 다른 결과를
      뜻한다. 엔진의 pct·padPct 는 **파일 상자** 기준이고 PSD 수치는
      **글자** 기준이다. 그래서 변형마다 '그 파일로 PSD 와 같은 그림이 나오는'
      제 숫자를 들고 다닌다:
        PAP 흰  827×827(글자 715×443 가운데) → 폭 15 · 아래 1.0 → 글자 13.0% · 3.8%
        페퍼릿  227×68 (여백 없음)           → 폭 22.6 · 위 4.4 · 왼쪽 6.5 그대로
      tests/insta-studio.test.js 가 실제로 렌더해서 PSD 수치와 대조한다.

   스크림(아래 그라디언트)도 실측이다 — 2026-12-08 에 PSD 를 직접 풀어 Gradient
      레이어의 알파를 꺼냈다. 두 템플릿 모두 **검정 · 레이어 불투명도 50%** 이고
      (PAP 은 곱하기, 페퍼릿은 어둡게 — 검정이면 둘 다 "검정 쪽으로 50%" 와 같다)
      띠 중간에서 최대치에 닿아 바닥까지 평평하다(scrimCurve 주석).
      처음에는 PIL 로 레이어를 못 읽어 세기를 눈대중(PAP 70 · 페퍼릿 65)으로 두었는데,
      재 보니 바닥은 원본보다 짙고 글자 자리는 원본보다 옅었다.
      페퍼릿 PSD 에는 "그라디언트 불투명도 조정" 안내가 따로 있다 — 디자이너도
      사진에 따라 세기를 손본다는 뜻이라, 세기 슬라이더는 그대로 둔다. */
const BRANDS = {
  pap: {
    key: 'pap',
    label: 'PAP',
    logoVariants: {
      white: { file: '/pap-logo-white.png', pct: 15, padPct: 1.0, label: '흰 로고' },
      /* 2026-12-08 점검 — 여기 있던 '검정 로고'(/pap-logo.png)를 뺐다. 파일을 열어
         보니 그것도 **흰색**이었다(여백만 없는 같은 마크). 이름만 보고 검정이라
         적은 내 실수였고, 고르면 똑같은 흰 로고가 나왔다. 검정 PAP 로고 파일은
         레포에 없다 — 필요해지면 실제 파일을 넣고 그때 변형을 더한다. */
    },
    defaultVariant: 'white',
    defaults: {
      logoAnchor: 'bottom-center',
      padXPct: 0,           // 가운데 정렬이라 쓰이지 않는다
      /* 로고 농도 85 — 레이아웃 폴더의 logo.png(1080×1350 오버레이)를 재면 흰색
         알파 217/255 = 85.1% 다. 관리자 모달의 기존 기본값 85 와도 같다.
         2026-12-08 에 표를 다시 쓰면서 재지도 않고 100 으로 올려 놨던 것을
         점검에서 잡아 되돌렸다. */
      imgScale: 100, offsetX: 0, offsetY: 0, logoAlpha: 85, logoEnabled: true,
      scrimPct: 63.9, scrimAlpha: 50, scrimKnee: 63,
    },
    canPublish: true,
    igAccount: '@pap_magazine',
  },
  pepperit: {
    key: 'pepperit',
    label: 'Pepperit',
    /* 레이아웃 폴더의 마크를 쓴다 — 사진 위에서 읽히라고 흰 외곽선이 둘러져
       있고, 웹사이트용(frontend/pepperit-logo-*.png, 외곽선 없음)과 다르다. */
    logoVariants: {
      pink:  { file: '/pepperit-mark-pink.png',  pct: 22.6, padPct: 4.4, label: '핑크 로고' },
      /* 흰 로고(/pepperit-mark-white.png)는 뺐다 — 도메니코 2026-12-11: "페퍼릿은 흰로고는 사용하지 않으므로 삭제해줘".
         한 가지만 남아 화면의 로고 고르기 단추도 사라진다. 'white' 를 보내오면 핑크(기본)로 굽는다(pickVariant). */
    },
    defaultVariant: 'pink',
    defaults: {
      logoAnchor: 'top-left',
      padXPct: 6.5,         // PSD 실측: 왼쪽 여백 6.5%
      imgScale: 100, offsetX: 0, offsetY: 0, logoAlpha: 100, logoEnabled: true,
      scrimPct: 55.5, scrimAlpha: 50, scrimKnee: 55,
    },
    /* 게시 불가 — 이 계정의 토큰이 없다. 도메니코 2026-12-07 "게시는 에디터가
       직접". 토큰이 생기면 true 로 바꾸고 publish.js 가 브랜드별 자격증명을
       고르게 하면 된다. */
    canPublish: false,
    /* 2026-12-09 — '@pepperit.magazine' 로 적어 뒀는데 그런 계정은 없다. 실제 계정을
       열어 보고서야 알았다. 레포의 다른 41곳은 전부 @pepperitmag 이었다. */
    igAccount: '@pepperitmag',
  },
};
const DEFAULT_BRAND = 'pap';

/* ── 글자 조판 ───────────────────────────────────────────────────
   2026-12-08 — 템플릿의 본질은 사진+로고가 아니라 글자 배치다. 원본 PSD 의
   글자 레이어 bbox 에서 크기·행간·기준선을 **역산**했다(추측 아님):

     PAP · (일반) 썸네일.psd 1080×1350
       왼쪽 x=90
       국문 Pretendard-SemiBold 80px · 행간 86 · 자간 0
            (bbox 폭 814 → 80px 에서 817.5, 0.4% 차)
       영문 Inter-LightItalic   42px · 행간 50 · 자간 −40
            (bbox 폭 685 → 685.9, 0.1% 차 — 셀럽 썸네일 규격과 같은 값이다)
       → 영문 규격은 이전 세대 템플릿과 같고 국문만 64→80 으로 커졌다.

     페퍼릿 · Main_3X4_2026.psd 1080×1440
       왼쪽 x=82 · 국문 Paperlogy-7Bold 89px · 행간 98.3 · 자간 0
       가운데 정렬 변형도 있다(cx 49.8%).

   ⚠️ 기준선은 **아래에서부터** 재어 폭(W) 비율로 적는다. 세로 비율이 다른
      판형(9:16 등)에서도 로고와의 거리가 유지되게 하려는 것이다 — H 비율로
      적으면 긴 판형에서 글자가 로고 쪽으로 쏠린다.

   ⚠️ 아직 못 한 것: PAP 의 또 다른 배치(영문 크게 + 국문 작게, PSD 레이어
      '큰 영문'·'작은 국문')는 표본 문구를 몰라 크기를 역산하지 못했다.
      지금은 '국문 크게 + 영문 작게' 한 가지만 낸다. */
const TEXT = {
  pap: {
    xPct: 8.241,          // 펜 자리 89/1080 — 첫 글자 옆 여백 1px 을 더해 ink 가 PSD 의 x=90 에 온다
    maxWPct: 80,          // 글상자 폭 (celebThumb 의 860/1080 과 같은 자리)
    align: 'left',
    /* 글자 그림자 — 템플릿 글자 레이어의 드롭 섀도 값(검정 60% · 크기 100/1080).
       템플릿에서는 꺼져 있고(textLayer.withShadow 주석), 앱에서도 켤 때만 쓴다. */
    shadow: { opacity: 60, sizePct: 9.259 },
    blocks: [
      /* tail — 줄 수에 따라 자리가 달라진다 (2026-12-09).
         도메니코: "한글 제목이 한줄일때와 두줄일때에 따라서 영어와의 간격이 달라져야",
         "psd 파일을 열어서 일일히 확인해야하고 그게어렵다면 인스타 들어가서 여러가지 게시물을 보고".
         PSD 세 개에는 국문 두 줄 · 영문 두 줄 견본뿐이라 답이 없었다. 그래서 @pap_magazine 의
         실제 표지 33장을 재었다(1080×1350 기준, 글자 띠의 위–아래):
           국문 2 · 영문 2 (13장)  국문 780–850 · 866–936   영문 960–990 · 1010–1040   ← 템플릿
           국문 2 · 영문 1 ( 4장)  국문 830–898 · 916–984   영문 1008–1040
           국문 1 · 영문 1 ( 3장)  국문 916–986             영문 1010–1038
           국문 2 · 영문 없음 (2장) 국문 781–848 · 866–935   (템플릿 자리 그대로)
         읽으면: 글 뭉치는 **아래에 붙는다.** 영문의 마지막 줄이 늘 같은 자리(1010–1040)고,
         국문의 마지막 줄은 영문 첫 줄 바로 위다 — 국문 아래와 영문 위 사이가 늘 24px.
         그래서 영문이 한 줄이면 전부 영문 한 줄(50)만큼, 국문이 한 줄이면 국문이 한 줄(86)만큼
         더 내려온다. 종전에는 첫 줄 자리가 고정이라 한 줄짜리 제목에서 사이가 110px 까지 벌어졌다.
         국문 1 · 영문 2 는 33장 안에 없었다 — 같은 규칙을 적용한다(국문이 866–936 자리).
         9:16(릴스)은 재지 못했다. 같은 규칙을 쓴다.
         celebThumb 은 같은 문제를 제목을 억지로 두 줄로 쪼개 피했다(MIN_LINES=2). */
      { key: 'ko', font: 'ko', pxPct: 7.407, leadPct: 7.963, trackEm: 0,
        fromBottomPct: 46.97, maxLines: 2, label: '국문', tail: true },
      { key: 'en', font: 'en', pxPct: 3.889, leadPct: 4.630, trackEm: -40,
        fromBottomPct: 33.43, maxLines: 2, label: '영문', tail: true },
    ],
  },
  pepperit: {
    xPct: 7.314,          // 펜 자리 79/1080 — 첫 글자 옆 여백을 더해 ink 가 PSD 의 x=82 에 온다
    maxWPct: 80,
    align: 'left',
    /* 제목의 일부를 분홍으로 칠한다. 색은 템플릿의 '텍스트 하이라이트 컬러' 폴더에
       든 레이어 이름(ff98b9)이고, 합성본의 "제니" 글자를 재도 RGB(255,152,185) 로 같다. */
    highlight: { color: '#ff98b9', label: '분홍 강조' },
    /* 글자 그림자 — 페퍼릿 템플릿 값(검정 50% · 크기 200/1080). 템플릿에서는 꺼져 있다. */
    shadow: { opacity: 50, sizePct: 18.519 },
    /* 2026-12-08 — 글꼴을 두 번 고쳤다.
       ① 처음엔 레포에 있던 Pretendard-SemiBold 로 폭만 맞춰 뒀다. 도메니코가
          "페퍼릿은 글자가 다르지 않아?" 라고 짚었고, 맞았다.
       ② 폰트 폴더 후보 중 NotoSansKR-Black 이 가장 가까워 그걸로 바꿨는데
          (획밀도차 0.039), 도메니코가 "페이퍼로지" 라고 알려 주며 폰트를 폴더에
          올렸다. 다시 재니 Paperlogy-7Bold 가 0.0061 — PAP 의 Pretendard(0.0063)
          와 같은 수준의 일치다. 후보에 없는 글꼴은 도구가 맞힐 수 없다.
       크기는 폭으로도(88.55·88.56) 높이로도(89.32·89.22) 89px 로 모이고,
       그때 남는 자간은 0.4px 로 반올림 수준이라 0 으로 둔다.
       ③ 2026-12-09 — 89px 로는 오른쪽 변이 7px 안쪽에 왔고, 그걸 "포토샵 커닝"
          탓으로 적어 뒀었다. 실제로 그려 네 변을 한꺼번에 맞추는 식으로 다시 푸니
          90.3px · 행간 97.7 에서 네 변이 전부 0px 로 맞는다 — 커닝이 아니라 크기를
          1px 작게 잡은 것이었다. */
    blocks: [
      { key: 'ko', font: 'paperlogy', pxPct: 8.359, leadPct: 9.045, trackEm: 0,
        /* tail(2026-12-22) — 한 줄이면 두 줄 자리의 아랫줄에 쓴다. 도메니코: "제목 두줄이 맥시멈인데 한줄로 썼을 경우에는
           두줄중 위가 아닌 아래에 쓰여져야해". 종전에는 재지 않은 것이라 윗줄에 두었다. */
        fromBottomPct: 27.817, maxLines: 2, label: '국문', tail: true },
    ],
  },
};



/* ── 판형(과 매체)마다 자리가 달라지는 템플릿 ─────────────────────────────
   2026-12-09 — 9:16 을 피드 판형의 숫자 그대로 냈더니 릴스에서 틀렸다.
   릴스 화면은 위아래를 인스타 UI 가 덮어서, 템플릿이 로고와 제목을 **안쪽으로
   들여놓는다.** 피드용 숫자를 그대로 쓰면 로고는 맨 위/맨 아래에 붙어 UI 밑에
   깔린다. 페퍼릿 인스타(@pepperitmag)의 실제 릴스를 재서 확인했다 —
   로고 위 15.8% · 제목 아래 22.9%, 템플릿과 같고 앱(4.4% · 10.3%)과 달랐다.

   여기 적힌 값은 전부 `outputs_scratch/studio-proof/_solve.js` 방식으로 풀었다:
   템플릿의 레이어 bbox 를 목표로 두고 실제로 그려 네 변이 맞을 때까지 좁힌다.
   tests/insta-studio.test.js [18] 이 같은 bbox 로 다시 대조한다.

     페퍼릿 9:16  [Pepperit]Main_9X16_2026.psd  — 로고·제목 자리만 다르다(크기는 3:4 와 같다)
     PAP 9:16 사진 (릴스) 커버용.psd            — 피드보다 6% 크고 왼쪽 여백이 좁다
     PAP 9:16 영상 (릴스) 본문용.psd            — 피드보다 7% 작고 사방으로 더 들여놓는다

   PAP 릴스의 그라디언트는 'Gradient' 가 아니라 '그림자' 레이어다: 검정 70%, 위에서
   28% 지점부터. ⚠️ 이 레이어는 가운데가 가장자리보다 옅다(같은 높이에서 0.55 대
   0.70). 우리는 가로로 균일한 띠만 그리므로 **행 평균**에 맞췄다 — 가운데는
   원본보다 조금 짙고 가장자리는 조금 옅다.

   매체를 가리는 이유: 9:16 사진은 릴스 커버·스토리로, 9:16 영상은 릴스 본문으로
   올라간다. 템플릿이 둘을 따로 두었으니 앱도 따로 쓴다. */
const LAYOUTS = {
  pap: {
    '9:16': {
      image: {
        logoPct: 15.92, padPct: 13.39,
        /* 커버용의 그림자는 본문용보다 옅다 — 도메니코가 2026-12-11 에 보내 준 실제 커버 그림(투명 PNG, "그라데이션은 이것
           기준으로 해줘")에 맞췄다: 검정 38.5%, 행 평균 곡선에 맞춘 knee 61 · pow 0.92 (최대 차이 0.013).
           폴더의 '(릴스) 커버용.psd' 안 그림자 레이어는 본문용과 같은 70% 로 저장돼 있다 — 내보낼 때 옅게 한 것이 실제 쓰는 값이다.
           그 전까지는 본문용과 같은 70 · 62 · 0.96 이었다. */
        /* scrimShape — 그림자의 **모양**(2026-12-11. 도메니코: "그것까지 똑같이 만들어줘"). 이 그림자는 가로로 고른 띠가 아니라
           가운데가 가장자리보다 옅은 둥근 모양이다. 보내 준 커버 그림에서 글자 · 로고 자리를 메워 떠낸 그림
           (api/_assets/shade/<이름>.png · 화면용 사본 frontend/studio-shade/)을 띠 자리에 늘려 얹고, 세기(scrimAlpha)를 곱한다.
           커버 그림의 그림자는 위에서 27% (519/1920) 부터라 띠 높이가 73% 다. knee · pow 는 그림을 못 읽었을 때의 대비용. */
        scrimPct: 73.0, scrimAlpha: 38.5, scrimKnee: 61, scrimPow: 0.92, scrimShape: 'pap-reel-shade-cover',
        text: { xPct: 5.556, maxWPct: 86, blocks: {
          ko: { pxPct: 7.881, leadPct: 8.472, fromBottomPct: 72.526 },
          en: { pxPct: 4.139, leadPct: 4.928, fromBottomPct: 58.060 },
        } },
      },
      video: {
        logoPct: 13.18, padPct: 18.02,
        /* 본문용의 모양은 PSD 의 '그림자' 레이어 그대로다(보내 준 릴스 본문 그림과 화소 단위로 같다). */
        scrimPct: 71.8, scrimAlpha: 70, scrimKnee: 62, scrimPow: 0.96, scrimShape: 'pap-reel-shade-body',
        text: { xPct: 10.926, maxWPct: 78, blocks: {
          ko: { pxPct: 6.915, leadPct: 7.619, fromBottomPct: 74.470 },
          en: { pxPct: 3.639, leadPct: 4.332, fromBottomPct: 61.763 },
        } },
      },
    },
  },
  pepperit: {
    '9:16': {
      all: {
        padPct: 15.78, scrimPct: 54.2,
        text: { xPct: 7.407, blocks: { ko: { leadPct: 8.953, fromBottomPct: 50.132 } } },
      },
    },
  },
};

/** 그 브랜드·판형·매체에만 해당하는 값. 없으면 빈 객체(브랜드 기본값을 쓴다). */
function layoutFor(brandKey, aspect, media) {
  const byAspect = (LAYOUTS[brandKey] || {})[aspect] || {};
  return { ...(byAspect.all || {}), ...(byAspect[media === 'video' ? 'video' : 'image'] || {}) };
}

/* 브랜드 기본 판형 — 페퍼릿 현행 메인은 3:4 다. */
const BRAND_ASPECT = { pap: '4:5', pepperit: '3:4' };

function listBrands() {
  return Object.keys(BRANDS).map((k) => {
    const b = BRANDS[k];
    return {
      key: k,
      label: b.label,
      canPublish: b.canPublish,
      igAccount: b.igAccount,
      defaultVariant: b.defaultVariant,
      defaultAspect: BRAND_ASPECT[k] || DEFAULT_ASPECT,
      /* 변형마다 제 pct 를 들고 간다 — 파일의 여백 유무가 달라서다. */
      logoVariants: Object.keys(b.logoVariants).map((v) => ({
        key: v, label: b.logoVariants[v].label, file: b.logoVariants[v].file,
        pct: b.logoVariants[v].pct, padPct: b.logoVariants[v].padPct,
      })),
      defaults: { ...b.defaults },
      /* 판형·매체별 자리 — 화면이 판형을 바꿀 때 슬라이더를 이 값으로 옮긴다. */
      layouts: JSON.parse(JSON.stringify(LAYOUTS[k] || {})),
      text: TEXT[k] ? JSON.parse(JSON.stringify(TEXT[k])) : null,
    };
  });
}

function getBrand(key) {
  const k = String(key || '').toLowerCase();
  return BRANDS[k] || null;
}

/** 이 브랜드로 우리가 직접 게시할 수 있나. 모르는 브랜드는 당연히 false. */
function canPublish(key) {
  const b = getBrand(key);
  return !!(b && b.canPublish);
}

function listAspects() {
  return Object.keys(ASPECTS).map((k) => ({ key: k, label: ASPECTS[k].label }));
}

/** 브랜드의 로고 변형 하나를 고른다. 모르는 변형은 그 브랜드의 기본 변형. */
function pickVariant(brandKey, variant) {
  const b = getBrand(brandKey) || BRANDS[DEFAULT_BRAND];
  const v = String(variant || '');
  return b.logoVariants[v] ? b.logoVariants[v] : b.logoVariants[b.defaultVariant];
}

/** 브랜드 + 변형 → 로고 절대 URL. */
function logoUrl(brandKey, variant) {
  return origin() + pickVariant(brandKey, variant).file;
}

function clamp(v, range, fallback) {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.max(range.min, Math.min(range.max, v));
}

/**
 * 화면에서 온 조절값 → 합성 엔진이 받는 opts.
 *
 * 클램프 범위는 instaLogoSettings.NUM_RANGES 를 그대로 쓴다 — 관리자 모달과
 * 같은 한계를 쓰지 않으면 한쪽에서 통과한 값이 다른 쪽에서 잘린다.
 * 거기에 없는 값(padXPct·scrimPct·scrimAlpha)만 EXTRA_RANGES 로 잡는다.
 *
 * @param {object} input { brand, aspect, media, logoVariant, logoAnchor,
 *                         logoPct, padPct, padXPct, imgScale, offsetX, offsetY,
 *                         logoAlpha, logoEnabled, scrimPct, scrimAlpha }
 */
function resolveStudioOpts(input) {
  const i = (input && typeof input === 'object') ? input : {};
  const brandKey = getBrand(i.brand) ? String(i.brand).toLowerCase() : DEFAULT_BRAND;
  const b = BRANDS[brandKey];
  const aspect = ASPECTS[i.aspect] ? i.aspect : (BRAND_ASPECT[brandKey] || DEFAULT_ASPECT);
  const media = i.media === 'video' ? 'video' : 'image';
  const A = ASPECTS[aspect];
  const d = b.defaults;
  const variant = pickVariant(brandKey, i.logoVariant);
  /* layoutMedia: 자리를 어느 매체의 것으로 잡을지. 보통은 매체와 같다.
     한 게시물에 사진과 영상을 섞으면(2026-12-09) 영상 장도 **사진 장과 같은 자리**여야 넘겨 볼 때
     로고와 제목이 튀지 않는다 — 그때 화면이 media:'video', layoutMedia:'image' 로 보낸다.
     (PAP 9:16 만 사진과 영상의 자리가 다르다: 커버용 / 본문용.) */
  const layoutMedia = (i.layoutMedia === 'image' || i.layoutMedia === 'video') ? i.layoutMedia : media;
  const ov = layoutFor(brandKey, aspect, layoutMedia);
  const dflt = (key, fallback) => (typeof ov[key] === 'number' ? ov[key] : fallback);

  return {
    brand: brandKey,
    aspect,
    media,
    logoUrl: origin() + variant.file,
    logoAnchor: ANCHORS.indexOf(i.logoAnchor) >= 0 ? i.logoAnchor : d.logoAnchor,
    W: media === 'video' ? A.videoW : A.W,
    H: media === 'video' ? A.videoH : A.H,
    /* 로고 폭의 기본값은 변형이 정한다(파일 여백 차이 때문). */
    logoPct:    clamp(i.logoPct,    NUM_RANGES.logoPct,   dflt('logoPct', variant.pct)),
    padPct:     clamp(i.padPct,     NUM_RANGES.padPct,    dflt('padPct', variant.padPct)),
    padXPct:    clamp(i.padXPct,    EXTRA_RANGES.padXPct, d.padXPct),
    imgScale:   clamp(i.imgScale,   NUM_RANGES.imgScale,  d.imgScale),
    offsetX:    clamp(i.offsetX,    NUM_RANGES.offsetX,   d.offsetX),
    offsetY:    clamp(i.offsetY,    NUM_RANGES.offsetY,   d.offsetY),
    logoAlpha:  clamp(i.logoAlpha,  NUM_RANGES.logoAlpha, d.logoAlpha),
    scrimPct:   clamp(i.scrimPct,   EXTRA_RANGES.scrimPct,   dflt('scrimPct', d.scrimPct)),
    scrimAlpha: clamp(i.scrimAlpha, EXTRA_RANGES.scrimAlpha, dflt('scrimAlpha', d.scrimAlpha)),
    /* 무릎은 화면에서 받지 않는다 — 템플릿의 모양이지 편집자가 고를 값이 아니다. */
    scrimKnee:  clamp(dflt('scrimKnee', d.scrimKnee),  EXTRA_RANGES.scrimKnee,  100),
    scrimPow:   dflt('scrimPow', SCRIM_CURVE_P),
    /* 그림자의 모양 — 자리(템플릿)가 정한다. 화면에서 받지 않는다. */
    scrimShape: (typeof ov.scrimShape === 'string' && /^[a-z0-9-]+$/.test(ov.scrimShape)) ? ov.scrimShape : '',
    logoEnabled: i.logoEnabled === false ? false : true,
    text: resolveText(brandKey, i, media === 'video' ? A.videoW : A.W, media === 'video' ? A.videoH : A.H, ov.text),
  };
}

/**
 * 한 장의 사진 자리(확대·좌우·위아래).
 * 2026-12-09 부터 장마다 따로 잡는다 — 전에는 한 값이 모든 장에 걸렸다. 열 장을 올리면
 * 사진마다 인물 자리가 달라 한 값으로는 맞출 수 없다. 범위는 표지와 같다(NUM_RANGES).
 * 장이 값을 안 보내면 fallback(요청 전체의 값)을 쓴다 — 옛 화면이 보낸 요청도 그대로 통한다.
 */
function clampAdj(adj, fallback) {
  const a = (adj && typeof adj === 'object') ? adj : {};
  const f = fallback || {};
  return {
    imgScale: clamp(a.imgScale, NUM_RANGES.imgScale, f.imgScale),
    offsetX:  clamp(a.offsetX,  NUM_RANGES.offsetX,  f.offsetX),
    offsetY:  clamp(a.offsetY,  NUM_RANGES.offsetY,  f.offsetY),
  };
}

/**
 * 글자 블록을 실제 픽셀 좌표로 편다.
 * 크기·행간·여백은 전부 **폭(W) 비율**이고 기준선만 아래에서 재므로,
 * 판형이 바뀌어도 로고와의 관계가 유지된다.
 *
 * @returns {{enabled:boolean, align:string, blocks:Array}}
 */
const MAX_HIGHLIGHT_TERMS = 6;
function parseHighlight(v) {
  const list = Array.isArray(v) ? v : String(v == null ? '' : v).split(/[,\n，、]/);
  return list.map((t) => String(t == null ? '' : t).trim().slice(0, 40)).filter(Boolean).slice(0, MAX_HIGHLIGHT_TERMS);
}

function resolveText(brandKey, i, W, H, ovText) {
  const base = TEXT[brandKey];
  /* 판형별 덮어쓰기(LAYOUTS)를 얹는다 — 없는 값은 브랜드 기본 조판 그대로. */
  const o = (ovText && typeof ovText === 'object') ? ovText : {};
  const spec = base && {
    ...base,
    xPct: typeof o.xPct === 'number' ? o.xPct : base.xPct,
    maxWPct: typeof o.maxWPct === 'number' ? o.maxWPct : base.maxWPct,
    blocks: base.blocks.map((b) => ({ ...b, ...((o.blocks || {})[b.key] || {}) })),
  };
  const on = !!(i && i.textEnabled) && !!spec;
  const align = (i && i.textAlign === 'center') ? 'center' : ((spec && spec.align) || 'left');
  if (!spec) return { enabled: false, align, blocks: [], shadow: null };

  const values = (i && typeof i.text === 'object' && i.text) ? i.text : {};
  /* 강조할 말 — 쉼표나 줄바꿈으로 여러 개. 강조색이 없는 브랜드(PAP)는 무시한다. */
  const hl = spec.highlight ? parseHighlight(i && i.textHighlight) : [];
  const maxW = W * (spec.maxWPct / 100);
  const x = align === 'center' ? (W / 2) : W * (spec.xPct / 100);

  const blocks = spec.blocks.map((b) => ({
    key: b.key,
    label: b.label,
    font: b.font,
    text: String(values[b.key] == null ? '' : values[b.key]).slice(0, 300),
    x,
    align,
    maxW,
    maxLines: b.maxLines,
    px: W * (b.pxPct / 100),
    lead: W * (b.leadPct / 100),
    trackEm: b.trackEm,
    baseline: H - W * (b.fromBottomPct / 100),
    highlight: hl,
    highlightColor: spec.highlight ? spec.highlight.color : undefined,
  }));
  /* 글 꾸미기(2026-12-14) — 제목도 칸(ko · en)마다 크기 · 색 · 정렬 · 글꼴 · 강조 · 옮김 · 그림자를 덮어쓴다(textLayer.styleBlock).
     안 건드리면 아래는 아무 일도 하지 않는다. rise: 키운 블록이 위로 자란 만큼 — 그 위 블록을 같이 올린다. */
  const TLs = require('./textLayer');
  const sty = TLs.cleanStyle(i && i.textStyle), rise = {}, lead0 = {};
  blocks.forEach((blk) => {
    const st = sty[blk.key];
    if (!st) return;
    const px0 = blk.px;
    lead0[blk.key] = blk.lead;
    TLs.styleBlock(blk, st, W / 1080);
    rise[blk.key] = (blk.px - px0) * 0.75;
  });
  /* 아래에 붙는 뭉치(tail): 아래 블록부터 올라가며, 줄이 모자란 만큼 내린다. 아래 블록이 내려간
     만큼 위 블록도 같이 내려간다(사이를 지킨다). 줄 수는 실제 조판으로 센다 — 자동 줄바꿈으로
     두 줄이 되는 제목을 한 줄로 잘못 세면 안 된다. 글이 없는 블록은 건너뛴다. */
  let drop = 0;
  for (let k = spec.blocks.length - 1; k >= 0; k--) {
    const b = spec.blocks[k], blk = blocks[k];
    if (!b.tail || !blk.text.trim()) continue;
    const n = require('./textLayer').layoutBlock({ ...blk, baseline: 0 }).lines.length;
    if (lead0[b.key] === undefined) {
      if (n > 0 && n < b.maxLines) drop += (b.maxLines - n) * blk.lead;
    } else if (n > 0) {
      /* 꾸민 블록 — 마지막 줄이 틀의 마지막 줄 자리에 오게 첫 줄을 잡는다(줄 간격이 달라졌고, 줄이 한도를 넘을 수도 있다). */
      drop += (b.maxLines - 1) * lead0[b.key] - (n - 1) * blk.lead;
    }
    blk.baseline += drop;
    if (rise[b.key]) drop -= rise[b.key];                 // 키운 만큼 위로 자랐다 — 그 위 블록을 같이 올린다
  }
  /* 글자 그림자는 켰을 때만. 포토샵의 '크기' 를 가우시안 σ = 크기/2 로 옮긴다. */
  const shadow = (i && i.textShadow === true && spec.shadow)
    ? { opacity: spec.shadow.opacity, sigma: W * (spec.shadow.sizePct / 100) / 2 }
    : null;
  return { enabled: on, align, blocks, shadow };
}

module.exports = {
  BRANDS, ASPECTS, ANCHORS, EXTRA_RANGES, BASE_W, BRAND_ASPECT,
  DEFAULT_BRAND, DEFAULT_ASPECT,
  TEXT,
  listBrands, listAspects, getBrand, canPublish, logoUrl, pickVariant, resolveStudioOpts, resolveText, clampAdj,
  scrimCurve, SCRIM_CURVE_P, LAYOUTS, layoutFor, parseHighlight,
};
