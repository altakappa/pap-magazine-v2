/**
 * 캡션 자르기가 이모지를 반으로 가르지 않는가 (2026-12-08 화요일 견고화)
 *
 * 사고: igDiscovery 가 캡션을 .slice(0, 200) 으로 잘라 이모지 반쪽(\ud83d)이 남았고,
 * Postgres 가 upsert 묶음 전체를 거절했다(invalid input syntax for type json ·
 * Unicode low surrogate must follow a high surrogate). competitor_watch_ig ·
 * pepperit_watch_ig 가 12/07 04:07 UTC 이후 0건, 광고 알림 09시 회차가 빠졌다.
 * 실측 로그의 문맥 "패뉴가 모아봤습니다 ✍🏻\n\n\ud83d" 를 그대로 재현한다.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');

let pass = 0, fail = 0;
function t(n, c, d) { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n); if (d) console.log('     ', d); } }

// Postgres json 이 거절하는 모양: 짝 없는 서러게이트 이스케이프
function pgRejects(obj) {
  const j = JSON.stringify(obj);
  return /\\ud[89ab][0-9a-f]{2}(?!\\ud[c-f][0-9a-f]{2})/i.test(j) || /(?<!\\ud[89ab][0-9a-f]{2})\\ud[c-f][0-9a-f]{2}/i.test(j);
}

const { clipText, dropLoneSurrogates } = require('../api/_lib/textClip');

console.log('\n[1] clipText 경계값');
const head = '패뉴가 모아봤습니다 ✍🏻\n\n';
const cap = head + '🔥 겨울 아우터 총정리';
const cutAt = head.length + 1; // 🔥 의 앞 반쪽만 남는 자리
t('재현: 옛 .slice 는 반쪽 이모지를 남긴다 (사고 재현)', pgRejects({ c: cap.slice(0, cutAt) }));
t('clipText 는 같은 자리에서 잘라도 DB 가 받는 모양', !pgRejects({ c: clipText(cap, cutAt) }));
t('반쪽만 지우고 앞 글자는 보존', clipText(cap, cutAt) === head);
t('isWellFormed', clipText(cap, cutAt).isWellFormed());
t('경계 바로 뒤(이모지 통째)는 그대로', clipText(cap, cutAt + 1) === head + '🔥');
t('짧은 캡션은 손대지 않음', clipText('BOYS 🖤', 200) === 'BOYS 🖤');
t('null/undefined → 빈 문자열', clipText(null, 200) === '' && clipText(undefined, 200) === '');
t('n=0 → 빈 문자열', clipText('🔥abc', 0) === '');
t('n=1 에 이모지 시작 → 빈 문자열', clipText('🔥abc', 1) === '');
t('n 생략 = 자르지 않음', clipText('abc🔥', undefined) === 'abc🔥');
t('피부색 수식(🏻) 앞에서 잘려도 정상', clipText('✍🏻', 2) === '✍' && !pgRejects({ c: clipText('✍🏻', 2) }));
t('원문 속 외톨이 꼬리 서러게이트도 지움', dropLoneSurrogates('a\uDC00b') === 'ab');
t('원문 속 외톨이 머리 서러게이트도 지움', dropLoneSurrogates('a\uD83Db') === 'ab');
t('한글·영문 200자 경계: 정확히 200칸', clipText('가'.repeat(250), 200).length === 200);

// 200칸 안 모든 자르기 자리에서 DB 거절 0 (이모지 섞인 실측형 캡션)
const mixed = ('셀럽 룩 🔥✨ ' + '✍🏻 ').repeat(40);
let bad = 0;
for (let n = 0; n <= 220; n++) if (pgRejects({ c: clipText(mixed, n) })) bad++;
t('0~220 모든 자리에서 거절 모양 0', bad === 0, 'bad=' + bad);

console.log('\n[2] 수집 경로가 clipText 를 탄다');
const a = require('../api/_lib/competitorAdWatch');
const longCap = 'x'.repeat(199) + '🔥 #광고';
const rows = a.buildRows('somemag', { followers: 10, media: [{ permalink: 'https://www.instagram.com/p/AbC/', ts: '2026-12-07T00:00:00Z', caption_head: longCap }] });
t('buildRows: 200번째 칸 이모지 반쪽 없음', rows.length === 1 && !pgRejects(rows) && rows[0].caption_head === 'x'.repeat(199));

(async () => {
  process.env.IG_ACCESS_TOKEN = process.env.IG_ACCESS_TOKEN || 'test-token';
  process.env.IG_USER_ID = process.env.IG_USER_ID || '1';
  const realFetch = global.fetch;
  global.fetch = async () => ({ ok: true, status: 200, json: async () => ({ business_discovery: { username: 'm', followers_count: 1, media: { data: [{ caption: longCap, permalink: 'https://www.instagram.com/p/Z/', timestamp: '2026-12-07T00:00:00Z', like_count: 1, comments_count: 0 }] } } }) });
  try {
    const { discoverAccount } = require('../api/_lib/igDiscovery');
    const acc = await discoverAccount('m', 5);
    t('discoverAccount: caption_head 가 DB 가 받는 모양', acc.media.length === 1 && !pgRejects(acc.media) && acc.media[0].caption_head.length === 199);
    t('discoverAccount: 광고 판정은 여전히 캡션 전체로 (#광고 꼬리 잡음)', acc.media[0].ad && acc.media[0].ad.tag === '#광고');
  } finally { global.fetch = realFetch; }

  console.log('\n[3] 저장 실패 사유를 버리지 않는다');
  const db = { from: () => ({ upsert: async () => ({ error: { message: 'invalid input syntax for type json', code: '22P02' } }) }) };
  const r = await a.runAdWatch({ db, accounts: [{ handle: 'm', acc: { media: [{ permalink: 'p1', ts: '2026-12-07T00:00:00Z', caption_head: 'hi' }] } }], nowMs: Date.parse('2026-12-08T00:00:00Z'), send: async () => ({ ok: true }) });
  t('skipped 는 종전 그대로 store_failed (기존 테스트 계약)', r.skipped === 'store_failed' && r.sent === false);
  t('store_error 에 DB 사유가 실린다', /invalid input syntax for type json/.test(r.store_error || ''));
  t('store_error 는 80자 이하', (r.store_error || '').length <= 80);

  console.log('\n[4] 소스 계약');
  const src = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
  t('igDiscovery: 캡션 .slice(0, 200) 직접 자르기 제거', !/String\(m\.caption \|\| ''\)\.slice\(0, 200\)/.test(src('api/_lib/igDiscovery.js')));
  t('competitor-watch: note 에 store_error 를 붙인다', /adWatch\.store_error/.test(src('api/cron/competitor-watch.js')));
  t('competitor-watch: pepperit upsert 의 error 를 확인한다', /const up = await supabaseAdmin\.from\('pepperit_watch_ig'\)[\s\S]{0,200}up\.error/.test(src('api/cron/competitor-watch.js')));
  t('competitor-watch: textClip require 경로 ../_lib', /require\('\.\.\/_lib\/textClip'\)/.test(src('api/cron/competitor-watch.js')));
  t('igSubPosts: clipText 사용', /clipText\(m\.caption_head, 200\)/.test(src('api/_lib/igSubPosts.js')));

  console.log('\n결과: ' + pass + ' 통과 / ' + fail + ' 실패');
  if (fail) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
