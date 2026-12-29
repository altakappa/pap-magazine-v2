/**
 * PAP Magazine — 주간 뉴스 캠페인 자동 생성·자동 발송 크론
 * Route: /api/cron/weekly-news  (vercel.json: 일 21:30 UTC = 월 06:30 KST)
 *
 * 기존에는 Cowork 스케줄 태스크가 뉴스를 큐레이션해 /api/admin/campaigns/seed로
 * 드래프트를 만들고 관리자가 수동 예약했지만, 대표 지시(2026-07)로 검토 단계
 * 없이 전자동 발송으로 전환. 태스크 환경의 네트워크 차단 문제도 있어
 * 파이프라인 전체를 서버(Vercel) 안으로 옮겼다:
 *
 *   1. 패션·아트·뷰티 매체 RSS에서 지난 주 헤드라인 수집 (trend-scout 파서 재사용)
 *   2. Claude가 10건 큐레이션(아트/컬쳐 3 · 패션 3 · 뷰티 2 · 셀럽 2)
 *      + 한국어 마스터(제목·3-4문장 요약·캠페인 필드) 작성
 *   3. Claude 병렬 호출로 8개 로케일(en/it/fr/es/ja/zh/ru/de) 번역
 *      — 일부 로케일 실패는 허용: 템플릿 pickI18nForWeekly()가 en으로 폴백
 *   4. email_campaigns에 status='scheduled'로 INSERT,
 *      scheduled_at = 당일 23:00 UTC (= 월요일 08:00 KST)
 *      → 매시 도는 send-due-campaigns가 그 시각에 전 회원 발송
 *
 * 멱등성: 같은 주(name = news-weekly-<일요일 KST 날짜>)에 이미 캠페인이
 * 있으면 재생성하지 않는다 (크론 재시도/수동 트리거 안전).
 * 수동 트리거: 관리자 토큰 POST 허용.
 */

const { claudeModel, claudeText, claudeBlockTypes } = require('../_lib/claudeModel');
const { writerFetch } = require('../_lib/writer');   // 2026-12-29 글쓰기는 ChatGPT 로 (api/_lib/writer.js)
const { bearerOk } = require('../_lib/secretCompare');
const papVoice = require('../_lib/papVoice');
const { withCronGuard } = require('../_lib/cronGuard');   // 실행기록·실패알림 (2026-08-07)

const { reportAiResponse } = require('../_lib/aiCreditWatch');   // AI 장애 알림 (2026-07-30)
const { supabaseAdmin } = require('../_lib/supabase');
const { parseJsonObject } = require('../_lib/jsonRepair');   // 모델 JSON 복구 (2026-08-18)
const { askAgain, retryableModelError } = require('../_lib/askAgain');   // 실패하면 다시 묻는다 (2026-12-14)
const { requireAdmin } = require('../_lib/auth');

const FEEDS = [
  { source: 'Vogue', url: 'https://www.vogue.com/feed/rss' },
  { source: 'Hypebeast', url: 'https://hypebeast.com/feed' },
  { source: 'Dazed', url: 'https://www.dazeddigital.com/rss' },
  { source: 'WWD', url: 'https://wwd.com/feed/' },
  { source: 'ARTnews', url: 'https://www.artnews.com/feed/' },
  { source: 'Hyperallergic', url: 'https://hyperallergic.com/feed/' },
  { source: 'Allure', url: 'https://www.allure.com/feed/rss' },
];

const LOCALES = ['en', 'it', 'fr', 'es', 'ja', 'zh', 'ru', 'de'];
const LOCALE_NAMES = {
  en: 'English', it: 'Italian (Italiano)', fr: 'French (Français)',
  es: 'Spanish (Español)', ja: 'Japanese (日本語)', zh: 'Simplified Chinese (简体中文)',
  ru: 'Russian (Русский)', de: 'German (Deutsch)',
};

