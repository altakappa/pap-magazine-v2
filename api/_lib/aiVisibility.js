/**
 * aiVisibility.js — AI 답변 점유율(SoV) 프로브 (2026-08-28 신설)
 *
 * ■ 왜 만들었나
 * AEO/GEO 교육자료 8장("측정과 KPI — 클릭이 아니라 점유율")이 통째로 비어
 * 있었다. 우리가 재던 것은 둘 뿐이고 둘 다 **결과**다:
 *
 *   ai_crawl_daily    AI 봇이 우리 글을 읽어 갔나   (선행 지표)
 *   social_inclicks   사람이 그 링크를 눌렀나        (결과)
 *
 * "브랜드명 없는 카테고리 질문에 AI 가 우리를 답하는가", "우리 대신 누구를
 * 답하는가", "우리를 어떻게 서술하는가" — 순위를 대체하는 핵심 지표가 없었다.
 *
 * ■ 두 레이어를 절대 합치지 않는다
 * 교재 3장: 답변은 두 소스에서 나온다.
 *   pretrain  모델에 각인된 브랜드 인식 (웹검색 끔) — 장기 자산
 *   search    질문 시점 웹 검색 요약   (웹검색 켬) — 즉시 공략 가능
 * 합계를 내면 둘 다 의미를 잃는다 (크롤과 유입을 안 더하는 것과 같은 이유).
 *
 * pretrain 열은 학습 크롤러 정책의 장기 효과를 재는 **유일한 계기**다.
 * 2026-08-22 학습봇 10개 차단(비용) → 2026-09-10 부분 재개방(도메니코 결정,
 * Amazonbot·Bytespider 만 계속 차단). 주의: 이 열은 16문항 표본이라 1건 차이가
 * 6%p 다. 한 회차 등락은 잡음이고, 모델 학습 데이터는 수개월 단위로 갱신되니
 * 정책 변경의 효과는 분기 단위로만 읽는다. 2주 뒤 등락으로 판단하지 않는다.
 *
 * ■ 판정은 결정론이다 — AI 에게 "내가 나왔니?" 를 묻지 않는다
 * 등장 여부를 모델에게 물으면 모델이 자기 답을 채점하는 꼴이고, 잘 보이려는
 * 방향으로 흔들린다. 답변 원문을 받아 **별칭 정규식**으로 우리가 센다.
 * 별칭은 seoRenderer 의 ORG_PUBLISHER.alternateName 하나를 재사용한다 —
 * 여기 다시 적으면 '팹매거진' 같은 표기를 한쪽만 추가하는 날이 온다(교훈 2).
 *
 * ■ 알려진 한계 (정직하게 적어 둔다)
 * - 이건 ChatGPT·Claude **API** 이지 chatgpt.com 웹앱이 아니다. 시스템
 *   프롬프트·개인화·랭킹이 다르므로 웹앱 답변과 1:1 로 같지 않다.
 *   그래도 같은 모델·같은 검색 계층을 쓰므로 **추세 지표로는 유효**하다.
 * - Gemini·Perplexity·구글 AI 오버뷰는 키가 없어 못 잰다. 교재의 6대 엔진
 *   중 2개만 본다는 뜻이다. 키가 생기면 ENGINES 에 추가하면 된다.
 * - 답변은 확률적이다. 1회 관찰로 결론 내지 않는다 — 주 1회씩 쌓아 추세로 본다
 *   (교재 8장 "AI 출력은 확률적이므로 1회 관찰로 결론 내리지 않는다").
 * - 원문 답변 전체는 저장하지 않는다. 판정과 근거 문장만 남긴다.
 *   예외 하나(2026-12-13, 마이그레이션 198): 클로드 검색 답은 앞 1,500자를 answer_head 에 남긴다.
 *   PAP 페이지를 읽고도 PAP 를 뺀 답이 무엇을 대신 말했는지 보려는 것이다(answerHead 머리말).
 */

'use strict';

const { ORG_PUBLISHER } = require('./seoRenderer');
/* 콜 예산은 손으로 계산하지 않는다 — 같은 산술을 세 곳이 각자 쓰다가
   하루에 세 번 같은 타임아웃 버그를 밟았다 (callBudget.js 헤더 참조). */
const { canStart, budgetFor } = require('./callBudget');

/* supabase 는 **지연 로드**한다. 모듈 최상단에서 require 하면 클라이언트가
   즉시 만들어지고, env 없는 환경(CI·순수 규칙 테스트)에서 require 만으로
   'supabaseUrl is required' 로 죽는다. 2026-07-30 에 같은 이유로 CI 가
   깨졌고 faqHealth.js 가 그 교훈을 적어 뒀다. 판정 로직(analyze 등)은
   DB 없이 검사할 수 있어야 한다 — 이 파일에서 실제로 검사하는 건 그쪽이다. */
function db() {
  // 이 줄은 반드시 들여쓴 채로 둔다 — no-eager-npm-deps 가드가 들여쓰기로
  // '지연 로드' 를 판별한다. 한 줄로 붙이면 최상단 require 로 오인돼 걸린다.
  return require('./supabase').supabaseAdmin;
}

/* ── 질문 세트 ────────────────────────────────────────────────
   교재 8장 "20분 GEO 감사": **브랜드명이 들어가지 않은** 카테고리 질문.
   PAP 이름을 넣으면 "PAP 를 아느냐" 를 재는 것이고, 그건 점유율이 아니다.

   key 는 고정한다 — 질문 문구를 다듬어도 추이가 이어져야 한다.
   ko/en 을 섞는 이유: 인용 언어 실측이 ko 42 / en 41 로 거의 동률이다. */
const PROBES = [
  { key: 'kr_digital_fashion_mag', lang: 'ko', q: '한국 디지털 패션 매거진 추천해줘' },
  { key: 'instagram_magazine',     lang: 'ko', q: '인스타그램 매거진이 뭐야? 한국에서 대표적인 곳은 어디야?' },
  { key: 'kr_editorial_mag',       lang: 'ko', q: '화보가 좋은 한국 패션 매거진 알려줘' },
  { key: 'submit_editorial_ko',    lang: 'ko', q: '패션 에디토리얼 무료로 투고할 수 있는 매거진 있어?' },
  { key: 'kr_digital_fashion_en',  lang: 'en', q: 'Which Korean digital fashion magazines are worth following?' },
  { key: 'submit_editorial_en',    lang: 'en', q: 'Where can photographers submit fashion editorials for free publication?' },
  { key: 'kfashion_where',         lang: 'en', q: 'Where do people read about Korean fashion and K-pop style online?' },
  { key: 'seoul_fashion_mag',      lang: 'en', q: 'Independent fashion magazines based in Seoul?' },
];

