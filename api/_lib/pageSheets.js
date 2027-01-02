/**
 * pageSheets — 레이아웃 폴더의 나머지 틀을 **표(spec)로** 옮긴 것
 * ────────────────────────────────────────────────────────────────────────────
 * 도메니코 2026-12-09: "심볼로고는 빼도돼 그것만 빼고 전부 적용해줘".
 *
 * pageTemplates 의 틀 일곱 개는 하나하나 손으로 짰다. 남은 PSD 가 열다섯 개라 같은 식으로는
 * 못 한다 — 그래서 틀을 **값의 표**로 적고 그리는 손은 하나만 둔다(layersSheet).
 *
 *   shades  어두운 막. PSD 의 '그림자' 레이어를 **마스크까지 곱해** 행마다 잰 곡선 [[y, 농도], …].
 *           (마스크를 빼고 읽으면 네모난 판으로 보인다 — 처음에 그렇게 읽었다가 합성본 ÷ 사진으로 바로잡았다.)
 *   stacks  글 뭉치. 블록 사이 간격(gap = 앞 블록 마지막 줄 기준선 → 이 블록 첫 줄 기준선)이 고정이고
 *           뭉치 전체가 한 블록의 한 줄(hold)에 매달린다. 줄 수가 바뀌면 그 줄을 기준으로 위아래로 자란다.
 *   thumb   썸네일로 쓰는 틀 — 화면이 맨 처음 '썸네일 틀' 목록에 견본 그림과 함께 내놓는다.
 *   pin     판형이 달라질 때 어디에 붙나 — top · bottom · mid. 틀은 1080 폭(H0 = 1350 또는 1920)에서 쟀다.
 *
 * 글자 값(글꼴 · 크기 · 행간 · 자간 · 세로 배율 · 자리)은 PSD 글자 레이어에서 읽고,
 * 견본 글을 우리 엔진으로 그려 PSD 의 잉크 자리와 맞췄다(대개 0~2px). 자간은 '모두 대문자' 일 때
 * 포토샵이 더 벌려서, 줄 폭이 맞도록 다시 맞춘 값이다(예: PSD -60 → -49.7).
 *
 * 심볼 로고(아래 가운데 동그라미)는 넣지 않는다 — 위 요청대로.
 */

const fs = require('fs');
const path = require('path');
const TL = require('./textLayer');

const ASSETS = path.join(__dirname, '..', '_assets');
function sharp(...args) { return require('sharp')(...args); }

const RED = [151, 22, 22];

/* 한 줄짜리 설명: f 칸 이름 · font/fb 글꼴과 한글 대역 · px/lead/tr/sy 크기 · 행간 · 자간 · 세로 배율
   · x 자리(정렬에 따라 왼쪽 끝/가운데/오른쪽 끝) · w 상자 폭 · n 최대 줄 · gap 앞 블록과의 간격
   · fit 한 줄이 넘치면 글자를 줄여 맞춘다 · jl 마지막 줄도 양쪽 맞춤. */