// trend-scout와 동일한 의존성 없는 최소 RSS 파서
function parseRss(xml, source) {
  const items = [];
  const chunks = String(xml).split(/<item[\s>]/).slice(1, 16);
  for (const c of chunks) {
    const t = c.match(/<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/);
    const l = c.match(/<link>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/link>/);
    const d = c.match(/<description>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/description>/);
    const title = t && t[1] ? t[1].replace(/<[^>]+>/g, '').trim() : '';
    const link = l && l[1] ? l[1].trim() : '';
    const desc = d && d[1] ? d[1].replace(/<[^>]+>/g, '').trim().slice(0, 200) : '';
    if (title && link) items.push({ title, link, source, desc });
  }
  return items;
}

/* 마지막 복구 종류. note 에 실어 '조용히 고치지 않는다' 를 지킨다.
   선언을 claude() 위에 둔다 — 이 저장소는 TDZ ReferenceError 로 한 번 데였다. */
let lastRepair = 'none';
/* 마스터 큐레이션이 몇 번째 시도에 됐는가, 영어 번역을 다시 물었는가 — 역시 note 에 싣는다 (2026-12-14). */
let masterAttempts = 1;
let enRetried = false;
/* 마지막 답의 모양(멈춘 이유·칸 종류·쓴 토큰). 실패 사유와 note 에 싣는다 (2026-12-22). */
let lastShape = '';

/* 출력 상한 6000 → 12000 (2026-12-22).
 *
 * 12/14·12/21 두 호가 연달아 안 나갔다. 사유 글은 '쉼표가 없다' 였지만 실제로는
 * 답이 항목 한가운데서 끊긴 것이다: 괄호만 모자란 답은 jsonRepair 의 bracket-kind 칸이
 * 살리고, 끊긴 답만 던진다. 끊긴 자리(3,047·3,166자)는 멀쩡한 호의 길이(약 3,300~4,100자)에
 * 못 미치고, 한 번 물을 때마다 약 45초로 똑같았다 = 늘 같은 상한에 닿는 모양.
 * 12/01 에 바뀐 모델은 생각 칸을 쓸 수 있고, 그 글자도 이 상한에서 깎인다.
 * (stop_reason 이 기록에 없어 '유력' 까지만 말한다. 이제 남는다.)
 *
 * 90초 제한 안에 다 쓸 수 있는 크기로 잡는다 (약 130토큰/초 × 90초 ≈ 11,700).
 * 상한일 뿐이라 안 쓰면 비용이 늘지 않는다. */
const MAX_OUT = 12000;