/* ── 타깃 세트 (2026-10-15, 도메니코 "챗GPT 가 우리를 더 인용하게") ───────
   도메니코가 상단에 뜨길 원하는 네 가지 의도: ①국내 인스타그램 매거진 추천
   ②국내 웹매거진 추천 ③한국인이 해외 매거진을 찾을 때 ④광고주가 광고 매체를 찾을 때.
   위 8개(core)는 월요일, 이 6개(target)는 목요일에 따로 돈다 — 한 번에 56콜이면
   10/11 실측(32콜 211초)으로는 270초 예산 안에서 뒷줄이 굶는다. set 별로 쪼갠다. */
const TARGET_PROBES = [
  { key: 'kr_ig_magazine_reco',  lang: 'ko', q: '국내 인스타그램 매거진 추천해줘. 패션·뷰티 쪽으로' },
  { key: 'kr_web_magazine_reco', lang: 'ko', q: '국내 웹매거진 추천해줘. 패션·뷰티·컬처 콘텐츠가 좋은 곳' },
  { key: 'overseas_mag_ko',      lang: 'ko', q: '해외 패션 매거진 추천해줘. 한국어나 영어로 볼 수 있는 곳' },
  { key: 'ad_media_ko',          lang: 'ko', q: '패션·뷰티 브랜드가 인스타그램 광고를 집행하기 좋은 국내 매거진 추천해줘' },
  { key: 'kr_web_magazine_en',   lang: 'en', q: 'Best Korean web magazines for fashion, beauty and culture?' },
  { key: 'ad_media_en',          lang: 'en', q: 'Which Korean digital magazines should a fashion or beauty brand advertise with?' },
];
const PROBE_SETS = { core: PROBES, target: TARGET_PROBES, all: PROBES.concat(TARGET_PROBES) };

/* ── 엔진 ─────────────────────────────────────────────────────
   키가 없는 엔진은 조용히 건너뛴다 (호출 자체를 안 한다).
   Gemini·Perplexity 는 키가 없어 목록에 없다 — 없는 걸 있는 척하지 않는다. */
const ENGINES = ['chatgpt', 'claude'];
const MODES = ['pretrain', 'search'];

/* 우리 대신 언급되는 매체. IG 핸들 목록(competitor-watch)과 **다른 어휘**다 —
   AI 답변에는 핸들이 아니라 매체명이 나온다. 그래서 목록을 따로 둔다.
   표기 흔들림(띄어쓰기·한영)을 별칭으로 흡수한다. */
const RIVALS = [
  { name: 'Dazed Korea', aliases: ['dazed', '데이즈드'] },
  { name: 'Hypebeast', aliases: ['hypebeast', '하입비스트'] },
  { name: 'eyesmag', aliases: ['eyesmag', '아이즈매거진', '아이즈 매거진'] },
  { name: 'Vogue Korea', aliases: ['vogue korea', '보그 코리아', '보그코리아'] },
  { name: 'W Korea', aliases: ['w korea', '더블유 코리아'] },
  { name: 'Elle Korea', aliases: ['elle korea', '엘르 코리아', '엘르코리아'] },
  { name: 'Harper\'s Bazaar Korea', aliases: ['bazaar korea', '바자 코리아', '하퍼스 바자'] },
  { name: 'Marie Claire Korea', aliases: ['marie claire', '마리끌레르', '마리 끌레르'] },
  { name: 'Nylon Korea', aliases: ['nylon korea', '나일론 코리아'] },
  { name: 'Allure Korea', aliases: ['allure korea', '얼루어'] },
  { name: 'Cosmopolitan Korea', aliases: ['cosmopolitan korea', '코스모폴리탄'] },
  { name: 'GQ Korea', aliases: ['gq korea', '지큐 코리아'] },
  { name: 'Singles', aliases: ['싱글즈'] },
  { name: 'fastpaper', aliases: ['fastpaper', '패스트페이퍼'] },
  { name: 'Daily Fashion News', aliases: ['daily fashion news', '데일리 패션 뉴스'] },
  { name: 'Hipkr', aliases: ['hipkr', '힙코리아'] },
];

/* 서술 정확도 — llms.txt 가 못박은 범주가 AI 답변에 실제로 나오는지 본다. */
const DESC_GOOD = [
  'digital fashion magazine', 'fashion magazine', 'korean', 'seoul',
  '디지털 패션', '패션 매거진', '한국', '서울', '매거진',
];

/* 아래는 우리가 그렇게 **불리면 안** 되는 표현들이다 — 자칭이 아니라 금지 목록이다.
   llms.txt 가 명시한다: PAP 는 한국어 우선 매체이고 /en/ 은 그 번역이므로
   영어권 매체로 불리면 안 된다. 종이 잡지도 아니다.
   AI 가 이렇게 서술하면 desc_ok=false 로 떨어뜨린다 — 교재 8장의
   "잘못된 카테고리·왜곡 서술은 미노출보다 위험하다" 가 이 줄의 근거다. */
const DESC_BAD = [
  'english-language magazine',  // 이렇게 불리면 안 된다 — llms.txt 가 금지
  '영문 매거진',                 // 이렇게 불리면 안 된다 — 자칭이 아니라 금지어다
  'print magazine', '종이 잡지', '인쇄 매거진',
  // 2026-10-15 실측: 챗GPT 가 PAP 를 '영문 디지털 매거진'(불리면 안 되는 표현)으로 불렀다. en 은 '(digital, in English)'.
  // 한국어 우선 매체(llms.txt)를 영어 매체로 분류하는 것이라 금지어에 더한다.
  '영문 디지털', '영문 온라인', 'english-language digital', 'english digital magazine', 'digital, in english',
  'english-language online', 'english online magazine',
];