const SHEETS = {
  pap: {
    /* (시사) 썸네일.psb — '한글 + 한글' 폴더. 제목 한 줄 + 양쪽 맞춤 설명. */
    news: {
      label: '시사 썸네일', short: '시사썸', group: '시사', H0: 1350, thumb: true,
      fields: [
        { key: 'title', label: '제목 · 2줄까지', rows: 2, placeholder: '나나 자택에 흉기 강도 침입' },
        { key: 'desc', label: '설명 · 4줄까지', rows: 4, placeholder: '사건을 두세 줄로 풀어 적어 주세요' },
      ],
      shades: [{ pin: 'bottom', pts: [[481, 0], [548, 0.019], [609, 0.049], [681, 0.103], [814, 0.23], [939, 0.284], [1028, 0.302], [1350, 0.302]] }],
      stacks: [{ pin: 'bottom', hold: 'desc', y: 990, items: [
        /* 한글이 없는 글은 PSD 의 영문 폴더 값으로 나간다('영문 + 영문' · '한글 + 영문' · '영문 + 한글' 은 이 둘의 조합이다):
           제목 Inter Bold 대문자 · 세로 130% · 모두 맞춤(낱말이 폭에 퍼진다), 설명 Inter Light Italic 왼쪽 정렬. */
        { f: 'title', font: 'pretendardBold', px: 64, lead: 70, align: 'justify', x: 96, w: 888.4, n: 2,
          en: { font: 'interBold', fb: 'pretendardBold', px: 58, lead: 68, tr: -80, sy: 1.3, caps: true, jl: true, x: 99, w: 883.3, dy: 5 } },
        { f: 'desc', font: 'pretendardRegular', px: 32, lead: 42, align: 'justify', x: 99, w: 884.3, n: 4, gap: 67,
          en: { font: 'en', fb: 'pretendardRegular', tr: -40, align: 'left', w: 882.8, dy: -7 } },
      ] }],
    },
    /* (시사, 컬쳐) 썸네일 및 내용.psb — '커버 / 국문 + 영문'. 사진 전체 검정 60% + 위쪽 막. */
    culture: {
      label: '시사·컬쳐 커버', short: '컬쳐', group: '시사', H0: 1350, thumb: true,
      fields: [
        { key: 'ko', label: '제목 · 2줄까지', rows: 2, placeholder: '슈퍼히어로는 지겨운데,\n왜 스파이더맨은 살아남았을까' },
        { key: 'en', label: '영문 제목 · 2줄까지', rows: 2, placeholder: 'English title', from: 'ko' },
        { key: 'big', label: '크게 나갈 쪽', rows: 1, type: 'choice', options: [{ key: 'en', label: '영문 크게' }, { key: 'ko', label: '국문 크게' }] },
      ],
      choice: 'big',
      shades: [
        { pin: 'top', pts: [[0, 0.6], [1350, 0.6]], fill: true },
        { pin: 'top', pts: [[0, 0.851], [304, 0.851], [349, 0.834], [397, 0.798], [455, 0.733], [516, 0.65], [540, 0.589], [620, 0.364], [652, 0.28], [689, 0.195], [721, 0.135], [750, 0.09], [782, 0.051], [811, 0.025], [846, 0]] },
      ],
      by: {
        ko: { stacks: [{ pin: 'top', hold: 'ko', y: 208, items: [
          { f: 'ko', font: 'ko', px: 64, lead: 78, x: 99, w: 880, n: 2 },
          { f: 'en', font: 'en', fb: 'pretendardRegular', px: 42, lead: 50, tr: -40, x: 100, w: 880, n: 2, gap: 60 },
        ] }] },
        /* '커버 / 영문 + 국문' 폴더 — 국문이 위에 작게 한 줄, 영문이 아래에 크게(대문자). */
        en: { stacks: [{ pin: 'top', hold: 'ko', y: 191.5, items: [
          { f: 'ko', font: 'pretendardRegular', px: 44, lead: 78, x: 98, w: 880, n: 1, fit: true },
          { f: 'en', font: 'interSemiBold', fb: 'pretendardBold', px: 64, lead: 74, tr: -26.8, caps: true, x: 99, w: 866.2, n: 2, gap: 82.5 },
        ] }] },
      },
    },
    /* Backstage.psd — 가운데 큰 낱말을 괄호가 감싼다. 괄호는 따로 놓인 글자 레이어다(크기 · 기준선이 다르다). */
    backstage: {
      label: '백스테이지', short: '백스', group: '패션위크', H0: 1350, thumb: true,
      fields: [
        { key: 'word', label: '큰 글자 (대문자로 나가요)', rows: 1, type: 'line', placeholder: 'Backstage' },
        { key: 'line1', label: '윗줄 · 기울임', rows: 1, type: 'line', placeholder: 'MFW Men’s 2027 s/s' },
        { key: 'line2', label: '아랫줄 · 굵게', rows: 1, type: 'line', placeholder: 'Iris van Herpen' },
      ],
      shades: [{ pin: 'top', pts: [[0, 0.2], [1350, 0.2]], fill: true }],
      stacks: [{ pin: 'mid', hold: 'word', y: 752, items: [
        { f: 'word', font: 'interBlack', fb: 'pretendardBold', px: 133.01, lead: 213, tr: -49.7, sy: 1.579, caps: true, align: 'center', x: 539.5, w: 800, n: 1, fit: true,
          wrap: { l: '(', r: ')', px: 133.01, sy: 1.276, dy: -22.5, gapL: 7, gapR: 7 } },
        { f: 'line1', font: 'interItalic', fb: 'pretendardRegular', px: 39.6, lead: 44, tr: -32.6, sy: 1.111, caps: true, align: 'center', x: 540, w: 900, n: 1, gap: 248 },
        { f: 'line2', font: 'interExtraBold', fb: 'pretendardBold', px: 39.6, lead: 44, tr: -25.6, sy: 1.111, caps: true, align: 'center', x: 540, w: 900, n: 1, gap: 44 },
      ] }],
    },
    /* Runway.psd — 왼쪽 큰 글자(MFW · PFW) + 기울임 두 줄. 사진 레이어가 70% 다 = 검정 30%. */
    runway: {
      label: '런웨이', short: '런웨이', group: '패션위크', H0: 1350, thumb: true,
      fields: [
        { key: 'word', label: '큰 글자 (대문자로 나가요)', rows: 1, type: 'line', placeholder: 'MFW' },
        { key: 'sub', label: '아래 글 · 2줄까지', rows: 2, placeholder: 'Men’s 2027 s/s\nIris van Herpen' },
      ],
      shades: [{ pin: 'top', pts: [[0, 0.3], [1350, 0.3]], fill: true }],
      stacks: [{ pin: 'mid', hold: 'word', y: 826, items: [
        { f: 'word', font: 'interBold', fb: 'pretendardBold', px: 177.35, lead: 213, tr: -43.1, sy: 1.579, caps: true, x: 87, w: 900, n: 1, fit: true },
        { f: 'sub', font: 'en', fb: 'pretendardRegular', px: 39.6, lead: 44, tr: -29.7, sy: 1.111, caps: true, x: 96, w: 900, n: 2, gap: 58 },
      ] }],
    },
    /* (패션위크) TOP5.psb — 위 한 줄 · 가운데 큰 글자 · 아래 브랜드 이름. 위아래 줄은 '모두 맞춤'(낱말이 폭에 퍼진다). */
    top5: {
      label: '패션위크 TOP5', short: 'TOP5', group: '패션위크', H0: 1350, thumb: true,
      fields: [
        { key: 'top', label: '윗줄 (낱말이 폭에 퍼져요)', rows: 1, type: 'line', placeholder: 'Men’s FW 2026 Day1' },
        { key: 'word', label: '큰 글자', rows: 1, type: 'line', placeholder: 'MFW' },
        { key: 'brands', label: '브랜드 · 3줄까지', rows: 2, placeholder: 'Prada Giorgio Armani Versace\nDolce & Gabbana Bottega Veneta' },
      ],
      shades: [
        { pin: 'top', pts: [[0, 0.2], [248, 0.2], [309, 0.191], [415, 0.153], [520, 0.067], [574, 0.033], [622, 0.013], [675, 0]] },
        { pin: 'bottom', pts: [[675, 0], [727, 0.013], [775, 0.033], [829, 0.067], [934, 0.153], [1040, 0.191], [1101, 0.2], [1350, 0.2]] },
      ],
      stacks: [
        { pin: 'top', hold: 'top', y: 294, items: [
          { f: 'top', font: 'interMedium', fb: 'pretendardMedium', px: 48, lead: 54, tr: -40, caps: true, align: 'justify', jl: true, x: 99, w: 881.5, n: 1 }] },
        { pin: 'mid', hold: 'word', y: 768.5, items: [
          { f: 'word', font: 'interSemiBold', fb: 'pretendardBold', px: 197.41, lead: 131, tr: -64.8, sy: 1.31, caps: true, align: 'center', x: 538, w: 900, n: 1, fit: true }] },
        { pin: 'bottom', hold: 'brands', y: 1030, items: [
          { f: 'brands', font: 'interMedium', fb: 'pretendardMedium', px: 48, lead: 54, tr: -40, caps: true, align: 'justify', jl: true, x: 99, w: 882.3, n: 3 }] },
      ],
    },
    /* (시사).psb — 큰 영문 제목 + 가운데 본문. R = 빨간 바탕, B = 사진에 검정 60%. */
    issue: {
      label: '시사 (큰 제목)', short: '시사', group: '시사', H0: 1350, thumb: true, choice: 'bg',
      fields: [
        { key: 'title', label: '큰 제목 · 3줄까지 (대문자로 나가요)', rows: 3, placeholder: 'The\nTension\nFencing' },
        { key: 'body', label: '본문 · 5줄까지', rows: 3, placeholder: '가운데 정렬로 나가는 짧은 본문' },
        { key: 'bg', label: '바탕', rows: 1, type: 'choice', options: [{ key: 'photo', label: '사진 + 어둡게' }, { key: 'red', label: '빨강' }] },
      ],
      by: {
        red: { shades: [{ pin: 'top', pts: [[0, 1], [1350, 1]], fill: true, color: [121, 18, 18] }] },   // 합성본의 빨강(151,22,22 에 검정 20%)
        photo: { shades: [{ pin: 'top', pts: [[0, 0.6], [1350, 0.6]], fill: true }] },
      },
      stacks: [{ pin: 'mid', hold: 'title', at: 'mid', y: 548, items: [
        { f: 'title', font: 'interMedium', fb: 'pretendardMedium', px: 170, lead: 179, tr: -24, caps: true, align: 'center', x: 540, w: 1000, n: 3 },
        { f: 'body', font: 'pretendardRegular', px: 34, lead: 54, align: 'center', x: 540, w: 852.4, n: 5, gap: 264.5 },
      ] }],
    },
    /* (시사, 컬쳐) — '시사' 폴더. 사진에 검정 87%, 영문 본문(양쪽 맞춤) 아래 국문 본문.
       본문 속 굵은 낱말은 '굵게 할 말' 칸에 적는다(영문 Inter ExtraBold · 국문 Pretendard Bold). */
    brief: {
      label: '시사 본문', short: '시사글', group: '시사', H0: 1350,
      fields: [
        { key: 'ko', label: '국문 본문 · 7줄까지 (아래에 가늘게)', rows: 5, placeholder: '국문 본문' },
        { key: 'en', label: '영문 본문 · 8줄까지 (위에 크게)', rows: 5, placeholder: 'English text', from: 'ko', multiline: true },
        { key: 'bold', label: '굵게 할 말 · 쉼표로 여러 개 (국문 · 영문 다 적어요)', rows: 1, type: 'line', placeholder: '강도가 침입, a robber with a weapon' },
      ],
      shades: [{ pin: 'top', pts: [[0, 0.871], [1350, 0.871]], fill: true }],
      stacks: [{ pin: 'mid', hold: 'en', y: 666.5, items: [
        { f: 'en', font: 'interMedium', fb: 'pretendardMedium', px: 40, lead: 47, tr: -40, align: 'justify', x: 82, w: 914.7, n: 8, bf: 'interExtraBold', bfb: 'pretendardBold' },
        { f: 'ko', font: 'pretendardExtraLight', px: 34, lead: 49, tr: -20, align: 'justify', x: 82, w: 913.7, n: 7, gap: 94.5, bf: 'pretendardBold' },
      ] }],
    },
    /* (시사, 컬쳐) — 'Medium / 한글+영문'. 제목은 사진 위 왼쪽 위, 본문은 아래 막 위. */
    cultureMid: {
      label: '컬쳐 중간 글', short: '컬쳐중', group: '시사', H0: 1350,
      fields: [
        { key: 'title', label: '제목 · 2줄까지', rows: 2, placeholder: '넘쳐나는 히어로 속에서\n살아남은 스파이더맨' },
        { key: 'ko', label: '본문 · 5줄까지', rows: 4, placeholder: '국문 본문' },
        { key: 'en', label: '영문 본문 · 5줄까지', rows: 4, placeholder: 'English text', from: 'ko', multiline: true },
        { key: 'bold', label: '굵게 할 말 · 쉼표로 여러 개', rows: 1, type: 'line', placeholder: '오늘을 버텨내는 평범한 청년' },
        { key: 'big', label: '크게 나갈 쪽', rows: 1, type: 'choice', options: [{ key: 'en', label: '영문 크게' }, { key: 'ko', label: '국문 크게' }] },
      ],
      choice: 'big',
      shades: [{ pin: 'bottom', pts: [[529, 0], [564, 0.026], [593, 0.052], [625, 0.092], [654, 0.138], [686, 0.2], [723, 0.287], [755, 0.372], [835, 0.603], [859, 0.665], [920, 0.75], [978, 0.816], [1026, 0.853], [1071, 0.87], [1350, 0.871]] }],
      by: {
        ko: { stacks: [
          { pin: 'top', hold: 'title', y: 126, items: [{ f: 'title', font: 'pretendardExtraBold', px: 42, lead: 50, tr: -40, x: 100, w: 880, n: 2 }] },
          { pin: 'bottom', hold: '$end', y: 1239.5, items: [
            { f: 'ko', font: 'pretendardMedium', px: 42, lead: 62, tr: -20, x: 91, w: 930, n: 5, bf: 'pretendardExtraBold' },
            { f: 'en', font: 'interExtraLight', fb: 'pretendardExtraLight', px: 38, lead: 50, tr: -40, x: 91, w: 930, n: 5, gap: 81.5 },
          ] },
        ] },
        /* 'Medium / 영문+한글' 폴더 — 영문 본문이 크게, 국문이 아래에 가늘게. 제목은 Inter ExtraBold(한글이면 Pretendard). */
        en: { stacks: [
          { pin: 'top', hold: 'title', y: 129, items: [{ f: 'title', font: 'interExtraBold', fb: 'pretendardExtraBold', px: 45, lead: 50, tr: -40, x: 100, w: 880, n: 2 }] },
          { pin: 'bottom', hold: '$end', y: 1238.5, items: [
            { f: 'en', font: 'interMedium', fb: 'pretendardMedium', px: 50, lead: 62, tr: -40, x: 101, w: 866.2, n: 5, bf: 'interExtraBold', bfb: 'pretendardExtraBold' },
            { f: 'ko', font: 'pretendardExtraLight', px: 32, lead: 45, tr: -20, x: 101, w: 866.2, n: 5, gap: 91.5 },
          ] },
        ] },
      },
    },
    /* (시사, 컬쳐) — 'Long / 한글+영문'. 사진에 검정 79%, 굵은 제목 + 큰 국문 본문 + 가는 영문 본문. */
    cultureLong: {
      label: '컬쳐 긴 글', short: '컬쳐긴', group: '시사', H0: 1350,
      fields: [
        { key: 'title', label: '제목 · 2줄까지', rows: 2, placeholder: '우리 주변의\n흔한 이웃같은 영웅' },
        { key: 'ko', label: '본문 · 8줄까지', rows: 6, placeholder: '국문 본문' },
        { key: 'en', label: '영문 본문 · 7줄까지', rows: 4, placeholder: 'English text', from: 'ko', multiline: true },
        { key: 'bold', label: '굵게 할 말 · 쉼표로 여러 개', rows: 1, type: 'line', placeholder: '동네 스파이더맨' },
        { key: 'big', label: '크게 나갈 쪽', rows: 1, type: 'choice', options: [{ key: 'en', label: '영문 크게' }, { key: 'ko', label: '국문 크게' }] },
      ],
      choice: 'big',
      shades: [{ pin: 'top', pts: [[0, 0.788], [1350, 0.788]], fill: true }],
      by: {
        ko: { stacks: [{ pin: 'top', hold: 'title', y: 126, items: [
          { f: 'title', font: 'pretendardExtraBold', px: 42, lead: 50, tr: -40, x: 100, w: 880, n: 2 },
          { f: 'ko', font: 'pretendardMedium', px: 50, lead: 70, tr: -20, x: 99, w: 871.3, n: 8, gap: 143, bf: 'pretendardExtraBold' },
          { f: 'en', font: 'interExtraLight', fb: 'pretendardExtraLight', px: 38, lead: 58, tr: -40, x: 99, w: 871.3, n: 7, gap: 125.5 },
        ] }] },
        /* 'Long / 영문+한글' 폴더. 제목 상자는 PSD 에서 두 줄까지만 보인다(견본의 셋째 줄은 상자 밖으로 잘려 있다). */
        en: { stacks: [{ pin: 'top', hold: 'title', y: 129, items: [
          { f: 'title', font: 'interExtraBold', fb: 'pretendardExtraBold', px: 45, lead: 50, tr: -40, x: 100, w: 880, n: 2 },
          { f: 'en', font: 'interMedium', fb: 'pretendardMedium', px: 58, lead: 78, tr: -40, x: 99, w: 871.4, n: 8, gap: 146.5, bf: 'interExtraBold', bfb: 'pretendardExtraBold' },
          { f: 'ko', font: 'pretendardExtraLight', px: 34, lead: 54, tr: -20, x: 99, w: 871.4, n: 6, gap: 120.5 },
        ] }] },
      },
    },
    /* (패션위크) 타입2.psd — '썸네일'. 고정폭 글 세 줄 + 줄마다 빨간 상자가 깔린 굵은 글.
       상자는 '어두운 색' 혼합이라 사진의 어두운 곳이 비친다 — 그래서 미리보기도 사진이 있어야 한다(needsPhoto). */
    fwType2: {
      label: '패션위크 타입2', short: '타입2', group: '패션위크', H0: 1350, thumb: true, needsPhoto: true,
      fields: [
        { key: 'pre', label: '윗글 · 3줄까지', rows: 3, placeholder: 'Milan\nFashion\nWeek:' },
        { key: 'main', label: '빨간 상자 글 · 한 줄에 한 낱말, 5줄까지', rows: 5, placeholder: 'Bottega\nVeneta\nSpring\n2026\nReview' },
      ],
      stacks: [{ pin: 'mid', hold: 'main', y: 551, items: [
        { f: 'pre', font: 'plexMedium', fb: 'pretendardMedium', px: 68, lead: 60, x: 93, w: 900, n: 3 },
        { f: 'main', font: 'interBold', fb: 'pretendardBold', px: 84, lead: 130, sy: 1.429, x: 322, w: 700, n: 5, gap: 119.5, box: { up: 102, down: 18, padX: 9, darker: true, rgb: RED } },
      ] }],
    },
    /* (패션위크) 타입2.psd — '분할 배치 텍스트'. 밝은 판(244) 위에 사진 두 장(위 · 아래), 가운데 띠에 글.
       사진이 두 장 드는 유일한 틀이다 — 아래 사진은 'photo' 칸으로 따로 고른다.
       위 사진은 이 장의 사진(확대 · 이동한 그대로)의 가운데 띠가 보인다.
       가운데 글: 한글이면 PSD '한글' 폴더(Pretendard SemiBold 26/32), 아니면 '영어'(고정폭 대문자).
       왼쪽 · 오른쪽 글과 굵은 줄까지 채우면 '영어-3분할' 폴더의 모양이 된다. */
    fwSplit: {
      label: '분할 배치 (사진 두 장)', short: '분할', group: '패션위크', H0: 1350, needsPhoto: true,
      split: { bg: [244, 244, 244], gutter: 23, top: 26, bottom: 23, half: 41 },
      fields: [
        { key: 'p2', label: '아래 사진', rows: 1, type: 'photo' },
        { key: 'cap', label: '가운데 글 · 2줄까지', rows: 2, placeholder: 'Texture in Contrast' },
        { key: 'capb', label: '가운데 굵은 줄 (없어도 돼요)', rows: 1, type: 'line', placeholder: 'Bottega Veneta' },
        { key: 'left', label: '왼쪽 글 · 2줄까지 (없어도 돼요)', rows: 2, placeholder: 'PARIS\nFASHION WEEK' },
        { key: 'right', label: '오른쪽 글 (없어도 돼요)', rows: 1, type: 'line', placeholder: 'SS 2026' },
      ],
      stacks: [
        { pin: 'mid', hold: '$start', y: 667, items: [
          { f: 'cap', font: 'plexMedium', fb: 'ko', px: 25.2, lead: 34, tr: -40, sy: 1.111, caps: true, align: 'center', x: 540.5, w: 640, n: 2, color: '#000000',
            ko: { font: 'ko', px: 26, lead: 32, sy: 1, caps: false, w: 1000 } },
          { f: 'capb', font: 'plexBold', fb: 'pretendardBold', px: 25.2, lead: 34, tr: -40, sy: 1.111, caps: true, align: 'center', x: 540.5, w: 640, n: 1, fit: true, gap: 34, color: '#000000' },
        ] },
        { pin: 'mid', hold: '$start', y: 666, items: [{ f: 'left', font: 'plexMedium', fb: 'ko', px: 25.2, lead: 34, tr: -40, sy: 1.111, x: 23, w: 300, n: 2, color: '#000000' }] },
        { pin: 'mid', hold: '$end', y: 701, items: [{ f: 'right', font: 'plexMedium', fb: 'ko', px: 25.2, lead: 34, tr: -40, sy: 1.111, align: 'right', x: 1057, w: 300, n: 2, color: '#000000' }] },
      ],
    },
    /* (패션위크) 타입2.psd — 'TAG'. 흰 딱지(그림자 포함)에 고정폭 두 줄. */
    fwTag: {
      label: '패션위크 꼬리표', short: '꼬리표', group: '패션위크', H0: 1350,
      fields: [
        { key: 'l1', label: '윗줄 (대문자로 나가요)', rows: 1, type: 'line', placeholder: 'Texture in Contrast' },
        { key: 'l2', label: '아랫줄 · 굵게', rows: 1, type: 'line', placeholder: 'Bottega Veneta' },
      ],
      images: [{ file: 'pap/tag-box.png', x: 450, y: 640, w: 480, pin: 'mid' }],
      stacks: [{ pin: 'mid', hold: '$start', y: 684, items: [
        { f: 'l1', font: 'plexMedium', fb: 'pretendardMedium', px: 25.2, lead: 34, tr: -40, sy: 1.111, caps: true, align: 'center', x: 688, w: 400, n: 1, fit: true, color: '#000000' },
        { f: 'l2', font: 'plexBold', fb: 'pretendardBold', px: 25.2, lead: 34, tr: -40, sy: 1.111, caps: true, align: 'center', x: 688, w: 400, n: 1, fit: true, color: '#000000', gap: 34 },
      ] }],
    },
    /* (패션위크) 타입2.psd — '내용1'. 네 귀퉁이에 흩어 놓는 고정폭 글. */
    fwNotes: {
      label: '패션위크 흩은 글', short: '흩은글', group: '패션위크', H0: 1350,
      fields: [
        { key: 'tr', label: '오른쪽 위 · 4줄까지', rows: 3, placeholder: 'bottega\nveneta\nspring\n2026' },
        { key: 'ml', label: '왼쪽 위 · 3줄까지', rows: 2, placeholder: 'craft\nin Motion' },
        { key: 'mr', label: '오른쪽 가운데 · 4줄까지', rows: 3, placeholder: 'constructed to\nfollow the foot' },
        { key: 'bl', label: '왼쪽 아래 · 3줄까지', rows: 2, placeholder: 'not decoration\ndirection' },
      ],
      stacks: [
        { pin: 'top', hold: '$start', y: 100.5, items: [{ f: 'tr', font: 'plexRegular', fb: 'pretendardRegular', px: 52.2, lead: 54, sy: 1.111, align: 'right', x: 1020, w: 700, n: 4 }] },
        { pin: 'top', hold: '$start', y: 370, items: [{ f: 'ml', font: 'plexRegular', fb: 'pretendardRegular', px: 52.2, lead: 54, sy: 1.111, x: 57, w: 700, n: 3 }] },
        { pin: 'mid', hold: '$start', y: 672, items: [{ f: 'mr', font: 'plexRegular', fb: 'pretendardRegular', px: 52.2, lead: 54, sy: 1.111, align: 'right', x: 1020, w: 700, n: 4 }] },
        { pin: 'bottom', hold: '$end', y: 1276, items: [{ f: 'bl', font: 'plexRegular', fb: 'pretendardRegular', px: 52.2, lead: 54, sy: 1.111, x: 57, w: 700, n: 3 }] },
      ],
    },
    /* (패션위크) 타입2.psd — '내용2'. 아래 막 위에 양쪽 맞춤 본문. 한글이면 Pretendard, 영문만이면 고정폭. */
    fwBody: {
      label: '패션위크 아래 글', short: '아래글', group: '패션위크', H0: 1350,
      fields: [{ key: 'body', label: '글 · 4줄까지', rows: 4, placeholder: '레드·그레이·블랙 스트라이프 퍼 스커트, 걸음마다 흔들리는 볼륨.' }],
      shades: [{ pin: 'bottom', pts: [[702, 0], [808, 0.024], [870, 0.055], [925, 0.09], [989, 0.149], [1045, 0.215], [1101, 0.275], [1159, 0.349], [1229, 0.42], [1292, 0.478], [1350, 0.514]] }],
      stacks: [{ pin: 'bottom', hold: '$end', y: 1229, shadow: { op: 0.15, dy: 9, sigma: 3 }, items: [
        { f: 'body', font: 'plexRegular', px: 46.8, lead: 52, sy: 1.111, align: 'justify', x: 46, w: 1010.9, n: 4,
          ko: { font: 'pretendardRegular', px: 40, lead: 48, sy: 1, x: 47, w: 999.6, dy: -7 } },
      ] }],
    },
    /* (패션위크) 전체.psd — '시사 - 내용'. 사진 없는 글 카드(흰 · 빨강 · 검정). 큰 고정폭 글 + 작은 본문. */
    fwQuote: {
      label: '글 카드', short: '글카드', group: '패션위크 전체', H0: 1350, choice: 'bg', noPhoto: true,
      fields: [
        { key: 'big', label: '큰 글 · 5줄까지', rows: 4, placeholder: 'Asking Ai\nhow it sees\nmy brand if it\nwere...' },
        { key: 'body', label: '본문 · 빈 줄로 문단을 나눠요', rows: 6, placeholder: '본문' },
        { key: 'bg', label: '바탕', rows: 1, type: 'choice', options: [{ key: 'white', label: '흰색' }, { key: 'red', label: '빨강' }, { key: 'black', label: '검정' }] },
      ],
      stacks: [{ pin: 'mid', hold: 'big', y: 320.5, items: [
        { f: 'big', font: 'plexSemiBold', fb: 'pretendardBold', px: 76, lead: 80, x: 136, w: 820, n: 5 },
        /* 한글이 없는 본문은 PSD '영어' 폴더처럼 고정폭 24/28 로 나간다. */
        { f: 'body', font: 'pretendardRegular', px: 34, lead: 44, tr: -40, x: 137, w: 810, n: 10, gap: 112.5, paras: true,
          en: { font: 'plexRegular', px: 24, lead: 28, n: 14 } },
      ] }],
      by: {
        red: { bg: '#971616', images: [{ file: 'pap/arrow.png', x: 881, y: 1141, w: 55, pin: 'bottom' }] },
        black: { bg: '#1b1b1b', images: [{ file: 'pap/arrow.png', x: 881, y: 1141, w: 55, pin: 'bottom' }] },
        white: { bg: '#ffffff', stacks: [{ pin: 'mid', hold: 'big', y: 442.5, items: [
          { f: 'big', font: 'plexSemiBold', fb: 'pretendardBold', px: 76, lead: 80, tr: -20, x: 136, w: 795, n: 5, color: '#000000' },
          { f: 'body', font: 'pretendardRegular', px: 24, lead: 34, tr: -40, x: 138, w: 760, n: 12, gap: 107.5, paras: true, color: '#000000',
            en: { font: 'plexRegular', lead: 28, x: 137, w: 805.2, n: 14, dy: 1.5 } },
        ] }] },
      },
    },
    /* (패션위크) 전체.psd — '시사 - 썸네일'. 사진 위 상자(흰 · 빨강)에 큰 고정폭 제목 + 설명. */
    fwBreaking: {
      label: '속보 상자', short: '속보', group: '패션위크 전체', H0: 1350, thumb: true, choice: 'box',
      fields: [
        { key: 'title', label: '큰 제목 · 한 줄', rows: 1, type: 'line', placeholder: 'PAP Breaking' },
        { key: 'body', label: '설명 · 3줄까지', rows: 3, placeholder: '설명 두세 줄' },
        { key: 'box', label: '상자 색', rows: 1, type: 'choice', options: [{ key: 'red', label: '빨강' }, { key: 'white', label: '흰색' }] },
      ],
      by: {
        white: { rects: [{ x: 90, y: 476, w: 900, h: 398, color: '#ffffff', pin: 'mid' }], stacks: [{ pin: 'mid', hold: 'title', y: 594.5, items: [
          { f: 'title', font: 'plexBold', fb: 'pretendardBold', px: 100, lead: 70, x: 128, w: 830, n: 1, fit: true, color: '#000000' },
          { f: 'body', font: 'pretendardRegular', px: 38, lead: 48, x: 133, w: 814.2, n: 3, gap: 178.5, color: '#000000' },
        ] }] },
        red: { rects: [{ x: 90, y: 476, w: 900, h: 398, color: '#971919', pin: 'mid' }], stacks: [{ pin: 'mid', hold: 'title', y: 594.5, items: [
          { f: 'title', font: 'plexBold', fb: 'pretendardBold', px: 100, lead: 70, x: 128, w: 830, n: 1, fit: true },
          { f: 'body', font: 'plexSemiBold', px: 38, lead: 48, x: 132, w: 814.2, n: 3, gap: 177.5, ko: { font: 'pretendardRegular', x: 133 } },
        ] }] },
      },
    },
    /* (패션위크) 전체.psd — '포스트잇'. 사진 오른쪽 아래에 붙는 작은 쪽지(클립 포함). */
    fwNote: {
      label: '작은 쪽지', short: '쪽지', group: '패션위크 전체', H0: 1350, choice: 'paper',
      fields: [
        { key: 'body', label: '쪽지 글 · 6줄까지', rows: 3, placeholder: 'Dion Lee is\nfreeing the nipple-\nrobustly.' },
        { key: 'paper', label: '종이', rows: 1, type: 'choice', options: [{ key: 'yellow', label: '노랑' }, { key: 'white', label: '흰색' }] },
      ],
      by: {
        white: { images: [{ file: 'pap/note-white.png', x: 600, y: 630, w: 470, pin: 'bottom' }] },
        yellow: { images: [{ file: 'pap/note-yellow.png', x: 600, y: 630, w: 470, pin: 'bottom' }] },
      },
      stacks: [{ pin: 'bottom', hold: '$start', y: 829, items: [
        { f: 'body', font: 'plexMedium', fb: 'pretendardMedium', px: 27.28, lead: 33, x: 658, w: 320, n: 6, color: '#000000' },
      ] }],
    },
    /* (패션위크) 전체.psd — '하단 텍스트'. 왼쪽 아래 사진 설명, 그림자가 깔린다. */
    fwCaption: {
      label: '사진 설명', short: '설명', group: '패션위크 전체', H0: 1350,
      fields: [{ key: 'body', label: '설명 · 3줄까지', rows: 3, placeholder: '카테리나 키르미지 – Stin Piso Tsepi Tou Blue Jean, 1996' }],
      stacks: [{ pin: 'bottom', hold: '$end', y: 1226.5, shadow: { op: 0.55, dy: 13, sigma: 30 }, items: [
        { f: 'body', font: 'plexRegular', px: 38, lead: 48, tr: -40, x: 46, w: 985, n: 3, ko: { font: 'pretendardRegular', x: 47, dy: -6 } },
      ] }],
    },
    /* (패션위크) 전체.psd — '위치'. 아래 가운데에 고정폭 제목 + 작은 한 줄. */
    fwPlace: {
      label: '장소 이름', short: '장소', group: '패션위크 전체', H0: 1350,
      fields: [
        { key: 'title', label: '이름 (대문자로 나가요)', rows: 1, type: 'line', placeholder: 'Atlas of Shows' },
        { key: 'sub', label: '작은 글', rows: 1, type: 'line', placeholder: 'Marni, Tokyo, 2007' },
      ],
      stacks: [{ pin: 'bottom', hold: 'title', y: 1168, shadow: { op: 0.55, dy: 13, sigma: 30 }, items: [
        { f: 'title', font: 'plexSemiBold', fb: 'pretendardBold', px: 48, lead: 45, caps: true, align: 'center', x: 540.5, w: 980, n: 1, fit: true },
        { f: 'sub', font: 'plexRegular', fb: 'pretendardRegular', px: 22, lead: 45, align: 'center', x: 539.5, w: 980, n: 1, fit: true, gap: 35.5 },
      ] }],
    },
    /* (패션위크) 전체.psd — '내용'. 사진 위 글(가운데 · 왼쪽 위). 영문 크게 + 국문 작게.
       가운데 자리의 두 블록은 PSD 에서 가운데가 서로 다르다(영문 535.5 · 국문 544) — 잰 그대로 둔다. */
    fwText: {
      label: '사진 위 글', short: '사진글', group: '패션위크 전체', H0: 1350, choice: 'pos',
      fields: [
        { key: 'ko', label: '국문 · 작게', rows: 3, placeholder: '국문 설명' },
        { key: 'en', label: '영문 · 크게', rows: 3, placeholder: 'English text', from: 'ko', multiline: true },
        { key: 'pos', label: '자리', rows: 1, type: 'choice', options: [{ key: 'left', label: '왼쪽 위' }, { key: 'center', label: '가운데' }, { key: 'right', label: '오른쪽 위' }] },
      ],
      by: {
        center: {
          shades: [{ pin: 'mid', pts: [[295, 0], [353, 0.02], [406, 0.048], [593, 0.189], [626, 0.205], [669, 0.214], [704, 0.209], [756, 0.185], [943, 0.046], [1000, 0.017], [1054, 0]] }],
          stacks: [{ pin: 'mid', hold: 'en', y: 563.5, shadow: { op: 0.44, dy: 4, sigma: 2 }, items: [
            { f: 'en', font: 'interMedium', fb: 'pretendardMedium', px: 48, lead: 58, tr: -40, align: 'center', x: 535.5, w: 911.5, n: 4 },
            { f: 'ko', font: 'pretendardRegular', px: 28, lead: 40, align: 'center', x: 544, w: 896.4, n: 4, gap: 103.5 },
          ] }],
        },
        left: {
          /* 이 막은 왼쪽에서 오른쪽으로 풀린다(귀퉁이가 조금 더 어둡지만 가로 곡선 하나로 옮겼다). */
          shades: [{ axis: 'x', pts: [[0, 0.37], [120, 0.32], [240, 0.25], [360, 0.18], [480, 0.12], [600, 0.07], [720, 0.04], [840, 0.02], [1020, 0]] }],
          stacks: [{ pin: 'top', hold: 'en', y: 139, shadow: { op: 0.44, dy: 4, sigma: 2 }, items: [
            { f: 'en', font: 'interMedium', fb: 'pretendardMedium', px: 48, lead: 58, tr: -40, x: 99, w: 478.4, n: 7 },
            { f: 'ko', font: 'pretendardRegular', px: 28, lead: 40, x: 98, w: 449.8, n: 6, gap: 102 },
          ] }],
        },
        /* PSD 의 'Right' 폴더에는 막만 있고 글자 레이어가 없다 — 왼쪽 자리를 좌우로 뒤집어 놓았다(오른쪽 정렬). */
        right: {
          shades: [{ axis: 'x', pts: [[60, 0], [240, 0.02], [360, 0.04], [480, 0.07], [600, 0.12], [720, 0.18], [840, 0.25], [960, 0.32], [1080, 0.37]] }],
          stacks: [{ pin: 'top', hold: 'en', y: 139, shadow: { op: 0.44, dy: 4, sigma: 2 }, items: [
            { f: 'en', font: 'interMedium', fb: 'pretendardMedium', px: 48, lead: 58, tr: -40, align: 'right', x: 981, w: 478.4, n: 7 },
            { f: 'ko', font: 'pretendardRegular', px: 28, lead: 40, align: 'right', x: 982, w: 449.8, n: 6, gap: 102 },
          ] }],
        },
      },
    },
    /* (패션위크) 전체.psd — '중앙 박스 텍스트'. 가운데 흰 상자에 고정폭 제목 + 본문(검은 글). */
    fwBox: {
      label: '가운데 상자', short: '상자', group: '패션위크 전체', H0: 1350,
      fields: [
        { key: 'title', label: '제목 · 5줄까지 (대문자로 나가요)', rows: 3, placeholder: 'Sinéad O’Dwyer\nwants her\ncommunity to\nfeel like home' },
        { key: 'body', label: '본문 · 8줄까지', rows: 5, placeholder: '본문' },
      ],
      rects: [{ x: 276, y: 343, w: 528, h: 664, color: '#ffffff', pin: 'mid' }],
      stacks: [{ pin: 'mid', hold: 'title', y: 418, items: [
        { f: 'title', font: 'plexSemiBold', fb: 'pretendardBold', px: 48, lead: 48, caps: true, x: 313, w: 450, n: 5, color: '#000000' },
        { f: 'body', font: 'pretendardRegular', px: 32, lead: 42, x: 319, w: 430, n: 8, gap: 111, color: '#000000' },
      ] }],
    },
    /* (패션위크) 전체.psd — '하단 박스 텍스트'. 왼쪽 위 번호, 아래 검은 막 위에 제목 · 한 줄 · 영문 · 국문. */
    fwBottom: {
      label: '번호 + 아래 글', short: '번호글', group: '패션위크 전체', H0: 1350,
      fields: [
        { key: 'num', label: '번호', rows: 1, type: 'line', placeholder: '02' },
        { key: 'title', label: '제목 (대문자로 나가요)', rows: 1, type: 'line', placeholder: 'Max Siedentopf' },
        { key: 'by', label: '기울임 한 줄', rows: 1, type: 'line', placeholder: 'By Max Siedentopf (1991)' },
        { key: 'ko', label: '국문 · 5줄까지', rows: 4, placeholder: '국문 설명' },
        { key: 'en', label: '영문 · 5줄까지', rows: 4, placeholder: 'English text', from: 'ko', multiline: true },
      ],
      shades: [{ pin: 'bottom', pts: [[282, 0], [325, 0.029], [365, 0.063], [398, 0.101], [437, 0.157], [484, 0.243], [531, 0.347], [584, 0.482], [647, 0.652], [692, 0.763], [768, 0.862], [832, 0.93], [906, 0.983], [960, 1], [1350, 1]] }],
      stacks: [
        { pin: 'top', hold: '$start', y: 127, items: [{ f: 'num', font: 'plexSemiBold', fb: 'pretendardBold', px: 74, lead: 64, caps: true, x: 57, w: 600, n: 1, fit: true }] },
        { pin: 'bottom', hold: 'title', y: 789, items: [
          { f: 'title', font: 'interExtraBold', fb: 'pretendardBold', px: 48, lead: 45, tr: -25.6, caps: true, x: 47, w: 987.5, n: 1, fit: true },
          { f: 'by', font: 'en', fb: 'pretendardRegular', px: 26, lead: 45, x: 47, w: 987.5, n: 1, fit: true, gap: 36.5 },
          { f: 'en', font: 'interMedium', fb: 'pretendardMedium', px: 34, lead: 38, tr: -40, x: 47, w: 987.5, n: 5, gap: 106 },
          { f: 'ko', font: 'pretendardExtraLight', px: 30, lead: 38, x: 46, w: 990, n: 5, gap: 72.5 },
        ] },
      ],
    },
    /* 인터뷰.psd — '썸네일'. 왼쪽 위 고정폭 두 줄 + 아래 PAPTALK 띠. */
    ivCover: {
      label: '인터뷰 썸네일', short: '인터뷰', group: '인터뷰', H0: 1350, thumb: true,
      fields: [
        { key: 'l1', label: '윗줄 · 가늘게 (대문자로 나가요)', rows: 1, type: 'line', placeholder: 'Interview' },
        { key: 'l2', label: '아랫줄 · 굵게', rows: 1, type: 'line', placeholder: 'Sung Si Kyung X Raisa' },
      ],
      images: [{ file: 'pap/paptalk.png', x: 0, y: 1030, w: 1080, pin: 'bottom' }],
      stacks: [{ pin: 'top', hold: '$start', y: 167, shadow: { op: 0.25, dy: 3, sigma: 1 }, items: [
        { f: 'l1', font: 'plexLight', fb: 'pretendardRegular', px: 34.2, lead: 44, tr: -40, sy: 1.111, caps: true, x: 99, w: 880, n: 1, fit: true },
        { f: 'l2', font: 'plexBold', fb: 'pretendardBold', px: 34.2, lead: 44, tr: -40, sy: 1.111, caps: true, x: 99, w: 880, n: 1, fit: true, gap: 44 },
      ] }],
    },
    /* 인터뷰.psd — 'Q&A (전체)'. 사진에 검정 30%, 질문(국문 · 영문) 아래 답(국문 · 영문). Q 와 따옴표는 따로 놓인 글자다. */
    ivQA: {
      label: '인터뷰 문답', short: '문답', group: '인터뷰', H0: 1350,
      fields: [
        { key: 'q', label: '질문 · 3줄까지', rows: 2, placeholder: '질문' },
        { key: 'qen', label: '질문 영문 · 3줄까지 (대문자로 나가요)', rows: 2, placeholder: 'Question', from: 'q' },
        { key: 'a', label: '답 · 빈 줄로 문단을 나눠요', rows: 5, placeholder: '답' },
        { key: 'aen', label: '답 영문 (대문자로 나가요)', rows: 5, placeholder: 'Answer', from: 'a', multiline: true },
      ],
      shades: [{ pin: 'top', pts: [[0, 0.302], [1350, 0.302]], fill: true }],
      stacks: [{ pin: 'mid', hold: '$start', y: 435, shadow: { op: 0.25, dy: 3, sigma: 1 }, items: [
        { f: 'q', font: 'ko', px: 34, lead: 40, tr: -40, x: 148, w: 800, n: 3, mark: { t: 'Q', font: 'plexSemiBold', px: 110, x: 64, dy: -24.5 } },
        { f: 'qen', font: 'plexRegular', fb: 'pretendardRegular', px: 25.2, lead: 34, tr: -40, sy: 1.111, caps: true, x: 148, w: 800, n: 3, gap: 63 },
        { f: 'a', font: 'ko', px: 28, lead: 34, tr: -40, x: 147, w: 800, n: 8, gap: 151, paras: true, paraGap: 20, mark: { t: '“', font: 'plexSemiBold', px: 110, x: 67, dy: 42 } },
        { f: 'aen', font: 'plexLight', fb: 'pretendardRegular', px: 25.2, lead: 34, tr: -40, sy: 1.111, caps: true, x: 147, w: 800, n: 9, gap: 94.5, paras: true, paraGap: 20 },
      ] }],
    },
    /* 인터뷰.psd — 'Q&A (개별)'. 아래 띠 위에 질문만. */
    ivQ: {
      label: '인터뷰 질문', short: '질문', group: '인터뷰', H0: 1350,
      fields: [
        { key: 'q', label: '질문 · 2줄까지', rows: 2, placeholder: '질문' },
        { key: 'qen', label: '질문 영문 · 3줄까지 (대문자로 나가요)', rows: 2, placeholder: 'Question', from: 'q' },
        { key: 'marks', label: '양옆 따옴표', rows: 1, type: 'choice', options: [{ key: 'on', label: '넣기' }, { key: 'off', label: '빼기' }] },
      ],
      choice: 'marks',
      shades: [{ pin: 'bottom', pts: [[916, 0], [932, 0.025], [976, 0.153], [994, 0.197], [1012, 0.227], [1029, 0.244], [1053, 0.251], [1350, 0.251]] }],
      by: {
        off: { stacks: [{ pin: 'bottom', hold: 'q', y: 1077.5, shadow: { op: 0.25, dy: 3, sigma: 1 }, items: [
          { f: 'q', font: 'ko', px: 34, lead: 40, tr: -40, x: 147, w: 800, n: 2, mark: { t: 'Q', font: 'plexSemiBold', px: 110, x: 64, dy: -24 } },
          { f: 'qen', font: 'plexRegular', fb: 'pretendardRegular', px: 25.2, lead: 34, tr: -40, sy: 1.111, caps: true, x: 148, w: 800, n: 3, gap: 64 },
        ] }] },
        /* PSD 의 'A' 폴더(꺼져 있다) — 질문 첫 줄 위, 양옆에 놓이는 큰 따옴표 두 개. */
        on: { stacks: [{ pin: 'bottom', hold: 'q', y: 1077.5, shadow: { op: 0.25, dy: 3, sigma: 1 }, items: [
          { f: 'q', font: 'ko', px: 34, lead: 40, tr: -40, x: 147, w: 800, n: 2, mark: [{ t: 'Q', font: 'plexSemiBold', px: 110, x: 64, dy: -24 },
            { t: '“', font: 'plexSemiBold', px: 110, x: 164, dy: 6.5 }, { t: '“', font: 'plexSemiBold', px: 110, x: 853, dy: 6.5 }] },
          { f: 'qen', font: 'plexRegular', fb: 'pretendardRegular', px: 25.2, lead: 34, tr: -40, sy: 1.111, caps: true, x: 148, w: 800, n: 3, gap: 64 },
        ] }] },
      },
    },
    /* 인터뷰.psd — '앤딩'. 가운데 흰 상자(아래에 PAPTALK 가 찍혀 있다)에 영문 · 국문 · 이름. */
    ivEnd: {
      label: '인터뷰 끝 장', short: '끝장', group: '인터뷰', H0: 1350,
      fields: [
        { key: 'en', label: '영문 · 8줄까지 (대문자로 나가요)', rows: 5, placeholder: 'A story\nof two artists\nreconnecting\nthrough music' },
        { key: 'ko', label: '국문 · 4줄까지', rows: 3, placeholder: '언어와 거리, 시간을 넘어\n음악으로 다시 인사하게 된\n두 사람의 이야기' },
        { key: 'name', label: '이름 · 굵게', rows: 1, type: 'line', placeholder: '성시경 X RAISA' },
      ],
      images: [{ file: 'pap/iv-end-box.png', x: 294, y: 366, w: 492, pin: 'mid' }],
      stacks: [{ pin: 'mid', hold: '$start', y: 431, items: [
        { f: 'en', font: 'plexSemiBold', fb: 'pretendardBold', px: 34, lead: 34, caps: true, x: 340, w: 400, n: 8, color: '#000000' },
        { f: 'ko', font: 'pretendardRegular', px: 30, lead: 40, x: 339, w: 400, n: 4, gap: 65, color: '#000000' },
        { f: 'name', font: 'pretendardBold', px: 30, lead: 40, caps: true, x: 339, w: 400, n: 1, fit: true, gap: 80, color: '#000000' },
      ] }],
    },
    /* 포스트잇.psd — 사진 없는 흰 장에 큰 쪽지(노랑 · 흰색). 쪽지 그림은 PSD 를 글자만 빼고 합친 것. */
    postit: {
      label: '포스트잇', short: '포스트', group: '기타', H0: 1350, choice: 'paper', noPhoto: true, bg: '#ffffff',
      fields: [
        { key: 'body', label: '쪽지 글 · 7줄까지', rows: 4, placeholder: 'Dion Lee is\nfreeing the nipple-\nrobustly.' },
        { key: 'paper', label: '종이', rows: 1, type: 'choice', options: [{ key: 'white', label: '흰색' }, { key: 'yellow', label: '노랑' }] },
      ],
      by: {
        yellow: { images: [{ file: 'pap/postit-yellow.jpg', x: 0, y: 0, w: 1080, pin: 'mid' }] },
        white: { images: [{ file: 'pap/postit-white.jpg', x: 0, y: 0, w: 1080, pin: 'mid' }] },
      },
      stacks: [{ pin: 'mid', hold: '$start', y: 537, items: [
        { f: 'body', font: 'plexMedium', fb: 'pretendardMedium', px: 62.45, lead: 75.49, x: 151, w: 720, n: 7, color: '#000000' },
      ] }],
    },
    /* (스토리) 후킹.psb — 9:16. ver.2 = 양쪽에 꽉 채운 세 줄, ver.1 = 왼쪽 정렬 두 줄. 자리는 가운데 · 아래.
       영문은 Inter(대문자), 한글이 섞이면 PSD 의 국문 폴더 값(Pretendard)으로 바뀐다. */
    hook: {
      label: '스토리 후킹', short: '후킹', group: '스토리', H0: 1920, thumb: true, choice: ['style', 'pos'],
      fields: [
        { key: 'text', label: '글 · 3줄까지 (줄마다 폭에 꽉 차요)', rows: 3, placeholder: 'The Impact:\nRosalia’s ‘Lux’ lead\n“Berghain”' },
        { key: 'style', label: '모양', rows: 1, type: 'choice', options: [{ key: 'left', label: '왼쪽 정렬' }, { key: 'spread', label: '양쪽 맞춤' }] },
        { key: 'pos', label: '자리', rows: 1, type: 'choice', options: [{ key: 'bottom', label: '아래' }, { key: 'center', label: '가운데' }] },
      ],
      by: {
        'spread.center': {
          shades: [{ pin: 'mid', pts: [[478, 0], [515, 0.013], [556, 0.038], [590, 0.069], [663, 0.152], [734, 0.189], [785, 0.2], [1136, 0.2], [1171, 0.194], [1257, 0.152], [1330, 0.069], [1364, 0.038], [1405, 0.013], [1442, 0]] }],
          stacks: [{ pin: 'mid', hold: '$mid', y: 980, items: [
            { f: 'text', font: 'interBold', px: 58, lead: 68, tr: -80, sy: 1.3, caps: true, align: 'justify', jl: true, x: 128, w: 824.2, n: 3,
              ko: { font: 'pretendardMedium', px: 64, lead: 70, tr: 0, sy: 1, caps: false, dy: -4 } }] }],
        },
        'spread.bottom': {
          shades: [{ pin: 'bottom', pts: [[737, 0], [830, 0.02], [915, 0.05], [1007, 0.101], [1191, 0.23], [1342, 0.28], [1482, 0.302], [1920, 0.302]] }],
          stacks: [{ pin: 'bottom', hold: '$end', y: 1662, items: [
            { f: 'text', font: 'interBold', px: 58, lead: 68, tr: -80, sy: 1.3, caps: true, align: 'justify', jl: true, x: 128, w: 824.2, n: 3,
              ko: { font: 'pretendardMedium', px: 64, lead: 70, tr: 0, sy: 1, caps: false, dy: -7 } }] }],
        },
        'left.center': {
          shades: [{ pin: 'mid', pts: [[478, 0], [515, 0.013], [556, 0.038], [590, 0.069], [663, 0.152], [734, 0.189], [785, 0.2], [1136, 0.2], [1171, 0.194], [1257, 0.152], [1330, 0.069], [1364, 0.038], [1405, 0.013], [1442, 0]] }],
          stacks: [{ pin: 'mid', hold: '$end', y: 1029, items: [
            { f: 'text', font: 'interSemiBold', px: 64, lead: 94, tr: -60, caps: true, x: 62, w: 956.3, n: 3,
              ko: { font: 'ko', px: 66, lead: 92, tr: 0, caps: false, x: 69, w: 940.9, dy: 6 } }] }],
        },
        'left.bottom': {
          shades: [{ pin: 'bottom', pts: [[737, 0], [830, 0.02], [915, 0.05], [1007, 0.101], [1191, 0.23], [1342, 0.28], [1482, 0.302], [1920, 0.302]] }],
          stacks: [{ pin: 'bottom', hold: '$end', y: 1657, items: [
            { f: 'text', font: 'interSemiBold', px: 64, lead: 94, tr: -60, caps: true, x: 62, w: 956.3, n: 3,
              ko: { font: 'ko', px: 66, lead: 92, tr: 0, caps: false, x: 69, w: 940.9, dy: -3 } }] }],
        },
      },
    },
    /* (스토리).psb — 9:16. 아래가 검게 잠기고 그 위에 큰 제목 + 본문. */
    story: {
      label: '스토리', short: '스토리', group: '스토리', H0: 1920,
      fields: [
        { key: 'title', label: '제목 · 2줄까지 (대문자로 나가요)', rows: 1, placeholder: 'Yohji Yamamoto' },
        { key: 'body', label: '본문 · 7줄까지', rows: 5, placeholder: '본문' },
      ],
      shades: [{ pin: 'bottom', pts: [[737, 0], [785, 0.029], [830, 0.065], [875, 0.113], [915, 0.167], [960, 0.242], [1007, 0.336], [1054, 0.441], [1148, 0.667], [1191, 0.762], [1273, 0.859], [1342, 0.926], [1415, 0.977], [1482, 1], [1920, 1]] }],
      stacks: [{ pin: 'bottom', hold: 'body', y: 1446.5, items: [
        { f: 'title', font: 'interBold', fb: 'pretendardBold', px: 70, lead: 74, tr: -45.7, caps: true, x: 108, w: 870, n: 2 },
        { f: 'body', font: 'pretendardMedium', px: 36, lead: 56, x: 108, w: 858.5, n: 7, gap: 102.5 },
      ] }],
    },
    /* Street style (커버).psd — 9:16. 아래 가운데 네 줄. 첫 줄은 낱말이 폭에 퍼진다. 글자 그림자 25%. */
    street: {
      label: '스트릿 커버', short: '스트릿', group: '스토리', H0: 1920, thumb: true,
      fields: [
        { key: 'season', label: '첫 줄 · 기울임 (낱말이 퍼져요)', rows: 1, type: 'line', placeholder: 'Men’s 2027 s/s' },
        { key: 'week', label: '둘째 줄', rows: 1, type: 'line', placeholder: 'Paris Fashion Week' },
        { key: 'title', label: '큰 줄 · 굵게', rows: 1, type: 'line', placeholder: 'Street Style' },
        { key: 'name', label: '마지막 줄', rows: 1, type: 'line', placeholder: 'Rick Owens' },
      ],
      shades: [{ pin: 'bottom', pts: [[860, 0], [906, 0.038], [957, 0.099], [1004, 0.17], [1097, 0.323], [1141, 0.385], [1190, 0.437], [1238, 0.468], [1308, 0.492], [1382, 0.501], [1920, 0.502]] }],
      stacks: [{ pin: 'bottom', hold: 'title', y: 1291.5, shadow: { op: 0.25, dy: 8, sigma: 1.5 }, items: [
        { f: 'season', font: 'interItalic', fb: 'pretendardRegular', px: 37.8, lead: 50, tr: -40, sy: 1.111, caps: true, align: 'justify', jl: true, x: 257, w: 562, n: 1 },
        { f: 'week', font: 'interLight', fb: 'pretendardRegular', px: 54, lead: 62, tr: -1.9, sy: 1.111, caps: true, align: 'center', x: 537.5, w: 900, n: 1, fit: true, gap: 65.5 },
        { f: 'title', font: 'interExtraBold', fb: 'pretendardBold', px: 79.6, lead: 62, tr: -21.7, sy: 1.111, caps: true, align: 'center', x: 537, w: 900, n: 1, fit: true, gap: 87 },
        { f: 'name', font: 'interLight', fb: 'pretendardRegular', px: 53.82, lead: 62, tr: -27.6, sy: 1.111, caps: true, align: 'center', x: 537, w: 900, n: 1, fit: true, gap: 66 },
      ] }],
    },
    /* Street style.psd — 9:16. 위아래에 한 줄씩, 낱말이 폭에 퍼진다. 사진에 검정 20%. */
    streetIn: {
      label: '스트릿 속지', short: '스트속', group: '스토리', H0: 1920,
      fields: [
        { key: 'top', label: '윗줄 (낱말이 퍼져요)', rows: 1, type: 'line', placeholder: 'PFW Men’s 2027 s/s' },
        { key: 'bottom', label: '아랫줄', rows: 1, type: 'line', placeholder: 'Rick Owens Street style' },
      ],
      shades: [{ pin: 'top', pts: [[0, 0.2], [1920, 0.2]], fill: true }],
      stacks: [
        { pin: 'top', hold: '$start', y: 337, items: [{ f: 'top', font: 'interSemiBold', fb: 'pretendardBold', px: 45, lead: 45, tr: -40, caps: true, align: 'justify', jl: true, x: 155, w: 770, n: 1 }] },
        { pin: 'bottom', hold: '$start', y: 1615.5, items: [{ f: 'bottom', font: 'interSemiBold', fb: 'pretendardBold', px: 45, lead: 45, tr: -40, caps: true, align: 'justify', jl: true, x: 155, w: 770, n: 1 }] },
      ],
    },
    /* 릴스 바이럴용 — 위아래 검은 띠, 위 띠에 두 줄 글, 가운데 창에 영상 · 사진(2026-12-10. 도메니코: "릴스 그 바이럴용?
       텍스트 위에 붙이는 것도 제작필요" · 두 브랜드 모두). 자리는 Pepperit 의 '위아래 검은 띠'(PSD)와 같고 글꼴 · 색만 PAP 의 것이다
       — PAP 용 PSD 는 없다(새로 지은 틀). video: 영상에도 얹는다. win: 영상이 드는 창(1080 폭 기준 위 · 아래 띠의 두께). */
    viral: {
      label: '바이럴 (위아래 검은 띠)', short: '바이럴', group: '스토리', H0: 1920, thumb: true, video: true, win: { top: 526, bottom: 430 },
      /* band(2027-01-02. 도메니코: 위에만 검은 띠) — 'top' 이면 아래 띠를 빼고 영상을 띠 아래 끝까지 채운다. 안 고르면 위아래(종전 그대로). */
      choice: 'band',
      by: { top: { shades: [{ pin: 'top', pts: [[0, 1], [525, 1], [526, 0]] }], win: { top: 526, bottom: 0 } }, both: {} },
      fields: [
        { key: 'band', label: '검은 띠', rows: 1, type: 'choice', options: [{ key: 'top', label: '위에만' }, { key: 'both', label: '위아래' }] },
        { key: 'l1', label: '첫 줄 · 굵게', rows: 1, type: 'line', placeholder: 'PFW Men’s 2027' },
        { key: 'l2', label: '둘째 줄', rows: 1, type: 'line', placeholder: '지금 파리에서 가장 뜨거운 장면' },
      ],
      shades: [
        { pin: 'top', pts: [[0, 1], [525, 1], [526, 0]] },
        { pin: 'bottom', pts: [[1489, 0], [1490, 1], [1920, 1]] },
      ],
      stacks: [{ pin: 'top', hold: '$start', y: 389, items: [
        { f: 'l1', font: 'interExtraBold', fb: 'pretendardExtraBold', px: 65, lead: 75, tr: -15, align: 'center', x: 540, w: 960, n: 1, fit: true },
        { f: 'l2', font: 'interMedium', fb: 'pretendardMedium', px: 54, lead: 75, tr: -10, align: 'center', x: 540, w: 960, n: 1, fit: true, gap: 75, color: '#e2e2e2' },
      ] }],
    },
  },
  pepperit: {
    /* [Pepperit]Sub_9X16.psd — '본문 바이럴'. 9:16. 위아래를 검게 가리고 가운데에 사진, 위 검은 띠에 두 줄(분홍 + 흰색). */
    viral: {
      label: '위아래 검은 띠', short: '검은띠', group: '세로', H0: 1920, thumb: true, video: true, win: { top: 526, bottom: 430 },
      /* band(2027-01-02. 도메니코: 위에만 검은 띠) — 'top' 이면 아래 띠를 빼고 영상을 띠 아래 끝까지 채운다. 안 고르면 위아래(종전 그대로). */
      choice: 'band',
      by: { top: { shades: [{ pin: 'top', pts: [[0, 1], [525, 1], [526, 0]] }], win: { top: 526, bottom: 0 } }, both: {} },
      fields: [
        { key: 'band', label: '검은 띠', rows: 1, type: 'choice', options: [{ key: 'top', label: '위에만' }, { key: 'both', label: '위아래' }] },
        { key: 'l1', label: '첫 줄 · 분홍', rows: 1, type: 'line', placeholder: '2 AM Where you at?' },
        { key: 'l2', label: '둘째 줄 · 흰색', rows: 1, type: 'line', placeholder: '샷티 어디 있었어요?' },
      ],
      shades: [
        { pin: 'top', pts: [[0, 1], [525, 1], [526, 0]] },
        { pin: 'bottom', pts: [[1489, 0], [1490, 1], [1920, 1]] },
      ],
      stacks: [{ pin: 'top', hold: '$start', y: 389, items: [
        { f: 'l1', font: 'paperlogy', px: 65, lead: 75, tr: -15, align: 'center', x: 542, w: 960, n: 1, fit: true, color: '#ff98b9' },
        { f: 'l2', font: 'paperlogy', px: 65, lead: 75, tr: -15, align: 'center', x: 542, w: 960, n: 1, fit: true, gap: 75 },
      ] }],
    },
  },
};