async function claude(system, userContent, maxTokens, timeoutMs) {
  const model = claudeModel(process.env.ANTHROPIC_MODEL);
  const resp = await writerFetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({
      model, max_tokens: maxTokens,
      system,
      messages: [{ role: 'user', content: userContent }],
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!resp.ok) { await reportAiResponse(resp, 'weekly-news'); throw new Error('Claude ' + resp.status); }
  const j = await resp.json();
  /* 첫 글자 칸만 읽지 않는다. 글자 칸을 전부 잇는다 (claudeText, 2026-12-22). */
  const text = claudeText(j);
  lastShape = 'stop=' + (j.stop_reason || '?') + ' · 칸=' + (claudeBlockTypes(j) || '없음')
    + ' · 토큰=' + ((j.usage && j.usage.output_tokens) || '?') + '/' + maxTokens + ' · 글자=' + text.length;
  const shape = lastShape;   // 번역은 병렬이라 전역값이 바뀐다. 오류에는 내 것만 싣는다
  if (!text.trim()) throw new Error('Claude 응답에 텍스트 블록 없음 [' + shape + ']');

  /* 2026-08-18 — 여기서 뉴스레터가 통째로 죽고 있었다.
   *
   *   2026-08-16 21:31  weekly-news  ok=false
   *   Expected ',' or '}' after property value in JSON at position 3502
   *
   * 옛 코드는 JSON.parse 한 번이 전부였다. 뉴스레터 본문은 한국어 3-4문장이
   * 10건이라 문자열이 길고, 그 안에 생 개행이나 따옴표가 섞이면 응답 전체가
   * 버려졌다. 주간 크론이라 다음 기회는 일주일 뒤다.
   *
   * 번역 백필이 2026-08-08 에 같은 문제를 겪고 만든 복구 계단을 그대로 쓴다
   * (그때 실패율 87%였다). 복사하지 않고 공용 lib 으로 옮겨 규칙을 한 벌로 뒀다.
   * 복구했으면 조용히 넘기지 않고 note 에 남긴다 — 응답 품질이 나빠지고
   * 있다는 신호일 수 있으므로 보여야 한다. */
  let parsed;
  try { parsed = parseJsonObject(text, 'Claude'); }
  catch (e) {
    // 모양을 앞에 둔다. note 는 200자에서 잘린다
    throw new Error((j.stop_reason === 'max_tokens' ? 'Claude 답이 상한에서 잘림' : 'Claude 답 파싱 실패')
      + ' [' + shape + '] ' + ((e && e.message) || e));
  }
  if (parsed.repaired !== 'none') {
    console.warn('[weekly-news] JSON 복구함 (' + parsed.repaired + ') — 모델 출력이 규격을 벗어났다');
    lastRepair = parsed.repaired;
  }
  return parsed.value;
}


const MASTER_SYSTEM = [
  'PAP 매거진(아트 기반 패션·뷰티·컬쳐 디지털 매거진, IG @pap_magazine 38만)의 주간 뉴스레터 에디터.',
  '입력: 지난 주 매체 헤드라인 목록 [{title, link, source, desc}].',
  '임무: 지난 7일 내 소식 중 10건을 골라 한국어 주간 브리핑을 작성한다.',
  '구성: 아트/컬쳐 3건, 패션 3건, 뷰티 2건, 셀럽 2건 안팎의 균형. 오래되거나 시시한 항목, 단순 커머스·실적 뉴스는 제외.',
  '각 항목 summary는 한국어 3-4문장(150-250자): ① 무슨 일이 있었나 ② 어디서/누가/어떻게 ③ PAP 독자(디자이너·아트 감도 높은 20-30대)에게 왜 의미 있는가.',
  '톤: 차분하고 에디토리얼하게. 감탄사·해시태그·과장 금지. 제목/요약에 출처 매체명 금지, 날짜 표기 금지.',
  '',
  papVoice.KO_MICRO,
  '',
  '캠페인 필드: subject("PAP 이주의 뉴스" 그대로. 날짜는 코드가 언어별로 붙인다), preheader(받은편지함 미리보기 1줄), hero_headline("PAP WEEKLY BRIEFING"), hero_body(1-2문장 에디터 코멘트).',
  'JSON만 출력 (다른 텍스트 절대 금지):',
  '{"subject":"...","preheader":"...","hero_headline":"...","hero_body":"...","newsItems":[{"title":"한국어 12-30자","summary":"한국어 3-4문장","category":"ART|FASHION|BEAUTY|CELEB|CULTURE","url":"원문 링크","image":""}, ...10개]}',
].join('\n');

function translateSystem(locale) {
  return [
    'You are the localization editor of PAP Magazine (art-driven fashion/beauty/culture).',
    `Translate the given Korean weekly-newsletter JSON into ${LOCALE_NAMES[locale]}.`,
    'Rules: keep proper nouns (brands, designers, exhibition titles) canonical — never transliterate Western brands into other scripts.',
    'Editorial magazine tone (Vogue/Monocle register, never tabloid). Each summary stays 3-4 natural sentences.',
    'Keep "category" values in English EXACTLY as given. Keep "url" and "image" EXACTLY as given.',
    'Translate: subject, preheader, hero_body, and each item title + summary. hero_headline stays "PAP WEEKLY BRIEFING".',
    'Output ONLY the translated JSON with the identical structure. No other text.',
  ].join('\n');
}

/* 실행 기록·실패 알림 (2026-08-07 추가).
 *
 * 이게 없어서 뉴스레터가 3주 조용히 멈춰 있었다. 실측:
 *     캠페인 생성일  5/12 · 5/26 · 6/02 · 6/29 · 7/06 · 7/19  → 그 뒤 없음
 *     cron_runs 의 weekly-news 기록  **0건**
 * 7/30 크론 관측성 감사(a4e13c1)가 12개를 훑었는데 이 크론은 감싼 5개에도,
 * 남긴 7개에도 없었다. 그래서 "언제부터 안 돌았는지"조차 알 수 없었다.
 * 매주 일요일에만 도는 크론은 특히 이게 치명적이다 — 한 번 놓치면 일주일이다.
 */
function note(res, msg) {
  res.locals = res.locals || {};
  res.locals.cronNote = msg;
  return msg;
}

/* ─── 시간 예산 (2026-08-10 신설) ─────────────────────────────────────
 *
 * 이 크론은 2026-07-06 등록 이후 **34일간 한 번도 성공한 적이 없다.**
 * cron_runs 기록이 0건이라 아무도 몰랐다. Vercel 런타임 로그의 실제 모습:
 *     GET /api/cron/weekly-news 504
 *     Vercel Runtime Timeout Error: Task timed out after 120 seconds
 *
 * 산수를 해 보면 애초에 들어갈 수가 없었다:
 *     RSS 수집        15초
 *     마스터 큐레이션  최대 90초
 *     8개 로케일 번역  최대 90초 (병렬이라 벽시계로 90초)
 *     ─────────────────────
 *     합계            최대 195초   >   함수 상한 120초
 * 최선의 경우(마스터 60 + 번역 60)라도 135초라 넘는다. 구조적으로 불가능했다.
 *
 * 두 가지를 함께 고친다:
 *   ① vercel.json 에서 이 경로만 maxDuration 300 으로 (Pro 는 허용)
 *   ② 그래도 예산을 둔다 — 상한을 올려도 '넘으면 통째로 죽는' 성질은 그대로다.
 *      남은 시간에 맞춰 각 호출의 타임아웃을 깎고, 모자라면 죽는 대신
 *      이유를 남기고 끝낸다. 다음 주 실행이 다시 시도한다. */
/* ─── PAP 콘텐츠 5개 (2026-09-25 신설) ─────────────────────────────────
 *
 * 도메니코: "화보·기사 5개 + 외부 트렌드 뉴스 10개".
 * 실측: 뉴스 카드는 출처도 링크도 없는 글이라, 뉴스레터에서 PAP 로 오는 클릭이
 * 주 1~4회였다(social_inclicks src=newsletter). PAP 가 매주 내는 화보가 한 편도 없었다.
 * 지난 7일 게재분에서 조회수 순으로 화보 3 + 기사 2 (한쪽이 모자라면 다른 쪽으로 채움).
 * 실패해도 뉴스레터는 나간다 — 이 블록만 빠진다. */
const PAP_PICKS = { editorials: 3, articles: 2, total: 5 };
const PAP_SITE = 'https://www.pap-magazine.com';
/* 2026-09-25 — PAP 화보·기사 제목도 받는 사람 언어로 (도메니코 "언어는 하나로 통일되어야해").
 * 실측: 에디토리얼 제목은 한국어판이 없고(seo_translations 에 ko 0건), 다른 언어도 반쯤은 영어 원제 그대로다
 * ("Milan, After Dark" 가 fr·ja·zh·it 에서 영어). 그래서 한국어 메일에 영어 제목이 섞였다.
 * 뉴스 번역과 같은 시간에 한 번 더 불러 9개 언어 제목을 받는다. 실패하면 원제로 보낸다(발송은 막지 않음). */
const PAP_TITLE_LANGS = ['ko', 'en', 'it', 'fr', 'es', 'ja', 'zh', 'ru', 'de'];
const PAP_TITLE_SYSTEM = [
  'You are the localization editor of PAP Magazine (art-driven fashion/beauty/culture).',
  'You get a JSON array of titles of PAP editorials (fashion photo stories) and articles.',
  'Translate every title into each language: ko (Korean), en (English), it, fr, es, ja, zh (Simplified Chinese), ru, de.',
  'Editorial titles are creative cover lines: translate the meaning naturally and elegantly, never word-by-word.',
  'Keep person, brand and designer names in their canonical Latin spelling. Do not add quotes or explanations.',
  'Output ONLY JSON: {"ko":[...],"en":[...],"it":[...],"fr":[...],"es":[...],"ja":[...],"zh":[...],"ru":[...],"de":[...]}',
  'Every array has exactly the same length and order as the input.',
].join('\n');

const hasHangul = (v) => /[가-힣]/.test(String(v || ''));
/** 원제·DB 번역을 지키고, 비어 있거나 번역 안 된(원제와 같은) 칸만 Claude 번역으로 채운다. */
function mergePapTitles(items, tr) {
  return (items || []).map((p, i) => {
    const t = Object.assign({}, p.titles || {});
    const orig = String(t._ || t.en || t.ko || '');
    if (hasHangul(orig)) { if (!t.ko) t.ko = orig; } else if (!t.en) t.en = orig;
    const enRef = hasHangul(t.en) ? '' : String(t.en || '');
    PAP_TITLE_LANGS.forEach((l) => {
      const v = t[l];
      const keep = l === 'ko' ? hasHangul(v)
        : l === 'en' ? (v && !hasHangul(v))
          : (v && !hasHangul(v) && v !== enRef && v !== orig);
      if (keep) return;
      const got = tr && Array.isArray(tr[l]) && typeof tr[l][i] === 'string' ? tr[l][i].trim() : '';
      if (got && (l !== 'ko' || hasHangul(got))) t[l] = got.slice(0, 200);
    });
    return Object.assign({}, p, { titles: t });
  });
}

async function papPicks() {
  try {
    const since = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);
    const [edR, arR] = await Promise.all([
      supabaseAdmin.from('editorials').select('id, title, slug, cover_image, thumbnail, view_count, source_submission_id')
        .eq('status', 'published').gte('published_date', since)
        .order('view_count', { ascending: false, nullsFirst: false }).limit(PAP_PICKS.total * 3),
      supabaseAdmin.from('articles').select('id, title, title_en, slug, thumbnail_url, hero_image_url, view_count')
        .eq('status', 'published').gte('published_date', since)
        .order('view_count', { ascending: false, nullsFirst: false }).limit(PAP_PICKS.total),
    ]);
    let eds = ((edR && edR.data) || []).filter((e) => e.slug && e.title && (e.cover_image || e.thumbnail));
    // 2026-10-03 연간 프리미엄 제출자의 화보를 후보 맨 앞에 (같은 주 안에서). 그 다음은 조회수 순 그대로.
    try {
      const { yearlySubmitterEditorialIds } = require('../_lib/castingCall');
      const yearlyIds = await yearlySubmitterEditorialIds(supabaseAdmin, eds);
      if (yearlyIds.size) eds = eds.filter((e) => yearlyIds.has(e.id)).concat(eds.filter((e) => !yearlyIds.has(e.id)));
    } catch (_) { /* 우선 정렬 실패는 원래 순서 */ }
    const ars = ((arR && arR.data) || []).filter((a) => a.slug && a.title && (a.thumbnail_url || a.hero_image_url));
    let nE = Math.min(PAP_PICKS.editorials, eds.length);
    let nA = Math.min(PAP_PICKS.articles, ars.length);
    while (nE + nA < PAP_PICKS.total && (nE < eds.length || nA < ars.length)) {
      if (nE < eds.length) nE++; else nA++;
    }
    const pickA = ars.slice(0, nA);
    // 기사 언어판 제목 (seo_translations: de es fr it ja ru zh). 화보 제목은 작품명이라 번역하지 않는다.
    const trTitles = {};
    if (pickA.length) {
      const { data: tr } = await supabaseAdmin.from('seo_translations')
        .select('content_id, lang, title').eq('kind', 'article').in('content_id', pickA.map((a) => a.id));
      (tr || []).forEach((r) => { if (r.title) (trTitles[r.content_id] = trTitles[r.content_id] || {})[r.lang] = r.title; });
    }
    const out = [];
    eds.slice(0, nE).forEach((e) => out.push({
      kind: 'editorial', url: PAP_SITE + '/editorial/' + e.slug,
      image: e.cover_image || e.thumbnail, titles: { _: e.title },
    }));
    pickA.forEach((a) => out.push({
      kind: 'article', url: PAP_SITE + '/article/' + a.slug,
      image: a.thumbnail_url || a.hero_image_url,
      titles: Object.assign({}, trTitles[a.id] || {}, { ko: a.title, en: a.title_en || a.title, _: a.title_en || a.title }),
    }));
    return out;
  } catch (e) {
    console.warn('[weekly-news] PAP 콘텐츠 조회 실패 — 이 블록 없이 보낸다:', (e && e.message) || e);
    return [];
  }
}

