/**
 * PAP Magazine — 인스타그램 캡션 공용 빌더 (2026-07 새 형식)
 *
 * 기존 형식('TITLE' exclusive for @pap_magazine published by @kangdm ㅡ
 * link in bio ...)을 대체한다. 근거: 계정 실측에서 한국어 훅으로 시작한
 * 게시물의 공유(sends)가 영어 관리형 첫 줄 대비 20~30배. 2026 알고리즘의
 * 1순위 도달 신호가 공유이므로 첫 줄을 한국어 훅에 내준다.
 *
 * 형식:
 *
 *   {한국어 훅 한 줄}                          ← AI 생성. 없으면 생략
 *
 *   '{TITLE}' — PAP 매거진 오리지널 에디토리얼
 *   Published by @kangdm                         ← 발행인 (2026-10-11)
 *
 *   {KR 단락}
 *
 *   {Role} @handle                             ← 한 줄에 하나
 *   …
 *   Starring @model @agency
 *
 *   FOR MORE EDITORIALS | @pap_magazine
 *
 *   (EN) {영어 단락}
 *
 *   (IT) {이탈리아어 단락}
 *
 *   Full Story link🔎 <Screenshot and copy-paste>   ← slug 있으면
 *   https://www.pap-magazine.com/editorial/<slug>
 *
 *   Fashion by @brand1 @brand2 …              ← 뷰티 화보는 Beauty by (2026-10-18)
 *   Subscribe to the PAP platform …            ← 구독 안내 (2026-10-18)
 *
 *   #태그 × 5 (줄바꿈 구분 — 2025.12 정책상 캡션+댓글 합산 최대 5개)
 *
 * 사용처: review.js(서브미션 승인), auto-generate.js(🤖 AI 자동 생성),
 * auto-generate-bulk.js(대량 생성). 어드민의 🔄 템플릿 재조립
 * (pap-admin.js#_buildIgCaptionFromEditorial)은 이 형식을 미러링한다 —
 * 형식을 바꾸면 그쪽도 함께 갱신할 것.
 */

const HOUSE_HANDLE = '@pap_magazine';
/** 발행인 줄 — 타이틀 바로 아래 (2026-10-11 도메니코). 어드민 미러(pap-admin.js)와 같이 바꿀 것 */
const PUBLISHED_BY_LINE = 'Published by @kangdm';
/** 구독 안내 줄 — 브랜드 줄 다음, 해시태그 앞 (2026-10-18 도메니코, MATISSE 캡션 예시). 어드민 미러와 같이 바꿀 것 */
/* 2026-12-11 도메니코 문구 수정: 앞의 ** 와 tag 뒤 * 는 도메니코가 준 그대로다(지우지 말 것).
   2026-12-14 도메니코 문구 수정: 'modify credit,' 추가 (텔레그램 서브미션 캡션 맨 아래 줄). */
const SUBSCRIBE_LINE = '**Subscribe to the PAP platform to enjoy affordable access to a range of premium services, including tearsheet downloads, modify credit, IG collaborator tag*, and more.';
/** 예전 문구 — 이미 저장된 캡션을 텔레그램으로 보낼 때 새 문구로 바꿔 보낸다 (telegram.js) */
const LEGACY_SUBSCRIBE_LINES = [
  'Subscribe to the PAP platform to enjoy affordable access to a range of premium services, including tearsheet downloads, collaborator selection, and more.',
  '**Subscribe to the PAP platform to enjoy affordable access to a range of premium services, including tearsheet downloads, IG collaborator tag*, and more.',  // 2026-12-11 문구 (12-14 교체)
];
/** 브랜드 줄 머리말 — 장르가 BEAUTY 이고 FASHION 이 아니면 'Beauty by', 그 외 'Fashion by' (2026-10-18 MATISSE 예시).
 *  genres 는 서브미션 desc.genre 또는 editorials.tags (둘 다 'FASHION'/'BEAUTY'/… 대문자). */