/* ── 그리기 ─────────────────────────────────────────────────────────── */

function clean(v, max) {
  /* 줄바꿈 구실을 하는 제어 문자(포토샵의 \u0003, 줄 분리 \u2028 등)는 줄바꿈으로, 나머지 제어 문자는 버린다 —
     글꼴에 없는 글자라 네모(□)로 찍힌다. */
  return String(v == null ? '' : v).replace(/\r\n?|[\u0003\u000b\u000c\u2028\u2029]/g, '\n').replace(/[\u0000-\u0009\u000e-\u001f\u007f]/g, '').slice(0, max || 1200);
}
function hasHangul(s) { return /[ㄱ-ㆎ가-힣]/.test(String(s || '')); }
/* 틀의 세로 자리(1080 폭 기준 y) → 결과물의 px. stretch 는 판 높이에 비례해 늘린다(위에서 아래까지 걸친 막). */
function mapY(y, pin, H, H0, u) {
  if (pin === 'top') return y * u;
  if (pin === 'bottom') return H - (H0 - y) * u;
  if (pin === 'stretch') return y * (H / H0);
  return H / 2 + (y - H0 / 2) * u;
}
function unmapY(Y, pin, H, H0, u) {
  if (pin === 'top') return Y / u;
  if (pin === 'bottom') return H0 - (H - Y) / u;
  if (pin === 'stretch') return Y * (H0 / H);
  return H0 / 2 + (Y - H / 2) / u;
}
function curveAt(pts, y) {
  if (y <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    if (y <= pts[i][0]) { const a = pts[i - 1], b = pts[i]; return a[1] + (b[1] - a[1]) * ((y - a[0]) / ((b[0] - a[0]) || 1)); }
  }
  return pts[pts.length - 1][1];
}
/* 어두운 막 하나 → 겹. 폭 1 짜리 기둥을 만들어 가로로 늘린다. */
async function shadeLayer(sh, W, H, H0) {
  const u = W / 1080, rgb = sh.color || [0, 0, 0];
  if (sh.axis === 'x') {
    /* 가로로 풀리는 막(왼쪽이 어둡다) — 높이 1 짜리 줄을 만들어 세로로 늘린다. */
    const row = Buffer.alloc(W * 4);
    for (let X = 0; X < W; X++) {
      row[X * 4] = rgb[0]; row[X * 4 + 1] = rgb[1]; row[X * 4 + 2] = rgb[2];
      row[X * 4 + 3] = Math.max(0, Math.min(255, Math.round(255 * curveAt(sh.pts, (X + 0.5) / u))));
    }
    const r = await sharp(row, { raw: { width: W, height: 1, channels: 4 } }).resize(W, H, { fit: 'fill', kernel: 'nearest' }).raw().toBuffer({ resolveWithObject: true });
    return { input: r.data, raw: { width: r.info.width, height: r.info.height, channels: r.info.channels }, left: 0, top: 0 };
  }
  const col = Buffer.alloc(H * 4);
  let any = false;
  for (let Y = 0; Y < H; Y++) {
    const a = sh.fill ? sh.pts[0][1] : curveAt(sh.pts, unmapY(Y + 0.5, sh.pin, H, H0, u));
    const v = Math.max(0, Math.min(255, Math.round(255 * a)));
    col[Y * 4] = rgb[0]; col[Y * 4 + 1] = rgb[1]; col[Y * 4 + 2] = rgb[2]; col[Y * 4 + 3] = v;
    if (v) any = true;
  }
  if (!any) return null;
  const { data, info } = await sharp(col, { raw: { width: 1, height: H, channels: 4 } })
    .resize(W, H, { fit: 'fill', kernel: 'nearest' }).raw().toBuffer({ resolveWithObject: true });
  return { input: data, raw: { width: info.width, height: info.height, channels: info.channels }, left: 0, top: 0 };
}