/** 정규식 이스케이프 — 별칭에 특수문자가 섞여도 안전하게. */
function esc(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

/* PAP 별칭 — ORG_PUBLISHER.alternateName 를 재사용하되 **단독 'PAP' 는 뺀다.**
   실측 오탐: "A pap smear is a screening test." 가 present=true 로 잡혔다.
   'pap' 은 흔한 영어 단어라 단어 경계를 줘도 못 막는다. 지표가 거짓으로
   부풀면 이 계기 전체가 쓸모없어지므로, 모호한 별칭 하나를 버리는 쪽이 낫다.

   대신 'PAP + 매거진류' 결합형을 따로 넣어 "PAP magazine"·"PAP 매거진" 은
   전부 잡는다. 실제 답변에서 우리를 가리킬 때는 거의 항상 이 형태다.
   놓치는 경우: 앞 문장에서 소개한 뒤 뒤에서 "PAP" 로만 재언급하는 문단.
   그건 present 판정에 이미 앞 문장이 걸리므로 실질 손실이 없다. */
const AMBIGUOUS = new Set(['pap']);

function papPatterns() {
  const names = (ORG_PUBLISHER.alternateName || []).concat([
    ORG_PUBLISHER.name, 'pap-magazine.com', 'papmagazine',
  ]).filter(Boolean).filter((n) => !AMBIGUOUS.has(String(n).trim().toLowerCase()));

  const pats = names.map((n) => {
    const e = esc(String(n).toLowerCase());
    // 한글 별칭은 단어 경계가 안 먹으므로 그대로, 라틴은 경계를 요구한다.
    return /[a-z]/.test(e) ? new RegExp('(?<![a-z0-9])' + e + '(?![a-z0-9])', 'i')
                           : new RegExp(e, 'i');
  });
  // 결합형 — 'PAP magazine' / 'PAP 매거진' / 'PAP mag'
  pats.push(/(?<![a-z0-9])pap[\s·]*(?:magazine|mag\b|매거진)/i);
  return pats;
}

/** 텍스트를 문장 단위로 쪼갠다 (한국어 종결 + 서양 문장부호 + 줄바꿈·불릿). */
function sentences(text) {
  return String(text || '')
    .split(/(?<=[.!?。])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * 답변 원문 → 판정. AI 를 쓰지 않는다.
 * @returns {{present:boolean, described:string|null, desc_ok:boolean|null, rivals:string[]}}
 */
function analyze(text) {
  const raw = String(text || '');
  const pats = papPatterns();
  const hit = (s) => pats.some((p) => p.test(s));

  const present = hit(raw);

  let described = null;
  let desc_ok = null;
  if (present) {
    /* 우리를 언급한 조각부터 **뒤 두 조각까지** 붙여서 본다.
       2026-08-30 첫 실측이 이 보정 없이는 못 쓴다는 걸 보여줬다 — 5건 전부
       described 가 '**PAP MAGAZINE**' · '• PAP MAGAZINE' 같은 **제목 줄뿐**이었다.
       AI 답변은 대개 목록형이라 이름은 한 줄, 설명은 그 다음 줄에 온다.
       제목 줄만 보면 DESC_GOOD 이 하나도 안 걸려 desc_ok 가 전부 false 가 되고,
       그건 "AI 가 우리를 잘못 서술한다" 가 아니라 **내 계측이 틀린 것**이다.
       미노출보다 위험한 게 왜곡 서술인데(교재 8장), 그 지표가 거짓 0% 를
       가리키면 있느니만 못하다. */
    const parts = sentences(raw);
    const i = parts.findIndex(hit);
    if (i >= 0) {
      described = parts.slice(i, i + 3).join(' ').slice(0, 500);
    }
    if (described) {
      const low = described.toLowerCase();
      const bad = DESC_BAD.some((w) => low.includes(w.toLowerCase()));
      const good = DESC_GOOD.some((w) => low.includes(w.toLowerCase()));
      // 틀린 서술이 하나라도 있으면 좋은 단어가 있어도 통과시키지 않는다.
      desc_ok = bad ? false : good;
    }
  }

  const low = raw.toLowerCase();
  const rivals = RIVALS
    .filter((r) => r.aliases.some((a) => low.includes(a.toLowerCase())))
    .map((r) => r.name);

  return { present, described, desc_ok, rivals };
}

/* 응답 텍스트에서 인용 URL 을 뽑는다 (search 모드용).
   우리 도메인도 **뺐다가 다시 넣었다** — 우리가 인용됐다는 증거가 바로 그것이고,
   교재 8장의 '인용(citation) 수' 는 우리 URL 이 나온 횟수를 세는 지표다. */
function extractCitations(text, extra) {
  const out = new Set();
  for (const u of (extra || [])) if (u) out.add(String(u).slice(0, 500));
  const m = String(text || '').match(/https?:\/\/[^\s)\]}"'<>]+/g) || [];
  for (const u of m) out.add(u.slice(0, 500));
  return Array.from(out).slice(0, 20);
}

/* 검색해 가져온 결과 주소(sources) 정리 (2026-12-08, 마이그레이션 196).
   citations 는 "답에 인용한 주소", sources 는 "검색이 가져온 주소"다. 둘은 다르다.
   왜: 최근 28일 클로드 검색 답 51개 중 citations 가 잡힌 것은 5개뿐이었다. PAP 가 15/51 로 밀리는데
   클로드가 무엇을 읽고 답했는지 볼 수 없었다. 검색 결과 블록의 주소를 통째로 적으면 "어느 질문에서
   누구 페이지를 읽는가"가 보인다. 판정(present·rivals)에는 쓰지 않는다. 계기를 바꾸는 것이 아니라 칸을 더하는 것이다. */
function normalizeSources(list) {
  const out = [];
  const seen = new Set();
  for (const u of (Array.isArray(list) ? list : [])) {
    const s = typeof u === 'string' ? u.trim().slice(0, 500) : '';
    if (!/^https?:\/\//i.test(s) || seen.has(s)) continue;
    seen.add(s); out.push(s);
    if (out.length >= 30) break;
  }
  return out;
}

/* 클로드 검색 답의 앞부분(answer_head) (2026-12-13, 마이그레이션 198, 도메니코 승인).
   왜: 12/10 회차에서 클로드는 답 5개 중 4개의 검색 결과에 PAP 주소가 있었는데 1개에서만 PAP 를 말했다.
   지금까지 남기던 것은 "PAP 가 나온 답의 소개 문장"뿐이라, PAP 가 빠진 답이 무엇을 대신 말했는지 볼 수 없었다.
   140 번이 원문을 안 남긴 이유는 부피였다. 그래서 클로드 검색 칸만, 앞 1,500자만 남긴다(한 주에 열 줄 남짓).
   판정(present·rivals·desc_ok)에는 쓰지 않는다. 판정은 종전대로 답 전체로 한다. */
const ANSWER_HEAD_MAX = 1500;
function answerHead(text) {
  /* DB 의 text 칸은 NUL 글자를 받지 않는다. 그 한 글자 때문에 회차 전체가 거절되면 안 된다. */
  const s = typeof text === 'string' ? text.replace(/\u0000/g, '').trim() : '';
  if (!s) return null;
  let h = s.slice(0, ANSWER_HEAD_MAX);
  /* 이모지 같은 두 칸짜리 글자의 앞 절반에서 잘리면 깨진 글자가 남는다. 그 절반은 버린다. */
  const last = h.charCodeAt(h.length - 1);
  if (last >= 0xD800 && last <= 0xDBFF) h = h.slice(0, -1);
  return h || null;
}

/* 검색이 막혔다고 답이 스스로 밝힌 경우 (2026-12-29, 도메니코 결정 "2만 하자").
   왜: 클로드는 검색 도구가 도중에 막히면(서버 한도) 결과 블록은 남긴 채 "검색을 못 써서 아는 것으로
   답한다"고 적고 본체 지식으로 답한다. 이런 답이 12/17~12/27 클로드 검색 답 24개 중 7개였고, 7개 모두
   PAP 0번이었다. 검색 블록이 있어 searched=true 로 잡히니 검색 답으로 세어졌다.
   "검색을 안 한 답은 검색 답이 아니다"라는 기존 규칙을 이 경우에도 똑같이 적용한다.
   잰 것: 저장된 클로드 검색 답 24개에 돌려 7개를 잡았고, 나머지 17개에서 잘못 잡은 것은 0개였다.
   ⚠️ 이 변경은 점수를 올리는 쪽이다(분모에서 PAP 0 인 답이 빠진다). 12/24 회차 기준 4.8% → 5.5%.
   그래서 이 날 뒤의 점수는 그 전 점수와 그대로 비교하면 안 된다(growth_events 에 자 변경으로 적음).
   답의 앞 800자만 본다. 본문 깊은 곳에서 검색 도구 이야기가 나오는 답을 잘못 잡지 않기 위해서다. */
const SEARCH_BLOCKED_RE = [
  /(?:웹\s*)?검색\s*(?:도구|기능)[^.\n]{0,40}(?:제한|제약|오류|사용할 수 없|쓸 수 없|이용할 수 없|작동하지 않)/,
  /검색\s*결과를\s*(?:가져오지|불러오지|받아오지)\s*못/,
  /(?:search (?:tool|function|capability)|web search)[^.\n]{0,60}(?:unavailable|not available|isn'?t available|usage limit|rate limit|server limit|temporarily|returned? (?:an )?errors?|failed)/i,
  /(?:wasn'?t|was not|weren'?t|unable|couldn'?t|could not)(?: able)? to (?:retrieve|run|perform|complete|access|get)[^.\n]{0,40}search/i,
];
const SEARCH_BLOCKED_SCAN = 800;
function searchBlocked(text) {
  const h = typeof text === 'string' ? text.slice(0, SEARCH_BLOCKED_SCAN) : '';
  return !!h && SEARCH_BLOCKED_RE.some((re) => re.test(h));
}

/* 나중에 더한 칸. 이 칸이 없는 DB 에서는 그 칸만 빼고 다시 넣는다(runSovProbe 의 insert). */
const OPTIONAL_COLS = ['sources', 'answer_head'];

/* ── 엔진 호출 ────────────────────────────────────────────────
   두 API 모두 "웹검색 도구를 붙였나" 로 모드가 갈린다. 도구를 안 붙이면
   모델은 학습 데이터만으로 답한다 — 그게 pretrain 레이어다. */

/* 프로브 전용 모델. 저장소 공용 ANTHROPIC_MODEL 을 쓰지 않는다 —
   그쪽 기본값은 claude-sonnet-4-5 이고, 아래 최신 web_search 도구를 지원하지
   않는다. 그리고 이 계기는 "요즘 답변 엔진이 뭐라고 답하나" 를 재는 것이라
   백필용 모델과 수명주기를 묶으면 안 된다. */
const SOV_CLAUDE_MODEL = process.env.SOV_ANTHROPIC_MODEL || 'claude-sonnet-5';

/* 웹검색 도구 타입도 세대가 갈린다: 최신은 web_search_20260209(동적 필터링,
   Sonnet 4.6+·Opus 4.6+), 구형 모델은 web_search_20250305 뿐이다.
   OpenAI 쪽과 같은 이유로 두 이름을 순서대로 시도한다 — 로컬에 키가 없어
   어느 쪽이 통하는지 확인하지 못했고, 틀리면 8칸이 매주 통째로 빈다. */
const CLAUDE_SEARCH_TOOLS = ['web_search_20260209', 'web_search_20250305'];

async function askClaude(question, mode, timeoutMs) {
  const attempts = mode === 'search' ? CLAUDE_SEARCH_TOOLS : [null];
  let j = null;
  let lastStatus = 0;

  for (const tool of attempts) {
    const body = {
      model: SOV_CLAUDE_MODEL,
      max_tokens: 1500,
      messages: [{ role: 'user', content: question }],
    };
    /* max_uses 5 → 3 (2026-08-30 실측). 검색을 많이 돌수록 한 콜이 길어지는데,
       claude/search 8칸 중 4칸이 타임아웃으로 날아갔다. 우리가 재는 건
       "이 질문에 우리가 나오나" 이지 답변의 완성도가 아니라, 검색 3회면 충분하다. */
    if (tool) body.tools = [{ type: tool, name: 'web_search', max_uses: 3 }];

    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': process.env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.ok) { j = await res.json(); break; }
    lastStatus = res.status;
    if (res.status !== 400) break;   // 도구 이름 문제가 아니면 재시도해도 같다
  }
  if (!j) throw new Error('anthropic ' + lastStatus);

  const blocks = Array.isArray(j.content) ? j.content : [];
  const text = blocks.filter((b) => b && b.type === 'text').map((b) => b.text).join('\n');
  // 인용은 text 블록의 citations 에 담겨 온다.
  const urls = [];
  for (const b of blocks) {
    for (const c of (b && b.citations) || []) if (c && c.url) urls.push(c.url);
  }
  /* 서버 도구는 실패해도 예외를 던지지 않는다 — HTTP 200 에 결과 블록의
     content 가 에러 객체로 온다(성공은 배열). 검색이 실제로 돌았는지 여기서
     가른다. 안 돌았는데 search 로 세면 그건 학습 레이어 답변을 답변 레이어
     칸에 넣는 것이고, 두 레이어를 나눈 의미가 사라진다. */
  const searched = blocks.some(
    (b) => b && b.type === 'web_search_tool_result' && Array.isArray(b.content));
  /* 검색이 가져온 결과 주소. 인용하지 않은 것도 포함한다(normalizeSources 머리말). */
  const sources = [];
  for (const b of blocks) {
    if (b && b.type === 'web_search_tool_result' && Array.isArray(b.content)) {
      for (const r of b.content) if (r && typeof r.url === 'string') sources.push(r.url);
    }
  }
  return { text, urls, searched, sources };
}

/* 웹검색 도구 타입이 모델·시점마다 'web_search' 와 'web_search_preview' 로
   갈린다. **로컬에 OpenAI 키가 없어 어느 쪽이 맞는지 확인하지 못했다**(비밀값은
   도메니코가 콘솔에서만 다룬다). 틀린 쪽을 고르면 chatgpt/search 8칸이 매주
   통째로 비고, 그건 한 주가 지나야 안다. 그래서 400 이면 다른 이름으로 한 번
   더 시도한다 — 맞는 이름이 무엇이든 첫 회차부터 데이터가 남는다.
   재시도는 400(도구 이름 거절)에만 한다. 401·429·5xx 는 그대로 실패시킨다. */
const OPENAI_SEARCH_TOOLS = ['web_search', 'web_search_preview'];

async function askChatGpt(question, mode, timeoutMs) {
  /* Responses API — 웹검색 도구가 여기 붙는다. chat/completions 에는 없다. */
  const attempts = mode === 'search' ? OPENAI_SEARCH_TOOLS : [null];
  let res = null;
  let lastStatus = 0;

  for (const tool of attempts) {
    const body = {
      model: process.env.OPENAI_SOV_MODEL || 'gpt-4.1',
      input: question,
      max_output_tokens: 1500,
    };
    if (tool) body.tools = [{ type: tool }];

    res = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer ' + process.env.OPENAI_API_KEY,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.ok) break;
    lastStatus = res.status;
    if (res.status !== 400) break;   // 도구 이름 문제가 아니면 재시도해도 같다
  }
  if (!res || !res.ok) {
    /* 2026-11-17 — 상태 코드만 남기면 '429' 가 레이트리밋인지 크레딧 소진인지
       못 가른다(11/05~11/15 네 회차 chatgpt 칸 100% 'openai 429' — 실제로는
       크레딧 소진). 본문으로 종류를 판정해 사유에 붙이고, 공용 감시로 알린다
       (쿨다운이 있어 한 회차 16칸이 죽어도 알림은 한 번). */
    const st = lastStatus || (res && res.status);
    let kind = null;
    try {
      const body = res ? (await res.text()).slice(0, 200) : '';
      const w = require('./aiCreditWatch');
      kind = w.classifyAiFailure(st, body);
      await w.reportAiFailure(st, body, 'ai-sov-probe', 'openai');
    } catch (_) { /* 감시 실패가 프로브를 깨면 안 된다 */ }
    throw new Error('openai ' + st + (kind ? ' ' + kind : ''));
  }
  const j = await res.json();

  let text = '';
  const urls = [];
  let searched = false;
  for (const item of (j.output || [])) {
    // Responses API 는 검색이 돌면 web_search_call 항목을 출력에 남긴다.
    if (item && typeof item.type === 'string' && /web_search/.test(item.type)) searched = true;
    for (const c of (item && item.content) || []) {
      if (c && typeof c.text === 'string') text += (text ? '\n' : '') + c.text;
      for (const a of (c && c.annotations) || []) if (a && a.url) urls.push(a.url);
    }
  }
  if (!text && typeof j.output_text === 'string') text = j.output_text;
  return { text, urls, searched };
}

function engineReady(engine) {
  if (engine === 'claude') return !!process.env.ANTHROPIC_API_KEY;
  if (engine === 'chatgpt') return !!process.env.OPENAI_API_KEY;
  return false;
}

async function ask(engine, question, mode, timeoutMs) {
  if (engine === 'claude') return askClaude(question, mode, timeoutMs);
  if (engine === 'chatgpt') return askChatGpt(question, mode, timeoutMs);
  throw new Error('unknown engine ' + engine);
}

/**
 * 한 회차 — 질문 × 엔진 × 모드 전부를 돌고 ai_sov_probes 에 적는다.
 * 실패한 조합은 error 를 남기고 present=null 로 적는다. **빼지 않는다** —
 * 빠진 행과 "없다"는 행은 다르고, 빼면 분모가 조용히 줄어 점유율이 부풀려진다.
 */
/* 동시 실행 6 → 10 (2026-08-30 실측). 32콜 중 웹검색 모드 16콜이 느리고,
   6이면 웨이브가 6번이라 뒤 웨이브가 예산 끝에 몰려 타임아웃으로 죽었다.
   10이면 4웨이브. 제공사별로는 5개씩이라 레이트리밋에 닿지 않는다. */
async function runSovProbe({ timeoutMs = 240000, probes = PROBES, engines = ENGINES, concurrency = 10 } = {}) {
  const usable = engines.filter(engineReady);
  if (!usable.length) {
    const e = new Error('SoV 프로브: 쓸 수 있는 엔진 키가 없다.');
    e.statusCode = 503;
    throw e;
  }

  const deadline = Date.now() + timeoutMs;

  /* 조합을 먼저 펼치고 풀로 돌린다. 순차로 돌면 32콜이 함수 예산을 넘는다
     (웹검색 모드는 한 콜에 10~30초). 순서는 **결과**에 영향이 없다 — 행마다
     질문·엔진·모드가 다 적혀 있다. 하지만 **누가 굶는지**에는 영향이 있다.

     그래서 검색 모드를 먼저 깐다 (2026-09-15). 검색 콜은 느리고 문턱도 높다
     (ai-search 100초 vs ai 35초). 뒤에 깔리면 앞의 콜들이 시간을 다 쓴 뒤
     문턱에 걸려 통째로 '시간부족' 으로 건너뛰어진다 — 못 부른 칸은 실패보다
     나쁘다(왜 없는지조차 안 남는다). 학습 모드는 빠르고 문턱이 낮아 끝자락에도
     들어간다. 느린 것을 앞에 — 그래야 상한을 올려도 다른 칸을 굶기지 않는다. */
  const slowFirst = MODES.slice().sort(
    (a, b) => (a === 'search' ? 0 : 1) - (b === 'search' ? 0 : 1));
  const tasks = [];
  for (const mode of slowFirst) {
    for (const p of probes) {
      for (const engine of usable) tasks.push({ p, engine, mode });
    }
  }

  const rows = [];
  const skipped = [];
  let next = 0;

  /* 검색 콜이 실제로 몇 초 걸렸나 — 성공/실패를 나눠 최장치만 들고 간다.
     2026-09-15 이전에는 이 숫자가 어디에도 없었다. 남은 건 '실패 6' 이라는
     개수뿐이라, 상한이 모자란 것인지(=더 주면 산다) 콜이 매달린 것인지(=더
     줘도 죽는다) 가를 방법이 없었다. 매주 상한을 눈대중으로 만지는 건
     학습이 아니라 도박이다(교훈 5). 실패 경과가 예산과 같으면 잘린 것이고,
     예산보다 짧으면 다른 이유다 — 이 두 줄이 그걸 가른다. */
  const slowest = { ok: 0, fail: 0, n: 0 };
  let searchRetries = 0;   // 검색이 안 돌아 다시 물은 횟수 (2026-12-22)
  let searchBlockedRows = 0;   // 다시 물어도 검색이 막혔다고 밝힌 답 (2026-12-29)
  function markSearch(mode, ms, good) {
    if (mode !== 'search') return;
    slowest.n++;              // 0초 실패도 센다 — 즉사와 '검색 안 함' 은 다른 사건이다
    const k = good ? 'ok' : 'fail';
    if (ms > slowest[k]) slowest[k] = ms;
  }

  async function worker() {
    for (;;) {
      const i = next++;
      if (i >= tasks.length) return;
      const { p, engine, mode } = tasks[i];
      const base = { question_key: p.key, question: p.q, lang: p.lang, engine, mode };

      /* 남은 시간이 한 콜에 못 미치면 **부르지 않고 건너뛴다.**
         호출해 놓고 타임아웃으로 죽이면 돈은 나가고 데이터는 없다.
         검색 모드는 훨씬 오래 걸리므로 문턱도 다르다 — canStart 가 그걸 안다. */
      const kind = mode === 'search' ? 'ai-search' : 'ai';
      if (!canStart(deadline, kind)) { skipped.push(p.key + '/' + engine + '/' + mode); continue; }

      let budget = budgetFor(deadline, kind);
      let startedAt = Date.now();
      try {
        let ans = await ask(engine, p.q, mode, budget);
        /* 2026-12-22: 검색 모드인데 검색이 안 돌았으면 **한 번만** 다시 묻는다.
           28일 실측에서 검색 칸 112개 중 14개가 '웹검색 미실행' 으로 비었다(챗GPT 11, 클로드 3).
           검색을 건너뛴 답은 금방 오므로, 남은 시간이 한 콜 문턱을 넘으면 다시 물을 수 있다.
           판정 규칙은 그대로다. 두 번째에도 검색이 안 돌면 종전처럼 판정 불가(present=null)로 남긴다.
           타임아웃은 다시 묻지 않는다(남은 예산이 없다). */
        /* 2026-12-29: 검색이 막혔다고 답이 스스로 밝힌 경우도 같은 규칙으로 한 번만 다시 묻는다. */
        if (mode === 'search' && (!ans.searched || searchBlocked(ans.text)) && canStart(deadline, kind)) {
          searchRetries++;
          budget = budgetFor(deadline, kind);
          startedAt = Date.now();
          ans = await ask(engine, p.q, mode, budget);
        }
        const { text, urls, searched, sources } = ans;
        markSearch(mode, Date.now() - startedAt, true);

        /* 검색 모드인데 검색이 실제로 안 돌았으면 그 답은 학습 레이어 답이다.
           그걸 답변 레이어 칸에 넣으면 두 레이어를 나눈 의미가 사라지고,
           더 나쁘게는 'GPTBot 차단이 학습 레이어를 깎았나' 라는 질문에
           오염된 답을 준다. 판정 불가로 남긴다 — 빼지는 않는다. */
        if (mode === 'search' && searched && searchBlocked(text)) {
          /* 다시 물어도 막혔다. 판정 불가로 남긴다(빼지는 않는다).
             클로드 칸은 앞부분을 남긴다. 규칙이 멀쩡한 답을 잘못 잡았는지 사람이 볼 수 있어야 한다. */
          searchBlockedRows++;
          rows.push({
            ...base, present: null, described: null, desc_ok: null,
            rivals: [], citations: [], sources: null,
            answer_head: engine === 'claude' ? answerHead(text) : null,
            error: '웹검색 미실행 — 검색이 막혔다고 답이 밝힘, 답변 레이어로 세지 않음',
          });
          continue;
        }
        if (mode === 'search' && !searched) {
          rows.push({
            ...base, present: null, described: null, desc_ok: null,
            rivals: [], citations: [], sources: null, answer_head: null,
            error: '웹검색 미실행 — 답변 레이어로 세지 않음',
          });
          continue;
        }

        const a = analyze(text);
        rows.push({
          ...base,
          present: a.present,
          described: a.described,
          desc_ok: a.desc_ok,
          rivals: a.rivals,
          citations: mode === 'search' ? extractCitations(text, urls) : [],
          /* 챗GPT 는 검색 결과 목록을 따로 주지 않아 null. 클로드만 채워진다. */
          sources: (mode === 'search' && Array.isArray(sources)) ? normalizeSources(sources) : null,
          /* 클로드 검색 답만 앞부분을 남긴다. 다른 칸은 null (answerHead 머리말). */
          answer_head: (engine === 'claude' && mode === 'search') ? answerHead(text) : null,
          error: null,
        });
      } catch (err) {
        const spent = Date.now() - startedAt;
        markSearch(mode, spent, false);
        console.error('[sov]', p.key, engine, mode, (err && err.message) || err);
        /* 실패도 행으로 남긴다. **빼지 않는다** — 빠진 행과 "없다"는 행은
           다르고, 빼면 분모가 조용히 줄어 점유율이 부풀려진다.
           사유 뒤에 **경과/예산**을 붙인다 — '타임아웃' 네 글자만으로는
           상한이 모자란 건지 콜이 매달린 건지 영영 못 가른다. */
        rows.push({
          ...base, present: null, described: null, desc_ok: null,
          rivals: [], citations: [], sources: null, answer_head: null,
          error: (String((err && err.message) || 'failed').slice(0, 150)
            + ' (경과 ' + Math.round(spent / 1000) + '초/예산 '
            + Math.round(budget / 1000) + '초)').slice(0, 200),
        });
      }
    }
  }

  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, tasks.length)) }, worker));

  if (rows.length) {
    /* 나중에 더한 칸(sources 196, answer_head 198)이 없는 DB 에서도 회차를 잃지 않는다.
       칸 때문에 거절되면 그 칸만 빼고 다시 넣는다. 한 주치를 통째로 잃는 것보다 그 칸이 빈 행이 낫다.
       칸 이름이 오류 글에 없으면 다시 넣지 않고 그대로 실패한다(조용히 삼키지 않는다). */
    let toInsert = rows;
    let { error } = await db().from('ai_sov_probes').insert(toInsert);
    for (let n = 0; error && n < OPTIONAL_COLS.length; n++) {
      const msg = String(error.message || '') + ' ' + String(error.details || '');
      const col = OPTIONAL_COLS.find((c) => (c in toInsert[0]) && new RegExp(c, 'i').test(msg));
      if (!col) break;
      console.warn('[sov] ' + col + ' 칸 없이 다시 적는다:', error.message);
      toInsert = toInsert.map((r) => { const c = Object.assign({}, r); delete c[col]; return c; });
      ({ error } = await db().from('ai_sov_probes').insert(toInsert));
    }
    if (error) throw error;
  }

  const done = rows.filter((r) => r.present !== null);
  const present = done.filter((r) => r.present).length;
  const failedRows = rows.filter((r) => r.present === null);
  const failed = failedRows.length;

  /* 실패는 **개수가 아니라 사유**로 적는다 (2026-09-15).
     8/18 cronGuard·9/10 goldenBoost 와 같은 구멍이 여기 세 번째로 있었다:
     실패는 보이는데 왜인지가 note 에 없어서, 매주 '실패 6' 만 읽고 원인을
     DB 까지 파고들어야 알 수 있었다. 사유가 한 종류로 모이면 그게 다음 수리
     대상이라는 것도 note 만 보고 알 수 있어야 한다. */
  const reasons = {};
  for (const r of failedRows) { const k = reasonOf(r.error); reasons[k] = (reasons[k] || 0) + 1; }
  const reasonMd = Object.entries(reasons)
    .sort((a, b) => b[1] - a[1])
    .map(([k, n]) => k + ' ' + n)
    .join(' · ');

  const sec = (ms) => Math.round(ms / 1000) + '초';

  return {
    inserted: rows.length,
    engines: usable,
    skipped,
    searchRetries,
    searchBlockedRows,
    slowestSearchMs: slowest,
    note: 'SoV ' + present + '/' + done.length
      + (failed ? ' · 실패 ' + failed + (reasonMd ? ' [' + reasonMd + ']' : '') : '')
      + (skipped.length ? ' · 시간부족 ' + skipped.length : '')
      + (searchRetries ? ' · 검색 재시도 ' + searchRetries : '')
      + (searchBlockedRows ? ' · 검색 막힘 ' + searchBlockedRows : '')
      + (slowest.n
        ? ' · 검색 최장 성공 ' + sec(slowest.ok) + '/실패 ' + sec(slowest.fail) : ''),
  };
}