const BUDGET_MS = Number(process.env.WEEKLY_NEWS_BUDGET_MS || 260000);
const SLACK_MS = 20000;   // 응답·DB 쓰기·cronGuard 기록 몫

module.exports = withCronGuard('weekly-news', async function handler(req, res) {
  const started = Date.now();
  const msLeft = () => BUDGET_MS - (Date.now() - started);
  const auth = (req.headers && req.headers['authorization']) || '';
  const cronOk = bearerOk(auth, process.env.CRON_SECRET); // 2026-09-04 timing-safe
  if (!cronOk) {
    const user = await requireAdmin(req, res);
    if (!user) return;
  }
  if (!process.env.ANTHROPIC_API_KEY) {
    return res.status(503).json({ error: 'ANTHROPIC_API_KEY 미설정', note: note(res, 'ANTHROPIC_API_KEY 미설정 — 뉴스레터 생성 불가') });
  }

  try {
    // 0) 멱등성 — 이번 주 캠페인이 이미 있으면 종료
    const kstNow = new Date(Date.now() + 9 * 3600 * 1000);
    const dowKst = kstNow.getUTCDay();
    // 이번 주 브리핑의 기준일 = 직전(또는 당일) 일요일 KST
    const sunday = new Date(kstNow.getTime() - dowKst * 86400000).toISOString().slice(0, 10);
    const name = 'news-weekly-' + sunday;
    const { data: existing } = await supabaseAdmin
      .from('email_campaigns').select('id, status').eq('name', name).maybeSingle();
    if (existing) {
      return res.status(200).json({
        ok: true, campaign: existing,
        note: note(res, '이번 주 캠페인 이미 있음 (' + name + ' · ' + existing.status + ')'
          + (existing.status === 'draft' ? ' ⚠️ draft 라 발송되지 않는다' : '')),
      });
    }

    // 1) RSS 수집 (부분 실패 허용)
    const results = await Promise.allSettled(FEEDS.map(async (f) => {
      const r = await fetch(f.url, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; PAPWeeklyNews/1.0)' },
        signal: AbortSignal.timeout(Math.max(5000, Math.min(15000, msLeft() - SLACK_MS))),
      });
      if (!r.ok) throw new Error(f.source + ' ' + r.status);
      return parseRss(await r.text(), f.source);
    }));
    const headlines = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
    if (headlines.length < 10) {
      return res.status(502).json({
        error: 'RSS 수집 부족: ' + headlines.length + '건',
        note: note(res, 'RSS 수집 부족 — ' + headlines.length + '건뿐이라 이번 주 뉴스레터를 못 만든다'),
      });
    }

    // 2) 한국어 마스터 큐레이션
    /* 번역 몫(최소 90초)과 마무리 여유를 남기고 남은 만큼만 쓴다. */
    const masterMs = Math.min(90000, msLeft() - 90000 - SLACK_MS);
    if (masterMs < 20000) {
      return res.status(200).json({
        ok: true, skipped: 'budget',
        note: note(res, '시간 부족으로 마스터 큐레이션 생략 (남은 ' + Math.round(msLeft() / 1000) + '초) — 다음 실행이 재시도'),
      });
    }
    /* 2026-12-14 — 한 번 묻고 끝이라 12/14 호가 통째로 안 나갔다(JSON 구조 깨짐, 복구 불가).
       최대 3번 묻는다. 번역 몫(90초)과 마무리 여유가 안 남으면 더 묻지 않는다.
       열쇠·잔액 같은 4xx 는 다시 물어도 같으니 바로 실패한다(_lib/askAgain). */
    const masterBudget = () => Math.min(90000, msLeft() - 90000 - SLACK_MS);
    lastRepair = 'none'; masterAttempts = 1; enRetried = false;
    const masterTry = await askAgain(3, async () => {
      const m = await claude(MASTER_SYSTEM, JSON.stringify(headlines), MAX_OUT, Math.max(20000, masterBudget()));
      if (!Array.isArray(m.newsItems) || m.newsItems.length < 10 || !m.subject) {
        throw new Error('마스터 큐레이션 검증 실패 (items=' + (m.newsItems || []).length + ')');
      }
      return m;
    }, {
      budgetOk: () => masterBudget() >= 20000,
      shouldRetry: retryableModelError,
      onFail: (n, e) => console.warn('[weekly-news] 마스터 큐레이션 ' + n + '번째 시도 실패:', (e && e.message) || e),
    });
    const master = masterTry.value;
    masterAttempts = masterTry.attempts;
    const masterShape = lastShape;
    master.newsItems = master.newsItems.slice(0, 10).map((n) => ({
      title: String(n.title || ''), summary: String(n.summary || ''),
      category: String(n.category || 'CULTURE'), url: String(n.url || ''), image: '',
    }));
    // 2026-08-03 — KO_MICRO 가 평서체에서 존댓말로 바뀐 채널이라 회귀가 여기서 먼저 보인다.
    // 로그만 남기고 발행은 막지 않는다. 번역본은 한국어 규격 대상이 아니므로 제외.
    papVoice.auditKoreanBody(
      master.newsItems.map((n) => n.summary).join('\n\n'),
      { style: 'polite', structure: false, where: 'newsletter' });

    // 3) 8개 로케일 병렬 번역 — 실패 로케일은 건너뜀 (템플릿이 en 폴백)
    const masterJson = JSON.stringify(master);
    const papRaw = await papPicks();
    const transMs = Math.max(20000, Math.min(90000, msLeft() - SLACK_MS));
    const [translations, papTr] = await Promise.all([
      Promise.allSettled(LOCALES.map((loc) => claude(translateSystem(loc), masterJson, MAX_OUT, transMs))),
      papRaw.length
        ? claude(PAP_TITLE_SYSTEM, JSON.stringify(papRaw.map((p) => (p.titles && (p.titles._ || p.titles.en || p.titles.ko)) || '')), 3000, transMs)
            .catch((e) => { console.warn('[weekly-news] PAP 제목 번역 실패 — 원제로 보낸다:', (e && e.message) || e); return null; })
        : Promise.resolve(null),
    ]);
    const papItems = mergePapTitles(papRaw, papTr);
    const i18n = { ko: master };
    const failed = [];
    LOCALES.forEach((loc, i) => {
      const t = translations[i];
      if (t.status === 'fulfilled' && Array.isArray(t.value.newsItems) && t.value.newsItems.length === 10) {
        // url/image/category는 마스터 값으로 강제 — 번역 드리프트 방지
        t.value.newsItems = t.value.newsItems.map((n, idx) => ({
          title: String(n.title || ''), summary: String(n.summary || ''),
          category: master.newsItems[idx].category,
          url: master.newsItems[idx].url, image: '',
        }));
        i18n[loc] = t.value;
      } else {
        failed.push(loc);
      }
    });
    /* 2026-12-14 — 영어는 다른 언어가 기대는 받침이라 빠지면 호 전체가 안 나간다. 한 번 더 묻는다. */
    if (!i18n.en && msLeft() - SLACK_MS >= 25000) {
      try {
        const t = await claude(translateSystem('en'), masterJson, MAX_OUT, Math.min(90000, msLeft() - SLACK_MS));
        if (t && Array.isArray(t.newsItems) && t.newsItems.length === 10) {
          t.newsItems = t.newsItems.map((n, idx) => ({
            title: String(n.title || ''), summary: String(n.summary || ''),
            category: master.newsItems[idx].category,
            url: master.newsItems[idx].url, image: '',
          }));
          i18n.en = t;
          enRetried = true;
          const at = failed.indexOf('en'); if (at > -1) failed.splice(at, 1);
        }
      } catch (e) { console.warn('[weekly-news] 영어 번역 재시도 실패:', (e && e.message) || e); }
    }
    // en 실패는 전체 폴백 체계를 무너뜨리므로 치명 처리
    if (!i18n.en) throw new Error('영어 번역 실패 — 발송 중단 (실패 로케일: ' + failed.join(',') + ')');

    // 4) scheduled_at = 당일 23:00 UTC (= 월요일 08:00 KST)
    const sched = new Date();
    sched.setUTCHours(23, 0, 0, 0);
    if (sched.getTime() <= Date.now()) sched.setTime(sched.getTime() + 86400000);
    const headerDate = new Date(Date.now() + 9 * 3600 * 1000).toLocaleDateString('en-US', {
      month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC',
    });

    const row = {
      name,
      type: 'news-weekly',
      subject: master.subject.slice(0, 200),
      preheader: (master.preheader || '').slice(0, 200) || null,
      hero_headline: (master.hero_headline || 'PAP WEEKLY BRIEFING').slice(0, 200),
      hero_body: (master.hero_body || '').slice(0, 2000) || null,
      payload: {
        issueLabel: 'Weekly Briefing',
        headerDate,
        newsItems: master.newsItems,
        papItems,                    // 2026-09-25 PAP 화보·기사 (맨 위, 링크 있음)
        i18n,
      },
      status: 'scheduled',          // 대표 지시(2026-07): 검토 없이 자동 발송
      scheduled_at: sched.toISOString(),
      created_by: null,
    };
    const { data, error } = await supabaseAdmin
      .from('email_campaigns').insert(row).select('id, name, status, scheduled_at').single();
    if (error) throw error;

    return res.status(201).json({
      ok: true, campaign: data,
      note: note(res, '주간 뉴스레터 생성: ' + data.name + ' · ' + data.status
        + ' · 발송예정 ' + String(data.scheduled_at || '').slice(0, 16)
        + (lastRepair !== 'none' ? ' · ⚠️ JSON 복구함(' + lastRepair + ')' : '')
        + (masterAttempts > 1 ? ' · ⚠️ 큐레이션 ' + masterAttempts + '번째 시도에 성공' : '')
        + (enRetried ? ' · ⚠️ 영어 번역 다시 물음' : '')
        + ' · 큐레이션 [' + masterShape + ']'),
      locales: Object.keys(i18n), failedLocales: failed,
      headlines: master.newsItems.map((n) => n.title),
      papItems: papItems.length,
    });
  } catch (err) {
    console.error('[cron/weekly-news]', err.message || err);
    const m = String(err && err.message || err).slice(0, 200);
    return res.status(500).json({ error: m, note: note(res, '주간 뉴스레터 생성 실패: ' + m) });
  }
});

// 테스트용 (tests/newsletter-pap-picks.test.js)
module.exports.claude = claude;   // tests/weekly-news-truncation.test.js
module.exports.MAX_OUT = MAX_OUT;
module.exports.papPicks = papPicks;
module.exports.PAP_PICKS = PAP_PICKS;
module.exports.mergePapTitles = mergePapTitles;
module.exports.PAP_TITLE_SYSTEM = PAP_TITLE_SYSTEM;