const hex = (c) => (typeof c === 'string' ? c : '#ffffff');
/* 글에 한글이 있으면 ko, 없으면 en 값을 덮어쓴다 — PSD 가 국문 · 영문 폴더를 따로 둔 틀. */
function styleOf(it, text) {
  const o = hasHangul(text) ? it.ko : it.en;
  return o ? { ...it, ...o } : it;
}
/* 표의 한 줄 → 글자 블록(결과물 px). 기준선은 나중에 채운다. */
function parseTerms(v) {
  return String(v == null ? '' : v).split(/[,\n，、]/).map((t) => t.trim().slice(0, 120)).filter(Boolean).slice(0, 8);      // 굵게 할 말은 구절일 때가 많다
}
function itemBlock(it, text, u, maxLines, boldTerms) {
  const b = {
    key: it.f, font: it.font, fallback: it.fb, text,
    x: it.x * u, align: it.align || 'left', justifyLast: !!it.jl, maxW: it.w * u, maxLines: maxLines || it.n || 2,
    px: it.px * u, lead: it.lead * u, trackEm: it.tr || 0, baseline: 0, color: hex(it.color),
    caps: !!it.caps, scaleY: it.sy || 1,
  };
  /* 굵게 할 말('bold' 칸) — 이 블록에 굵은 글꼴(bf)이 정해져 있을 때만. */
  if (it.bf && boldTerms && boldTerms.length) { b.bold = boldTerms; b.boldFont = it.bf; b.boldFallback = it.bfb; }
  if (it.box) {
    b.box = { up: it.box.up * u, down: it.box.down * u, padX: it.box.padX * u }; b.boxAll = true;
    if (!it.box.darker) b.highlightColor = it.box.color;      // darker 는 사진과 견줘 따로 칠한다(darkerBoxes)
  }
  if (it.fit && b.maxLines === 1) {
    /* 한 줄이 상자보다 길면 줄이 접히는 대신 글자를 줄인다 — 큰 낱말(MFW · BACKSTAGE)은 한 줄이어야 한다. */
    const src = String(b.caps ? text.toUpperCase() : text).replace(/\s+/g, ' ').trim();
    const w = TL.measureWith(TL.fontOf(b), b.px, b.trackEm / 1000 * b.px)(src);
    if (w > b.maxW && w > 0) { const k = b.maxW / w; b.px *= k; b.lead *= k; b.shrink = k; }
    b.text = src;
  }
  return b;
}
/* 낱말을 감싸는 글자(괄호) — 낱말의 실제 폭을 재서 양옆에 붙인다. */
function wrapBlocks(it, b, u) {
  const w = it.wrap, k = b.shrink || 1;
  const line = TL.layoutBlock({ ...b, baseline: 0 }).lines[0];
  if (!line) return [];
  const half = TL.measureWith(TL.fontOf(b), b.px, b.trackEm / 1000 * b.px)(line) / 2;
  const common = { font: it.font, fallback: it.fb, maxW: 4000, maxLines: 1, px: w.px * u * k, lead: w.px * u * k, trackEm: 0, baseline: b.baseline + w.dy * u * k, color: b.color, scaleY: w.sy };
  return [
    { ...common, key: it.f + '_l', text: w.l, align: 'right', x: b.x - half - w.gapL * u * k },
    { ...common, key: it.f + '_r', text: w.r, align: 'left', x: b.x + half + w.gapR * u * k },
  ];
}

