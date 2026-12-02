/**
 * tests/editorial-ig-metrics.test.js — 2026-12-02 화보 성적표 "도달 0" 재발 방지
 *
 * 뷰 ig_post_latest 를 editorial_id 로 거르면 16초(8초 상한)라 조회가 끊겼고, 에러를 안 봐서
 * 인스타 숫자 없는 성적표가 나갔다. 숏코드로 ig_post_metric 을 바로 읽는 헬퍼와,
 * 실패하면 보내지 않는 배선을 지킨다. 크리에이터 메일 문구에 'Instagram' 단어가 없는지도 본다.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { latestIgRowsForEditorials, shortcodeOf, likeEscape } = require('../api/_lib/editorialIgMetrics');

let pass = 0, fail = 0;
const t = (name, cond, extra) => { if (cond) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name, extra === undefined ? '' : extra); } };
const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

/* 가짜 supabase: from().select().ilike().order().limit() 를 기록하고 정해진 답을 준다. */
function fakeClient(answer) {
  const calls = [];
  return {
    calls,
    from(table) {
      const c = { table };
      calls.push(c);
      const q = {
        select(s) { c.select = s; return q; },
        ilike(col, v) { c.col = col; c.pattern = v; return q; },
        order(col, o) { c.order = [col, o]; return q; },
        limit(n) { c.limit = n; return Promise.resolve(answer(c)); },
      };
      return q;
    },
  };
}

(async () => {
  console.log('\n=== ① 숏코드 ===');
  t('p 주소', shortcodeOf('https://www.instagram.com/p/DRa_b-1xYz/') === 'DRa_b-1xYz');
  t('reel 주소·쿼리', shortcodeOf('https://instagram.com/reel/ABC123?igsh=x') === 'ABC123');
  t('주소 없음', shortcodeOf(null) === null && shortcodeOf('https://pap-magazine.com') === null);
  t('LIKE 와일드카드 _ 는 글자로', likeEscape('a_b%c') === 'a\\_b\\%c');

  console.log('\n=== ② 조회 ===');
  const c1 = fakeClient((c) => ({ data: [{ post_id: '1', permalink: 'https://www.instagram.com/p/AB_C/', reach: 6987, like_count: 401, saved: 32, shares: 36, captured_at: '2026-11-21' }], error: null }));
  const r1 = await latestIgRowsForEditorials(c1, [{ id: 'e1', source_instagram_url: 'https://www.instagram.com/p/AB_C/' }, { id: 'e2', source_instagram_url: null }]);
  t('ig_post_metric 을 읽는다(뷰가 아니다)', c1.calls.length === 1 && c1.calls[0].table === 'ig_post_metric');
  t('숏코드로 거르고 최신 한 줄', c1.calls[0].pattern === '%/AB\\_C/%' && c1.calls[0].order[0] === 'captured_at' && c1.calls[0].order[1].ascending === false && c1.calls[0].limit === 1);
  t('주소 없는 화보는 조회하지 않는다', c1.calls.length === 1);
  t('editorial_id 를 붙여 돌려준다', !r1.error && r1.rows.length === 1 && r1.rows[0].editorial_id === 'e1' && r1.rows[0].reach === 6987);

  const c2 = fakeClient(() => ({ data: null, error: { message: 'canceling statement due to statement timeout' } }));
  const r2 = await latestIgRowsForEditorials(c2, [{ id: 'e1', source_instagram_url: 'https://www.instagram.com/p/X/' }]);
  t('실패는 error 로 올린다(빈 숫자로 숨기지 않는다)', /timeout/.test(r2.error || '') && r2.rows.length === 0);

  console.log('\n=== ③ 배선: 실패하면 보내지 않는다 ===');
  const rc = read('api/cron/creator-report-card.js');
  t('성적표는 헬퍼로 읽는다', /latestIgRowsForEditorials\(supabaseAdmin, \[ed\]\)/.test(rc) && !/from\('ig_post_latest'\)/.test(rc));
  t('조회 실패면 skip ig_error', /if \(igErr\)[\s\S]{0,120}return \{ skip: 'ig_error' \}/.test(rc));
  t('ig_error 는 기록하지 않아 다음 날 다시 본다', /one\.skip !== 'ig_error'/.test(rc));
  t('성적표 select 에 source_instagram_url (크론·미리보기 둘 다)', (rc.match(/source_submission_id, source_instagram_url/g) || []).length === 2);
  const mo = read('api/cron/creator-monthly.js');
  t('월간 소식도 헬퍼 + 실패면 멈춤', /latestIgRowsForEditorials\(supabaseAdmin, eds\)/.test(mo) && /if \(igErr\) throw/.test(mo) && !/from\('ig_post_latest'\)/.test(mo) && /tags, source_instagram_url/.test(mo));
  const mine = read('api/editorials/mine.js');
  t('내 화보 화면도 헬퍼', /latestIgRowsForEditorials\(supabaseAdmin, rows\)/.test(mine) && !/from\('ig_post_latest'\)/.test(mine) && /source_submission_id, source_instagram_url/.test(mine));

  console.log('\n=== ④ 크리에이터 메일 문구에 Instagram 단어 없음 (도메니코 12/02) ===');
  const { REPORT, MONTHLY } = require('../api/_lib/creatorMailCopy');
  const words = JSON.stringify([REPORT, MONTHLY]);
  t('9개 언어 성적표·월간 소식', !/instagram|인스타|インスタ/i.test(words), (words.match(/.{20}(instagram|인스타).{20}/ig) || []).slice(0, 3));

  console.log(`\npassed: ${pass}   failed: ${fail}`);
  if (fail) process.exit(1);
  console.log('✓ editorial-ig-metrics tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
