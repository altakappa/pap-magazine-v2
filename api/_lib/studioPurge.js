/**
 * 인스타 스튜디오 임시 파일 정리 규칙 — api/_lib/studioPurge.js (2026-12-08 신설)
 *
 * 스튜디오는 파일을 두 군데에 남긴다:
 *   ① 올린 원본   pap-temp / studio/<관리자>/<시각>_<난수>.<확장자>   (공개 버킷 — 주소를 알면 열린다)
 *   ② 구운 결과물 media    / insta-studio/out/<시각>_<난수>.<확장자> (공개 URL)
 * 둘 다 한 번 쓰고 나면 다시 볼 일이 없는데, 지우는 곳이 없었다. 영상 원본은
 * 한 편에 300MB 까지라 그대로 두면 스토리지를 먹는다.
 *
 * ■ 무엇을 언제 지우나
 *   원본    7일 — 편집자 폰에 진짜 원본이 있다. 화면을 열어 둔 채 슬라이더를
 *                 고쳐 다시 만드는 동안만 필요하다.
 *   결과물 30일 — 인스타는 게시할 때 파일을 제 서버로 복사해 가므로 게시된
 *                 글은 영향이 없다. 내려받기를 미뤄 둔 사람을 위해 넉넉히 둔다.
 *
 * ■ 잘못 지우지 않으려고
 *   · **우리가 지은 이름만** 지운다(13자리 시각_난수.확장자). 같은 버킷의 다른
 *     파일은 이름이 안 맞아 건드리지 못한다.
 *   · 나이는 이름의 시각과 스토리지의 created_at **둘 다** 기한을 넘겨야 한다.
 *     한쪽이라도 새것이면 남긴다 — 틀린다면 남기는 쪽으로 틀린다.
 *   · 폴더(id 없음)는 건드리지 않는다.
 *
 * 이 파일은 규칙만 담는다(순수 함수). 실제 삭제는 cron/insta-studio-purge 가 한다.
 */
'use strict';

const DAY_MS = 24 * 60 * 60 * 1000;

const TARGETS = {
  raw: { bucket: 'pap-temp', prefix: 'studio',           perOwner: true,  days: 7 },
  out: { bucket: 'media',    prefix: 'insta-studio/out', perOwner: false, days: 30 },
};

/* upload-url.js · render.js 가 짓는 이름: Date.now() + '_' + 난수 + 확장자 */
const NAME_RE = /^([0-9]{13})_[a-z0-9]+\.[a-z0-9]{1,8}$/;
const OWNER_RE = /^[A-Za-z0-9_-]+$/;

function nameTime(name) {
  const m = NAME_RE.exec(String(name || ''));
  if (!m) return null;
  const t = Number(m[1]);
  return Number.isFinite(t) ? t : null;
}

function isExpired(entry, days, now) {
  if (!entry || !entry.id) return false;            // 폴더이거나 알 수 없는 항목
  const t = nameTime(entry.name);
  if (t === null) return false;                     // 우리가 지은 이름이 아니다
  const cutoff = now - days * DAY_MS;
  if (!(t < cutoff)) return false;
  if (entry.created_at) {
    const c = Date.parse(entry.created_at);
    if (!Number.isFinite(c) || !(c < cutoff)) return false;
  }
  return true;
}

/** @returns {string[]} 지울 파일 이름(오래된 것부터, 최대 limit 개) */
function pickExpired(entries, days, now, limit) {
  const max = Math.max(0, Number(limit) || 0);
  return (Array.isArray(entries) ? entries : [])
    .filter((e) => isExpired(e, days, now))
    .map((e) => e.name)
    .sort()
    .slice(0, max);
}

function isOwnerFolder(entry) {
  return !!entry && !entry.id && OWNER_RE.test(String(entry.name || ''));
}

module.exports = { TARGETS, NAME_RE, OWNER_RE, DAY_MS, nameTime, isExpired, pickExpired, isOwnerFolder };