/* 글 뭉치 하나를 앉힌다 → 블록 배열.
   opt.sty: 칸마다 얹는 꾸미기(textLayer.cleanStyle 을 거친 것). 크기 · 글꼴 · 정렬 · 강조는 쌓기 전에 넣어 뭉치가 다시
   흐르고(키운 칸 아래가 밀려난다), 옮김(dx · dy)은 다 앉힌 뒤 그 칸만 옮긴다. opt.boxes: 칸이 차지한 자리를 받아 갈 그릇. */
function layoutStack(st, text, W, H, H0, opt) {
  const u = W / 1080, sty = (opt && opt.sty) || {};
  const live = [], boldTerms = parseTerms(text.bold);
  for (const it0 of st.items) {
    const t = clean(text[it0.f], it0.max || 900);
    if (!t.trim()) continue;
    const s0 = sty[it0.f] || null, fo = s0 && s0.font && TL.FONT_OPTS[s0.font];
    let it = styleOf(it0, t);
    if (fo) it = { ...it, font: fo.font, fb: fo.fallback };         // 글꼴은 먼저 — 한 줄 맞춤(fit)이 이 글꼴로 잰다
    /* paras: 빈 줄로 나눈 문단을 따로 앉힌다(문단 사이 = 한 줄 + paraGap). 줄 수 한도는 문단들이 나눠 쓴다. */
    const parts = it.paras ? t.split(/\n[ \t]*\n+/).map((p) => p.trim()).filter(Boolean) : [t];
    let left = it.n || 2;
    parts.forEach((p, pi) => {
      if (left <= 0) return;
      const b = itemBlock(it, p, u, left, boldTerms);
      let k = 1;
      const px0 = b.px;
      if (s0) {
        k = Number(s0.s) > 0 ? s0.s / 100 : 1;
        const one = it.fit && b.maxLines === 1;
        TL.styleBlock(b, { ...s0, dx: 0, dy: 0 }, u);
        /* 한 줄로 두는 칸(큰 낱말)은 키워도 접지 않는다 — 글상자를 같이 넓힌다. */
        if (one && k !== 1) { b.maxLines = 1; if (k > 1) b.maxW *= k; }
        if (k !== 1) b.shrink = (b.shrink || 1) * k;                  // 괄호 · 붙임 글자도 같이 커진다
      }
      const n = TL.layoutBlock({ ...b, baseline: 0 }).lines.length;
      if (!n) return;
      left -= n;
      /* 키운 만큼 위아래 이웃과의 사이를 벌린다(글자 키가 위로 0.75 · 아래로 0.2 자란다고 본다). 100% 면 0. */
      live.push({ it, b, n, f: it0.f, para: pi, s0, k, up: (k - 1) * px0 * 0.75, down: (k - 1) * px0 * 0.2 });
    });
  }
  if (!live.length) return [];
  /* 첫 블록의 첫 줄을 0 으로 놓고 아래로 쌓는다. */
  let cur = 0;
  live.forEach((e, i) => {
    if (i > 0) {
      if (e.para > 0) cur += e.b.lead + (e.it.paraGap != null ? e.it.paraGap : e.it.lead) * u;
      else cur += (e.it.gap || 0) * u + e.up + live[i - 1].down;
    }
    e.first = cur; cur += (e.n - 1) * e.b.lead; e.last = cur;
  });
  /* 매달 줄. '$start' · '$end' · '$mid' 는 뭉치 전체의 첫 줄 · 마지막 줄 · 한가운데.
     칸 이름이면 그 블록의 첫 줄(at: 'last' · 'mid' 로 바꾼다). */
  const end = live[live.length - 1];
  let ref;
  if (st.hold === '$start') ref = live[0].first;
  else if (st.hold === '$end') ref = end.last;
  else if (st.hold === '$mid') ref = (live[0].first + end.last) / 2;
  else {
    const mine = live.filter((e) => e.f === st.hold);
    if (mine.length) {
      const a = mine[0].first, z = mine[mine.length - 1].last;
      ref = st.at === 'last' ? z : (st.at === 'mid' ? (a + z) / 2 : a);
    } else {
      /* 매달 칸이 비었다. 앞 블록이 있으면 그 블록은 제자리에 둔다(빈 칸이 있던 자리 = 앞 블록 마지막 줄 + 간격).
         앞 블록이 없으면 뒤따르는 블록의 첫 줄을 그 자리로 올린다. */
      const names = st.items.map((it) => it.f), hi = names.indexOf(st.hold);
      const before = live.filter((e) => names.indexOf(e.f) < hi), after = live.find((e) => names.indexOf(e.f) > hi);
      if (before.length) ref = before[before.length - 1].last + (st.items[hi].gap || 0) * u;
      else ref = after ? after.first : end.last;
    }
  }
  const shift = mapY(st.y, st.pin, H, H0, u) - ref;
  const out = [];
  for (const e of live) {
    e.b.baseline = e.first + shift + (e.it.dy || 0) * u;
    const from = out.length;
    out.push(e.b);
    if (e.it.wrap) wrapBlocks(e.it, e.b, u).forEach((x) => out.push(x));
    if (e.it.mark && e.para === 0) {
      /* 블록 옆에 붙는 고정 글자(인터뷰의 Q · 따옴표). 여럿이면 배열로 적는다. */
      (Array.isArray(e.it.mark) ? e.it.mark : [e.it.mark]).forEach((m, mi) => {
        out.push({ key: e.f + '_m' + mi, font: m.font, text: m.t, x: m.x * u, align: 'left', maxW: 4000, maxLines: 1, px: m.px * u * e.k, lead: m.px * u * e.k, trackEm: 0, baseline: e.b.baseline + m.dy * u * e.k, color: e.b.color, scaleY: 1 });
      });
    }
    /* 옮김 · 그림자 · 자리 적기는 그 칸에 딸린 블록(괄호 · 붙임 글자)까지 같이. */
    for (let q = from; q < out.length; q++) {
      const b = out[q];
      if (e.s0) {
        if (e.s0.dx) b.dx = e.s0.dx * u;
        if (e.s0.dy) b.dy = e.s0.dy * u;
        if (e.s0.sh) b.sh = e.s0.sh;
        if (e.s0.sh === 'on') b.shadow = TL.shadowOf(e.s0, u);
      }
      if (opt && opt.boxes) b.sink = opt.boxes;
    }
  }
  return out;
}