function brandLineLabel(genres) {
  const g = (Array.isArray(genres) ? genres : []).map((x) => String(x || '').trim().toUpperCase());
  return (g.indexOf('BEAUTY') !== -1 && g.indexOf('FASHION') === -1) ? 'Beauty by' : 'Fashion by';
}

/** 제목에서 해시태그용 토큰 생성 (예: "UnWelcome neo queen" → UNWELCOMENEOQUEEN은
 *  과하므로 공백 제거 대신 알파넘 이어붙이되 30자 초과면 생략) */
function _titleTag(title) {
  const t = String(title || '').replace(/[^A-Za-z0-9가-힣]/g, '').toUpperCase();
  return (t.length >= 2 && t.length <= 30) ? t : '';
}

/**
 * @param {object} p
 * @param {string}   p.title           에디토리얼 제목 (필수)
 * @param {string}   [p.hook]          한국어 훅 한 줄 (AI 생성 — 없으면 생략)
 * @param {string}   [p.descKo]        한국어 본문 단락
 * @param {string}   [p.descEn]        영어 단락
 * @param {string}   [p.descIt]        이탈리아어 단락
 * @param {string[]} [p.creditLines]   ['Photographer @a', 'Styling @b', …] — 줄당 하나
 * @param {string[]} [p.starring]      ['@model', '@agency', …]
 * @param {string[]} [p.brandHandles]  ['@brand1', …]
 * @param {string}   [p.moodTag]       AI가 뽑은 한국어 무드 태그 1개 (# 없이)
 * @param {string}   [p.slug]          에디토리얼 슬러그 (Full Story link URL: /editorial/<slug>)
 * @param {string[]} [p.genres]        장르 (BEAUTY 만이면 'Beauty by', 그 외 'Fashion by')
 */
