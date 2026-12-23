/**
 * 서브미션 인스타그램 칸은 "@아이디" 형식만 (2026-12-23)
 *
 * 도메니코: "서브미션 제출시 인스타그램 계정쓸때 www.instagram.com/balenciaga 이런식으로 절대 못쓰게해줘
 *           @balenciaga 무조건 이렇게 써야해"
 *
 * 전에는 프로필 주소(instagram.com/xxx)를 받아서 조용히 아이디만 떼어 썼다(validHandle). 이제는 거절한다.
 *   · 주소처럼 생긴 값(instagram.com · http · www. · / 가 들어감) → 거절 (reason 'url')
 *   · 인스타그램 아이디 문법(영문·숫자·마침표·밑줄, 1~30자)이 아니면 → 거절 (reason 'invalid')
 *   · '@' 없이 아이디만 쓴 값은 받되 '@아이디' 로 바꿔 저장한다(제출 화면도 칸을 벗어날 때 '@' 를 붙인다).
 * 대상 칸: 룩 크레딧 인스타, 팀 크레딧 인스타(링크 종류가 인스타일 때), 모델·에이전시 인스타, 스튜디오 인스타.
 * 쓰는 곳: api/submissions/index.js(POST) · api/submissions/[id].js(PUT 재제출·수정). 제출 화면 _papIgFormatAudit 가 미러.
 */
'use strict';

const HANDLE_RE = /^[A-Za-z0-9._]{1,30}$/;

function isUrlLike(s) {
  return /instagram\.com|instagr\.am|https?:|www\.|\//i.test(String(s || ''));
}

/** '' → {ok:true, value:''} / 올바르면 {ok:true, value:'@아이디'} / 아니면 {ok:false, reason} */
function check(raw) {
  const s = String(raw == null ? '' : raw).trim();
  if (!s) return { ok: true, value: '' };
  if (isUrlLike(s)) return { ok: false, reason: 'url' };
  const bare = s.replace(/^@/, '');
  if (/\s/.test(bare) || !HANDLE_RE.test(bare)) return { ok: false, reason: 'invalid' };
  return { ok: true, value: '@' + bare };
}

/** 검사 대상 칸 전부: [{label, get, set}] */
function fields(data) {
  const out = [];
  if (!data || typeof data !== 'object') return out;
  if (typeof data.instagram === 'string') out.push({ label: 'Studio Instagram', obj: data, key: 'instagram' });
  (Array.isArray(data.looks) ? data.looks : []).forEach(function (lk, li) {
    (lk && Array.isArray(lk.items) ? lk.items : []).forEach(function (it, ii) {
      if (it && typeof it.instagram === 'string') out.push({ label: 'Look ' + ((lk && lk.n) || li + 1) + ' item ' + (ii + 1) + (it.brand ? ' (' + it.brand + ')' : ''), obj: it, key: 'instagram' });
    });
  });
  (Array.isArray(data.team) ? data.team : []).forEach(function (m, i) {
    if (m && typeof m.instagram === 'string') out.push({ label: 'Team ' + (m.role || i + 1) + (m.name ? ' (' + m.name + ')' : ''), obj: m, key: 'instagram' });
  });
  (Array.isArray(data.models) ? data.models : []).forEach(function (m, i) {
    if (!m) return;
    if (typeof m.instagram === 'string') out.push({ label: 'Model ' + (i + 1) + (m.name ? ' (' + m.name + ')' : ''), obj: m, key: 'instagram' });
    if (typeof m.agencyInstagram === 'string') out.push({ label: 'Model ' + (i + 1) + ' agency', obj: m, key: 'agencyInstagram' });
  });
  return out;
}

/** 틀린 칸 목록 [{label, value, reason}] — 비어 있으면 통과 */
function violations(data) {
  const bad = [];
  fields(data).forEach(function (f) {
    const r = check(f.obj[f.key]);
    if (!r.ok) bad.push({ label: f.label, value: String(f.obj[f.key]).slice(0, 120), reason: r.reason });
  });
  return bad;
}

/** 통과한 값을 '@아이디' 로 맞춘다(제자리 수정). violations 가 빈 뒤에 부른다. */
function canonicalize(data) {
  fields(data).forEach(function (f) {
    const r = check(f.obj[f.key]);
    if (r.ok) f.obj[f.key] = r.value;
  });
  return data;
}

function rejection(bad) {
  return {
    code: 'INSTAGRAM_HANDLE_FORMAT',
    message: 'Write Instagram accounts as @handle (for example @balenciaga), not as a link. Fix: '
      + bad.map(function (x) { return x.label + ' "' + x.value + '"'; }).join(', '),
    violations: bad,
  };
}

module.exports = { check, isUrlLike, violations, canonicalize, rejection, fields };