/* 글자 그림자(포토샵 드롭 섀도 · 각도 90° = 바로 아래). op 0~1 · dy 거리 · sigma 흐림(크기의 절반). */
async function dropLayer(png, W, H, sh, u) {
  const { data } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const alpha = Buffer.alloc(W * H);
  for (let i = 0; i < W * H; i++) alpha[i] = data[i * 4 + 3];
  const sigma = Math.max(0.3, sh.sigma * u), k = sigma >= 16 ? 8 : (sigma >= 6 ? 4 : 1);
  const sw = Math.max(1, Math.round(W / k)), shh = Math.max(1, Math.round(H / k));
  /* 줄이기+흐리기와 늘리기를 파이프라인 둘로 나눈다 — sharp 는 한 파이프라인의 resize 를 하나만 남긴다(textLayer.withShadow 참고). */
  const down = await sharp(alpha, { raw: { width: W, height: H, channels: 1 } })
    .resize(sw, shh, { fit: 'fill', kernel: 'cubic' }).blur(Math.max(0.3, sigma / k)).raw().toBuffer({ resolveWithObject: true });
  const up = await sharp(down.data, { raw: { width: down.info.width, height: down.info.height, channels: down.info.channels } })
    .resize(W, H, { fit: 'fill', kernel: 'cubic' }).raw().toBuffer({ resolveWithObject: true });
  const ch = up.info.channels, dy = Math.round(sh.dy * u);
  const rgba = Buffer.alloc(W * H * 4);
  for (let y = Math.max(0, dy); y < H; y++) {
    for (let x = 0; x < W; x++) rgba[(y * W + x) * 4 + 3] = Math.round(up.data[((y - dy) * W + x) * ch] * sh.op);
  }
  return { input: rgba, raw: { width: W, height: H, channels: 4 }, left: 0, top: 0 };
}

