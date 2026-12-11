/*
 * team-report.test.js  (2026-12-11, 도메니코 "1번은 진행하자")
 *
 * 서브미션 화보 한 편에 크레딧이 평균 9.1명인데 성적표는 제출자 한 명에게만 갔다.
 * 크레딧된 인스타 아이디 1,781개 중 회원은 91개(5%), 60일 재제출은 118명 중 4명(3%).
 * 그래서 성적표 메일에 "팀에게 공유" 링크를 넣고, 링크를 받은 사람은 가입 없이 본다.
 *
 * 이 테스트가 지키는 것:
 *   ① 링크는 서명이 맞아야만 열린다. 화보 id 만 알아서는 못 연다. 비밀값이 없으면 링크를 만들지 않는다.
 *   ② 숫자는 메일이 나간 시점의 것(asOf) — 계속 갱신되는 통계는 유료 기능으로 남는다.
 *   ③ 조회가 실패하면 0 을 보여 주지 않는다 (12/02 "도달 0" 사고).
 *   ④ 검색에 안 잡힌다(noindex). 영업 문구가 없다.
 *   ⑤ 메일·페이지 문구가 9개 언어 전부 있다.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const Module = require('module');
const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } }
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const LANGS = ['ko', 'en', 'it', 'fr', 'es', 'ja', 'zh', 'ru', 'de'];
const ID = '0b1f7c1e-2a3b-4c5d-8e9f-0123456789ab';
const ID2 = '1b1f7c1e-2a3b-4c5d-8e9f-0123456789ab';

process.env.JWT_SECRET = 'test-secret-for-team-report';
const T = require(path.join(ROOT, 'api/_lib/teamReport'));
const { REPORT } = require(path.join(ROOT, 'api/_lib/creatorMailCopy'));

console.log('\n[1] 링크와 서명');
const tok = T.teamToken(ID);
ok(typeof tok === 'string' && tok.length === 20 && /^[A-Za-z0-9_-]+$/.test(tok), '토큰은 주소에 그대로 쓸 수 있는 20자');
ok(T.teamToken(ID) === tok, '같은 화보는 늘 같은 토큰 (DB 에 저장하지 않는다)');
ok(T.teamToken(ID.toUpperCase()) === tok, '대소문자가 달라도 같은 화보면 같은 토큰');
ok(T.teamToken(ID2) !== tok, '다른 화보는 다른 토큰');
ok(T.verifyTeamToken(ID, tok) === true, '맞는 토큰은 통과');
ok(T.verifyTeamToken(ID2, tok) === false, '남의 화보 토큰으로는 못 연다');
ok(T.verifyTeamToken(ID, tok.slice(0, 19) + (tok[19] === 'A' ? 'B' : 'A')) === false, '한 글자만 달라도 못 연다');
ok(T.verifyTeamToken(ID, '') === false && T.verifyTeamToken(ID, null) === false, '빈 토큰은 못 연다');
ok(T.teamToken('not-a-uuid') === null && T.teamReportUrl('not-a-uuid') === null, 'id 모양이 아니면 링크를 만들지 않는다');
ok(T.teamReportUrl(ID) === 'https://www.pap-magazine.com/team-report/' + ID + '/' + tok, '주소 모양 /team-report/<id>/<토큰>');
{
  const keep = process.env.JWT_SECRET; delete process.env.JWT_SECRET;
  ok(T.teamToken(ID) === null && T.teamReportUrl(ID) === null && T.verifyTeamToken(ID, tok) === false,
    '비밀값이 없으면 링크도 없고 아무 토큰도 통과하지 않는다');
  process.env.JWT_SECRET = keep;
}

console.log('\n[2] 페이지');
const ed = {
  id: ID, title: 'HER OWN <COPPÉLIA>', slug: 'her-own-coppelia', cover_image: 'https://cdn.example/c.jpg',
  credits: [
    { name: 'Antonio Nelli', roles: ['Photographer'], instagram: '@antonionelli_' },
    { name: 'Valentina C', roles: ['Art Director'], instagram: '@valentinac' },
    { name: 'Valentina C', roles: ['Stylist'], instagram: '@valentinac@valentina_styling' },
    { name: 'Huda', roles: ['Talent'], instagram: '' },
    { name: '<script>x</script>', roles: ['Hair'], instagram: '@ok.handle"><b>' },
  ],
};
const ig = { reach: 6987, likes: 412, saved: 58, shares: 21, capturedAt: '2026-11-30T03:00:00Z' };
const html = T.renderTeamReport({ ed, ig, web: 0, lang: 'en', asOf: ig.capturedAt, selfUrl: T.teamReportUrl(ID) });
ok(/<meta name="robots" content="noindex,nofollow">/.test(html), '검색에 안 잡힌다 (noindex)');
ok(html.includes('6,987') && html.includes('412') && html.includes('58') && html.includes('21'), '도달·좋아요·저장·공유 숫자가 보인다');
ok(html.includes('HER OWN &lt;COPPÉLIA&gt;') && !html.includes('<COPPÉLIA>'), '제목의 꺾쇠가 글자로 나온다');
ok(!html.includes('<script>x</script>') && html.includes('&lt;script&gt;'), '크레딧에 든 태그가 실행되지 않는다');
ok(html.includes('instagram.com/ok.handle/') && !html.includes('ok.handle"><b>'), '인스타 주소에는 아이디 글자만 들어간다');
ok((html.match(/Valentina C/g) || []).length === 1 && html.includes('Art Director, Stylist'), '같은 사람은 한 줄로 합치고 역할을 나란히 적는다');
ok(html.includes('instagram.com/valentinac/') && !html.includes('valentina_styling'), '"@a@b" 로 붙여 쓴 아이디는 첫 번째만');
ok(html.includes('/auth?mode=signup&amp;utm_source=team_report') && html.includes('/submissions?utm_source=team_report'), '가입·제출 버튼에 team_report 표시가 붙는다');
ok(html.includes('30 November 2026'), '기준일은 메일이 나간 시점의 스냅숏 날짜');
ok(html.includes('?lang=ko') && html.includes('?lang=de'), '다른 언어로 바꿔 볼 수 있다');
ok(!/advertis|sponsor|광고|협찬|rate card|media kit/i.test(html), '영업 문구가 없다 (PR 에게 그대로 보내도 되는 페이지)');
const web = T.renderTeamReport({ ed, ig: null, web: 152, lang: 'en', asOf: '2026-11-30T03:00:00Z' });
ok(web.includes('152') && web.includes(REPORT.en.web) && !web.includes(REPORT.en.reach + '</td>'), '인스타 숫자가 없으면 웹 조회수만');
const none = T.renderTeamReport({ ed, ig: null, web: 0, lang: 'en' });
ok(!/>0</.test(none), '숫자가 없으면 0 을 그리지 않는다');
const gone = T.renderUnavailable('en');
ok(/noindex/.test(gone) && gone.includes(T.PAGE.en.gone) && !gone.includes('6,987'), '못 여는 주소는 안내만 보여 준다');

console.log('\n[3] 언어');
ok(T.pickLang({ lang: 'IT' }, 'ko-KR,ko;q=0.9') === 'it', '?lang= 이 브라우저 언어보다 먼저');
ok(T.pickLang({}, 'fr-FR,fr;q=0.9,en;q=0.8') === 'fr', '없으면 브라우저 언어');
ok(T.pickLang({ lang: 'xx' }, 'pt-BR,pt;q=0.9') === 'en', '지원하지 않는 언어는 영어');
const keys = Object.keys(T.PAGE.en);
for (const l of LANGS) {
  const P = T.PAGE[l] || {};
  ok(keys.every((k) => typeof P[k] === 'string' && P[k].trim()), '페이지 문구 ' + l + ' 전부 있음');
  ok(typeof REPORT[l].team === 'string' && REPORT[l].team.trim() && typeof REPORT[l].teamCta === 'string' && REPORT[l].teamCta.trim(), '메일 문구 ' + l + ' 있음');
  ok(!/[—–ㅡ]|--/.test(JSON.stringify(P) + REPORT[l].team + REPORT[l].teamCta), l + ' 문구에 대시 없음');
  const h = T.renderTeamReport({ ed, ig, web: 0, lang: l, asOf: ig.capturedAt });
  ok(h.includes(P.heading) && h.includes(P.joinCta) && h.includes('6,987'), l + ' 페이지가 그려진다');
}

console.log('\n[4] 메일에 링크');
const _orig = Module._load;
Module._load = function (req) {
  if (/nodemailer/.test(req)) return { createTransport: () => ({ sendMail: async () => ({}) }) };
  if (/(^|\/)supabase$/.test(req)) return { supabaseAdmin: { from: () => ({}) } };
  return _orig.apply(this, arguments);
};
const { templates } = require(path.join(ROOT, 'api/_lib/email'));
Module._load = _orig;
const base = { name: 'Ana', title: 'T', slug: 't', days: 15, date: '2026-11-30T03:00:00Z', ig, web: 10 };
for (const l of LANGS) {
  const m = templates.creatorReportCard(Object.assign({ teamUrl: T.teamReportUrl(ID) }, base), l);
  ok(m.html.includes('/team-report/' + ID + '/' + tok) && m.html.includes(REPORT[l].teamCta.replace(/&/g, '&amp;')), l + ' 메일에 팀 링크');
}
const noTeam = templates.creatorReportCard(base, 'en');
ok(!noTeam.html.includes('/team-report/') && !noTeam.html.includes(REPORT.en.teamCta), '주소가 없으면 그 칸이 통째로 빠진다');
ok(noTeam.html.includes('6,987'), '링크가 없어도 성적표 숫자는 그대로 나간다');

console.log('\n[5] 그 시점의 숫자 (asOf)');
(async () => {
  const { latestIgRowsForEditorials } = require(path.join(ROOT, 'api/_lib/editorialIgMetrics'));
  function fakeClient(log, result) {
    const q = {
      select() { return q; }, ilike() { return q; },
      lte(col, v) { log.push(['lte', col, v]); return q; },
      order() { return q; }, limit() { return q; },
      then(a, b) { return Promise.resolve(result).then(a, b); },
    };
    return { from: (t) => { log.push(['from', t]); return q; } };
  }
  const row = { post_id: 'p', permalink: 'https://www.instagram.com/p/ABC_1/', reach: 100, like_count: 1, saved: 1, shares: 1, captured_at: '2026-11-30T03:00:00Z' };
  const eds = [{ id: ID, source_instagram_url: 'https://www.instagram.com/p/ABC_1/' }];
  let log = [];
  let out = await latestIgRowsForEditorials(fakeClient(log, { data: [row] }), eds, { asOf: '2026-12-01T00:00:00Z' });
  ok(log.some((x) => x[0] === 'lte' && x[1] === 'captured_at' && x[2] === '2026-12-01T00:00:00Z'), 'asOf 를 주면 그 시각 이전 스냅숏만 읽는다');
  ok(out.rows.length === 1 && out.rows[0].editorial_id === ID && out.error === null, '찾은 줄에 화보 id 가 붙는다');
  log = [];
  out = await latestIgRowsForEditorials(fakeClient(log, { data: [row] }), eds);
  ok(!log.some((x) => x[0] === 'lte'), 'asOf 가 없으면 종전대로 가장 최근 (성적표 메일·내 화보는 동작이 안 바뀐다)');
  out = await latestIgRowsForEditorials(fakeClient([], { error: { message: 'timeout' } }), eds, { asOf: '2026-12-01T00:00:00Z' });
  ok(out.error === 'timeout' && out.rows.length === 0, '조회 실패는 error 로 돌려준다');

  console.log('\n[6] 배선');
  const handler = read('api/editorials/team-report.js');
  const cron = read('api/cron/creator-report-card.js');
  const vercel = JSON.parse(read('vercel.json'));
  const rw = (vercel.rewrites || []).find((r) => r.source === '/team-report/:id/:token');
  ok(!!rw && rw.destination === '/api/editorials/team-report?id=:id&k=:token', 'vercel.json 에 /team-report/:id/:token 길이 있다');
  ok(handler.indexOf('verifyTeamToken') > -1 && handler.indexOf('verifyTeamToken') < handler.indexOf("from('editorials')"), '토큰을 DB 보다 먼저 본다');
  ok(/!ed\.report_card_sent_at/.test(handler), '성적표 메일이 나간 화보만 열린다');
  ok(/asOf:\s*sentAt/.test(handler), '숫자는 메일이 나간 시점 기준');
  ok(/if \(igErr\)[\s\S]{0,200}503/.test(handler), '인스타 조회가 실패하면 0 대신 503');
  ok(/X-Robots-Tag', 'noindex, nofollow'/.test(handler) && /no-store/.test(handler) && /no-referrer/.test(handler), '헤더: noindex · 캐시 안 함 · 리퍼러로 링크가 새지 않음');
  ok(/isBot\(/.test(handler) && /team_report_view/.test(handler), '보는 횟수를 센다 (봇 제외)');
  ok(/teamUrl: teamReportUrl\(ed\.id\)/.test(cron), '성적표 크론이 팀 링크를 메일에 넘긴다');
  ok(!/subscription_plan|hasActivePremium/.test(handler), '등급을 묻지 않는다 (가입 없이 본다, 도메니코 결정)');
  ok(read('package.json').includes('node tests/team-report.test.js'), 'npm test 에 이 테스트가 들어 있다');

  console.log(`\npassed: ${pass}   failed: ${fail}`);
  if (fail) { console.log('❌ team-report tests FAILED'); process.exit(1); }
  console.log('✅ team-report tests passed');
})().catch((e) => { console.error(e); process.exit(1); });