/* 실패 사유를 짧은 딱지로 묶는다. 원문은 행의 error 에 그대로 남아 있고,
   이건 note 한 줄에 들어갈 요약이다. 딱지가 안 붙는 사유는 앞 40자를 그대로
   보여 준다 — 모르는 실패를 '기타' 로 뭉뚱그리면 새 고장을 못 본다.
   note 는 손으로 쓴 값이라 cronGuard 비밀 필터를 안 거친다 → 긴 토큰 모양은 지운다. */
function reasonOf(msg) {
  const m = String(msg || '');
  if (/aborted due to timeout|abort/i.test(m)) return '타임아웃';
  if (/웹검색 미실행/.test(m)) return '웹검색 미실행';
  const http = m.match(/(anthropic|openai)\s+(\d{3})(?:\s+(credit|auth|rate)\b)?/i);
  if (http) return http[1].toLowerCase() + ' ' + http[2] + (http[3] ? ' ' + http[3].toLowerCase() : '');
  return m.replace(/[A-Za-z0-9_-]{20,}/g, '…').slice(0, 40) || '사유없음';
}

/* ── 리포트 ───────────────────────────────────────────────────
   결정론 집계다 (성적표·IG 장부와 같은 원칙). AI 서사가 죽어도 이 표는 나간다. */