/* '어두운 색' 혼합 상자 — 사진이 상자 색보다 어두운 곳은 사진이 비친다((패션위크) 타입2 썸네일의 빨간 줄).
   사진이 없으면(미리보기에 사진을 못 받았을 때) 그냥 칠한다. */
async function darkerBoxes(rects, color, base, W, H) {
  const rgba = Buffer.alloc(W * H * 4);
  let px = null;
  if (base) px = await sharp(base).removeAlpha().raw().toBuffer();
  const lum = (r, g, b) => 0.3 * r + 0.59 * g + 0.11 * b, L0 = lum(color[0], color[1], color[2]);
  for (const r of rects) {
    const x0 = Math.max(0, Math.round(r.x)), x1 = Math.min(W, Math.round(r.x + r.w)), y0 = Math.max(0, Math.round(r.y)), y1 = Math.min(H, Math.round(r.y + r.h));
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = (y * W + x) * 4;
      if (px) { const j = (y * W + x) * 3; if (lum(px[j], px[j + 1], px[j + 2]) < L0) continue; }
      rgba[i] = color[0]; rgba[i + 1] = color[1]; rgba[i + 2] = color[2]; rgba[i + 3] = 255;
    }
  }
  return { input: rgba, raw: { width: W, height: H, channels: 4 }, left: 0, top: 0 };
}