function buildPapIgCaption(p) {
  const title = String(p.title || '').trim();
  const lines = [];

  // 1) 한국어 훅 — 피드 접힘 위에 보이는 유일한 문장
  const hook = String(p.hook || '').trim();
  if (hook) { lines.push(hook); lines.push(''); }

  // 2) 타이틀 라인
  lines.push(`'${title}' — PAP 매거진 오리지널 에디토리얼`);
  lines.push(PUBLISHED_BY_LINE);  // 2026-10-11 도메니코 "인스타그램 캡션에 Published by @kangdm 꼭 넣어줘"
  lines.push('');

  // 3) KR 단락 (전체 스토리 유도는 하단 "Full Story link" 블록으로 이관)
  const descKo = String(p.descKo || '').trim();
  if (descKo) {
    lines.push(descKo);
    lines.push('');
  }

  // 4) 크레딧 — 한 줄에 하나 + Starring
  const creditLines = Array.isArray(p.creditLines) ? p.creditLines.filter(Boolean) : [];
  creditLines.forEach((l) => lines.push(l));
  const starring = Array.isArray(p.starring) ? p.starring.filter(Boolean) : [];
  if (starring.length) lines.push('Starring ' + starring.join(' '));
  if (creditLines.length || starring.length) lines.push('');

  // 5) 구분선
  lines.push(`FOR MORE EDITORIALS | ${HOUSE_HANDLE}`);
  lines.push('');

  // 6) EN / IT
  const descEn = String(p.descEn || '').trim();
  const descIt = String(p.descIt || '').trim();
  if (descEn) { lines.push('(EN) ' + descEn); lines.push(''); }
  if (descIt) { lines.push('(IT) ' + descIt); lines.push(''); }

  // 7) Full Story link — 프로필 링크 대신 에디토리얼 상세 URL 직접 노출.
  const slug = String(p.slug || '').trim();
  if (slug) {
    lines.push('Full Story link🔎 <Screenshot and copy-paste>');
    // 2026-09-25 — 캡션에서 복사해 들어온 사람을 센다(utm_source=ig · campaign=caption). 어드민 미러와 같게.
    lines.push('https://www.pap-magazine.com/editorial/' + slug + '?utm_source=ig&utm_campaign=caption');
    lines.push('');
  }

  // 8) Fashion by / Beauty by (2026-10-18 — 뷰티 화보는 'Beauty by')
  const brands = Array.isArray(p.brandHandles) ? p.brandHandles.filter(Boolean) : [];
  if (brands.length) { lines.push(brandLineLabel(p.genres) + ' ' + brands.join(' ')); lines.push(''); }

  // 8-1) 구독 안내 (2026-10-18 도메니코 — MATISSE 캡션 예시)
  lines.push(SUBSCRIBE_LINE);
  lines.push('');

  // 9) 해시태그 — 정확히 5개, 줄바꿈 구분.
  //    고정 2(#패션화보 #에디토리얼) + 무드 1(AI) or 제목 태그 + 영문 2.
  const tags = ['패션화보', '에디토리얼'];
  const mood = String(p.moodTag || '').replace(/^#/, '').trim();
  if (mood && tags.indexOf(mood) === -1) tags.push(mood);
  const tt = _titleTag(title);
  if (tags.length < 3 && tt) tags.push(tt);
  tags.push('FASHIONEDITORIAL', 'papmagazine');
  lines.push(tags.slice(0, 5).map((t) => '#' + t).join('\n'));

  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** 역할 목록 → "Photographer, Art Director & Stylist" (2개면 "A & B", 1개면 그대로). */
function joinRoles(roles) {
  const r = (Array.isArray(roles) ? roles : []).map((x) => String(x || '').trim()).filter(Boolean);
  if (r.length <= 1) return r[0] || '';
  return r.slice(0, -1).join(', ') + ' & ' + r[r.length - 1];
}

/**
 * 같은 인스타그램이 여러 크레딧에 나오면 한 줄로 묶는다 (2026-09-14 도메니코:
 * "한 인스타그램이 여러 개의 크레딧에 포함될 때 Photographer, Art Director & Stylist @kamo06167 이런 식으로").
 * @param {Array<{roles:string[], handle:string}>} entries  크레딧 순서대로. handle 은 '@…' 정규화된 값.
 * @returns {string[]} ['Photographer, Art Director & Stylist @kamo06167', …] — 첫 등장 순서 유지, 핸들 대소문자 무시,
 *                     같은 역할이 두 번 나오면 한 번만.
 */
function mergeCreditLines(entries) {
  const order = [];
  const map = new Map();
  (Array.isArray(entries) ? entries : []).forEach((e) => {
    if (!e || !e.handle) return;
    const key = String(e.handle).toLowerCase();
    if (!map.has(key)) { map.set(key, { handle: e.handle, roles: [] }); order.push(key); }
    const rec = map.get(key);
    (Array.isArray(e.roles) ? e.roles : [e.roles]).forEach((r) => {
      const label = String(r || '').trim();
      if (!label) return;
      if (rec.roles.some((x) => x.toLowerCase() === label.toLowerCase())) return;
      rec.roles.push(label);
    });
  });
  return order.map((k) => { const rec = map.get(k); return (joinRoles(rec.roles) || 'Credit') + ' ' + rec.handle; });
}

/** 저장된 캡션의 옛 구독 안내 줄을 지금 문구로 (다른 줄은 손대지 않는다) */
function refreshSubscribeLine(caption) {
  let s = String(caption == null ? '' : caption);
  for (const old of LEGACY_SUBSCRIBE_LINES) s = s.split(old).join(SUBSCRIBE_LINE);
  return s;
}

module.exports = { buildPapIgCaption, mergeCreditLines, joinRoles, PUBLISHED_BY_LINE, SUBSCRIBE_LINE, LEGACY_SUBSCRIBE_LINES, refreshSubscribeLine, brandLineLabel };