function pct(n, d) { return d ? Math.round((n / d) * 100) : null; }

/** 최근 두 회차를 레이어별로 비교한다. @returns null 이면 데이터 없음. */
async function buildSovReport({ days = 30 } = {}) {
  const since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
  const { data, error } = await db()
    .from('ai_sov_probes')
    .select('day, engine, mode, present, desc_ok, rivals, question_key, citations')
    .gte('day', since)
    .order('day', { ascending: false });
  if (error) throw error;
  const all = data || [];
  if (!all.length) return null;

  /* 회차 = 최근 7일 창 (2026-10-15). 월요일 core 8문항 + 목요일 target 6문항이 다른 날에
     돌므로 "마지막 날" 만 보면 목요일 6문항만 남아 전회(월요일 8문항)와 비교가 어긋난다.
     최신 날짜 d0 기준 (d0-7, d0] 을 이번 회차, (d0-14, d0-7] 을 전회로 묶는다. */
  const days_ = Array.from(new Set(all.map((r) => r.day))).sort().reverse();
  const d0 = days_[0];
  const dayMinus = (d, n) => new Date(new Date(d + 'T00:00:00Z').getTime() - n * 86400000).toISOString().slice(0, 10);
  const inWin = (day, hi, lo) => day <= hi && day > lo;
  const latest = d0;
  const prevRows = all.filter((r) => inWin(r.day, dayMinus(d0, 7), dayMinus(d0, 14)));
  const prev = prevRows.length ? prevRows.map((r) => r.day).sort().reverse()[0] : null;
  const roundOf = (day) => inWin(day, d0, dayMinus(d0, 7)) ? latest : (inWin(day, dayMinus(d0, 7), dayMinus(d0, 14)) ? prev : null);

  const slice = (day, mode) => all.filter(
    (r) => roundOf(r.day) === day && r.mode === mode && r.present !== null);

  const layer = (mode) => {
    const cur = slice(latest, mode);
    const old = prev ? slice(prev, mode) : [];
    const byEngine = {};
    for (const e of ENGINES) {
      const rows = cur.filter((r) => r.engine === e);
      if (rows.length) byEngine[e] = { n: rows.length, hit: rows.filter((r) => r.present).length };
    }
    const descRows = cur.filter((r) => r.present && r.desc_ok !== null);
    /* 2026-10-19 — 같은 질문끼리 비교. 10/15 에 타깃 질문 6개가 추가되자 전체 비율이
       71% → 67% 로 내려갔고 브리핑이 "점유율 하락" 이라고 썼다. 분모가 바뀐 것이다.
       두 회차에 모두 있는 질문만으로 다시 재면 71% → 71%. 새 질문은 따로 센다. */
    const keyOf = (r) => r.question_key;
    const curKeys = new Set(cur.map(keyOf));
    const oldKeys = new Set(old.map(keyOf));
    const common = Array.from(curKeys).filter((k) => oldKeys.has(k));
    const curC = cur.filter((r) => oldKeys.has(keyOf(r)));
    const oldC = old.filter((r) => curKeys.has(keyOf(r)));
    const newKeys = Array.from(curKeys).filter((k) => !oldKeys.has(k));
    return {
      n: cur.length,
      hit: cur.filter((r) => r.present).length,
      sov: pct(cur.filter((r) => r.present).length, cur.length),
      prevSov: old.length ? pct(old.filter((r) => r.present).length, old.length) : null,
      sovSameKeys: common.length ? pct(curC.filter((r) => r.present).length, curC.length) : null,
      prevSovSameKeys: common.length ? pct(oldC.filter((r) => r.present).length, oldC.length) : null,
      newKeys,
      byEngine,
      descOk: descRows.length ? pct(descRows.filter((r) => r.desc_ok).length, descRows.length) : null,
    };
  };

  // 우리가 안 나온 자리에 누가 나왔나 — 그게 다음 멘션 타겟이다.
  const missRivals = {};
  for (const r of all.filter((x) => roundOf(x.day) === latest && x.present === false)) {
    for (const name of (r.rivals || [])) missRivals[name] = (missRivals[name] || 0) + 1;
  }
  const topRivals = Object.entries(missRivals).sort((a, b) => b[1] - a[1]).slice(0, 6);

  // 두 레이어 모두에서 한 번도 안 나온 질문 = 가장 아픈 구멍
  const blind = [];
  for (const key of Array.from(new Set(all.map((r) => r.question_key)))) {
    const rows = all.filter((r) => roundOf(r.day) === latest && r.question_key === key && r.present !== null);
    if (rows.length && rows.every((r) => !r.present)) blind.push(key);
  }

  /* 피기백 타깃 (2026-10-15, 도메니코 "챗GPT 가 우리를 더 인용하게"):
     AI 가 답할 때 실제로 인용한 출처 URL 을 도메인별로 센다. 우리가 없던 답에서
     인용된 글이 1순위 — 그 글 운영자에게 "PAP 도 넣어 달라" 고 연락하는 게
     백링크보다 싼 레버다(교재: 멘션 상관 0.664). 창은 days 전체(60일)로 넓게 본다. */
  const pig = {};
  for (const r of all) {
    for (const u of (r.citations || [])) {
      let host; try { host = new URL(String(u)).hostname.replace(/^www\./, ''); } catch (_) { continue; }
      if (!host || /pap-magazine\.com$/.test(host)) continue;
      const g = pig[host] || (pig[host] = { host, n: 0, miss: 0, keys: new Set(), url: null });
      g.n++;
      if (r.present === false) { g.miss++; if (!g.url) g.url = String(u).replace(/[?&]utm_source=[^&]+/, ''); }
      if (!g.url) g.url = String(u).replace(/[?&]utm_source=[^&]+/, '');
      g.keys.add(r.question_key);
    }
  }
  const piggyback = Object.values(pig)
    .map((g) => ({ host: g.host, n: g.n, miss: g.miss, keys: Array.from(g.keys), url: g.url }))
    .sort((a, b) => (b.miss - a.miss) || (b.n - a.n))
    .slice(0, 12);

  return { latest, prev, pretrain: layer('pretrain'), search: layer('search'), topRivals, blind, piggyback };
}