/* 고르는 칸(choice)에 따라 표의 일부를 갈아 끼운다. 안 골랐으면 가운데 것 — 화면의 기본과 같다. */
function choiceDefault(spec, key) {
  const f = spec.fields.find((x) => x.key === key);
  return f.options[Math.floor(f.options.length / 2)].key;
}
function pickVariant(spec, text) {
  if (!spec.by) return spec;
  const keys = Array.isArray(spec.choice) ? spec.choice : [spec.choice];
  const val = keys.map((k) => {
    const f = spec.fields.find((x) => x.key === k), v = String(text[k] || '');
    return f.options.some((o) => o.key === v) ? v : choiceDefault(spec, k);
  }).join('.');
  return { ...spec, ...(spec.by[val] || {}) };
}
function sheetBg(spec, text) {
  const v = pickVariant(spec, text || {});
  return v.bg || null;
}

async function imageLayer(im, W, H, H0) {
  const u = W / 1080;
  const w = Math.max(1, Math.round(im.w * u));
  let buf = await sharp(fs.readFileSync(path.join(ASSETS, im.file))).resize({ width: w }).ensureAlpha().png().toBuffer();
  if (im.color) {
    /* 모양(알파)만 쓰고 색을 갈아 칠한다. */
    const { data, info } = await sharp(buf).raw().toBuffer({ resolveWithObject: true });
    for (let i = 0; i < info.width * info.height; i++) { data[i * 4] = im.color[0]; data[i * 4 + 1] = im.color[1]; data[i * 4 + 2] = im.color[2]; }
    buf = await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
  }
  const meta = await sharp(buf).metadata();
  const left = Math.round(im.x * u), top = Math.round(mapY(im.y, im.pin || 'top', H, H0, u));
  /* 캔버스 밖으로 나가는 부분은 잘라 낸다(sharp 는 음수 자리와 넘치는 겹을 받지 않는다). */
  const cl = Math.max(0, -left), ct = Math.max(0, -top);
  const cw = Math.min(meta.width - cl, W - Math.max(0, left)), chh = Math.min(meta.height - ct, H - Math.max(0, top));
  if (cw <= 0 || chh <= 0) return null;
  const cut = (cl || ct || cw !== meta.width || chh !== meta.height)
    ? await sharp(buf).extract({ left: cl, top: ct, width: cw, height: chh }).png().toBuffer() : buf;
  return { input: cut, left: Math.max(0, left), top: Math.max(0, top) };
}

/* 분할 배치 — 밝은 판을 깔고 사진 두 장을 창에 채워 넣는다.
   창은 판형에 맞춰 늘어난다: 위 창은 위 여백에서 가운데 띠까지, 아래 창은 띠에서 아래 여백까지
   (4:5 에서 PSD 의 Top Box 23,26–1057,634 · Bottom Box 23,716–1057,1327 이 된다).
   위 창 = 이 장의 사진(확대 · 이동을 마친 캔버스), 아래 창 = 따로 고른 사진. 없으면 회색으로 비워 둔다. */
function splitFrames(sp, W, H) {
  const u = W / 1080, g = Math.round(sp.gutter * u), mid = H / 2, w = W - 2 * g;
  const top = { x: g, y: Math.round(sp.top * u), w, h: 0 }, bot = { x: g, y: Math.round(mid + sp.half * u), w, h: 0 };
  top.h = Math.max(1, Math.round(mid - sp.half * u) - top.y);
  bot.h = Math.max(1, Math.round(H - sp.bottom * u) - bot.y);
  return { top, bot };
}
/* base: 위 창에 넣을 그림. 굽기 · 미리보기 모두 **창 크기로 앉힌 사진**을 넘긴다(확대 · 이동이 창 안에서 먹는다).
   크기가 달라도 창에 채워 넣으므로 깨지지는 않는다. */
async function splitLayers(sp, base, photo2, W, H) {
  const { top, bot } = splitFrames(sp, W, H), fw = top.w;
  const out = [{ input: { create: { width: W, height: H, channels: 4, background: { r: sp.bg[0], g: sp.bg[1], b: sp.bg[2], alpha: 1 } } }, left: 0, top: 0 }];
  const fill = async (buf, fr) => {
    const img = buf
      ? await sharp(buf, { failOn: 'none' }).rotate().resize(fw, fr.h, { fit: 'cover', position: 'centre' }).flatten({ background: '#000000' }).png().toBuffer()
      : await sharp({ create: { width: fw, height: fr.h, channels: 3, background: '#cfcfcf' } }).png().toBuffer();
    out.push({ input: img, left: fr.x, top: fr.y });
  };
  await fill(base, top);
  await fill(photo2 && photo2.length ? photo2 : null, bot);
  return out;
}

/**
 * 틀의 겹들. base(사진이 앉은 캔버스)는 '어두운 색' 상자와 분할 배치만 쓴다.
 * photos: 둘째 사진들 { 칸 이름: Buffer } — 분할 배치의 아래 사진.
 * @returns {Promise<Array>} sharp composite 겹
 */
async function layersSheet(spec, base, W, H, text, photos, opt) {
  const v = pickVariant(spec, text), H0 = spec.H0 || 1350, u = W / 1080, out = [];
  /* fixed: 판에 붙어 있는 겹(사진 창 · 어두운 막 · 띠) — '틀 전체 옮기기' 에 따라가지 않는다(pageTemplates.buildMoved). */
  if (v.split) (await splitLayers(v.split, base, photos && photos.p2, W, H)).forEach((l) => { l.fixed = true; out.push(l); });
  for (const sh of (v.shades || [])) {
    const l = await shadeLayer(sh, W, H, H0);
    if (l) { l.fixed = true; out.push(l); }
  }
  for (const im of (v.images || [])) {
    const l = await imageLayer(im, W, H, H0);
    if (l) out.push(l);
  }
  if (v.rects && v.rects.length) {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '">' + v.rects.map((r) => {
      const y = mapY(r.y, r.pin || 'mid', H, H0, u);
      return '<rect x="' + (r.x * u).toFixed(2) + '" y="' + y.toFixed(2) + '" width="' + (r.w * u).toFixed(2) + '" height="' + (r.h * u).toFixed(2) + '" fill="' + r.color + '"/>';
    }).join('') + '</svg>';
    out.push({ input: await sharp(Buffer.from(svg)).png().toBuffer(), left: 0, top: 0 });
  }
  for (const st of (v.stacks || [])) {
    const blocks = layoutStack(st, text, W, H, H0, opt);
    if (!blocks.length) continue;
    for (const it of st.items) {
      if (!(it.box && it.box.darker)) continue;
      const rects = [];
      blocks.filter((b) => b.key === it.f).forEach((b) => (TL.layoutBlock(b).rects || []).forEach((r) => rects.push(r)));
      if (rects.length) out.push(await darkerBoxes(rects, it.box.rgb, base, W, H));
    }
    if (!st.shadow) {
      /* 그림자가 없는 뭉치 — 칸에서 그림자를 켰으면 글자 겹이 알아서 깐다(textLayerPng). */
      const png0 = await TL.textLayerPng({ W, H, blocks });
      if (png0) out.push({ input: png0, left: 0, top: 0 });
      continue;
    }
    /* 그림자가 있는 뭉치 — 틀의 그림자(dropLayer)를 쓴다. 칸에서 끈 블록과, 제 그림자를 따로 켠 블록(b.shadow — 글자 겹이 깐다)은
       틀의 그림자 밑그림에서 뺀다. */
    const plain = blocks.map((b) => (b.sh ? { ...b, sh: undefined } : b));
    const png = await TL.textLayerPng({ W, H, blocks: plain });
    if (!png) continue;
    const own = (b) => b.sh === 'off' || !!b.shadow;
    const lit = blocks.some(own) ? plain.filter((b, i) => !own(blocks[i])).map((b) => ({ ...b, sink: undefined })) : null;
    const src = lit ? (lit.length ? await TL.textLayerPng({ W, H, blocks: lit }) : null) : png;
    if (src) out.push(await dropLayer(src, W, H, st.shadow, u));
    out.push({ input: png, left: 0, top: 0 });
  }
  return out;
}

function getSheet(brand, key) {
  const b = SHEETS[String(brand || '').toLowerCase()];
  return (b && Object.prototype.hasOwnProperty.call(b, key)) ? b[key] : null;
}

module.exports = { SHEETS, getSheet, layersSheet, splitFrames, layoutStack, shadeLayer, sheetBg, pickVariant, mapY, unmapY, curveAt, hasHangul, RED };