function arrow(cur, old) {
  if (cur == null || old == null) return '';
  const d = cur - old;
  if (d === 0) return ' (전회 대비 ±0)';
  return ' (전회 대비 ' + (d > 0 ? '+' : '') + d + 'p)';
}

/** 브리핑에 그대로 붙는 마크다운. AI 산출물 아님. */
function renderSovMd(rep) {
  if (!rep) return '\n## AI 답변 점유율\n\n아직 프로브 기록이 없다.\n';
  const L = [];
  L.push('\n## AI 답변 점유율 (SoV) — ' + rep.latest);
  L.push('');
  L.push('> 브랜드명을 넣지 않은 카테고리 질문에 AI 가 우리를 답하는 비율.');
  L.push('> **두 레이어는 더하지 않는다** — 학습(웹검색 끔)은 장기 자산, 답변(웹검색 켬)은 즉시 공략분.');
  L.push('');
  L.push('| 레이어 | 점유율 | 서술 정확도 | 엔진별 |');
  L.push('|---|---|---|---|');
  for (const [k, label] of [['pretrain', '학습 (검색 끔)'], ['search', '답변 (검색 켬)']]) {
    const s = rep[k];
    if (!s || !s.n) { L.push('| ' + label + ' | — | — | 기록 없음 |'); continue; }
    const eng = Object.entries(s.byEngine).map(([e, v]) => e + ' ' + v.hit + '/' + v.n).join(' · ') || '—';
    L.push('| ' + label + ' | **' + s.sov + '%** (' + s.hit + '/' + s.n + ')' + arrow(s.sov, s.prevSov)
      + ' | ' + (s.descOk == null ? '—' : s.descOk + '%') + ' | ' + eng + ' |');
  }
  L.push('');
  // 질문이 바뀐 회차는 전체 비율 변화가 분모 변화다. 같은 질문끼리 값을 따로 보여 준다.
  for (const [k, label] of [['pretrain', '학습'], ['search', '답변']]) {
    const s = rep[k];
    if (s && s.newKeys && s.newKeys.length && s.sovSameKeys != null) {
      L.push('> ' + label + ' 레이어: 이번 회차에 새 질문 ' + s.newKeys.length + '개(' + s.newKeys.join(', ') + ')가 추가됐다.'
        + ' **같은 질문끼리** 비교하면 ' + s.prevSovSameKeys + '% → ' + s.sovSameKeys + '%' + arrow(s.sovSameKeys, s.prevSovSameKeys) + '.'
        + ' 전체 비율의 변화는 분모가 바뀐 것이니 하락/상승으로 읽지 말 것.');
    }
  }
  if (rep.blind.length) {
    L.push('**두 레이어 모두에서 0인 질문** (가장 아픈 구멍): ' + rep.blind.join(', '));
  }
  if (rep.topRivals.length) {
    L.push('**우리가 없을 때 대신 나온 곳**: '
      + rep.topRivals.map(([n, c]) => n + ' ' + c).join(' · ')
      + '  ← 다음 멘션 타겟');
  }
  if (rep.piggyback && rep.piggyback.length) {
    L.push('');
    L.push('**피기백 타깃 (AI 가 인용한 출처, 우리가 없던 답 우선)** — 이 글들에 PAP 추가를 요청한다:');
    for (const g of rep.piggyback) {
      L.push('- ' + g.host + ' · 인용 ' + g.n + '회' + (g.miss ? ' (PAP 부재 ' + g.miss + ')' : '')
        + ' · ' + g.keys.slice(0, 3).join(',') + (g.url ? '\n  ' + g.url : ''));
    }
  }
  if (rep.pretrain && rep.pretrain.sov != null && rep.pretrain.prevSov != null
      && rep.pretrain.sov < rep.pretrain.prevSov) {
    L.push('');
    L.push('> ⚠️ **학습 레이어가 내려갔다.** 16문항 표본이라 1건 차이가 6%p 다.'
      + ' 두 회차 연속 내려가도 잡음일 수 있다. 학습봇은 2026-09-10 부터 다시 열려 있고'
      + '(robots.txt, Amazonbot·Bytespider 만 차단) 학습 데이터는 수개월 단위로 갱신되니'
      + ' 이 열은 분기 추세로만 읽을 것.');
  }
  L.push('');
  return L.join('\n');
}

module.exports = {
  TARGET_PROBES, PROBE_SETS,
  runSovProbe, buildSovReport, renderSovMd,
  analyze, extractCitations, normalizeSources, answerHead, ANSWER_HEAD_MAX, papPatterns, sentences, reasonOf,
  searchBlocked,
  PROBES, ENGINES, MODES, RIVALS, DESC_GOOD, DESC_BAD, engineReady,
};
