/**
 * ig-out 소문자 재생 클릭 거르기 회귀 (2026-12-03 목요일 확장).
 *
 * [근거] 우리 링크는 encodeURIComponent(대문자 %3A%2F) + 원래 대소문자 숏코드다.
 * 11/10 부터 url 전체가 소문자인 클릭(숏코드 dgj8cj5gzqi)이 들어왔고, 11/23 주에는
 * 인간필터 뷰 /p/ 클릭의 49%(1,101/2,261)였다. 목적지 3,348개 전부 대소문자 짝이 있다.
 * 핸들러를 스텁으로 **실제로 돌려** 기록 여부와 리다이렉트를 확인한다.
 */
'use strict';
const path = require('path');

let pass = 0, fail = 0;
function t(n, c, d) { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n); if (d !== undefined) console.log('     ', d); } }

const inserted = [];
const supaPath = require.resolve(path.join(__dirname, '..', 'api/_lib/supabase.js'));
const rlPath = require.resolve(path.join(__dirname, '..', 'api/_lib/rateLimit.js'));
require.cache[supaPath] = { id: supaPath, filename: supaPath, loaded: true, exports: {
  supabase: null,
  supabaseAdmin: { from: () => ({ insert: async (row) => { inserted.push(row); return { error: null }; } }) },
} };
require.cache[rlPath] = { id: rlPath, filename: rlPath, loaded: true, exports: { rateLimitStrict: async () => false } };

const igOut = require(path.join(__dirname, '..', 'api/ig-out.js'));
const { isLowercasedReplay } = igOut;

const DESK = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36';
// 원시 URL 을 그대로 넘긴다 — new URL 이 이스케이프 대소문자를 바꾸지 않는지에 기대지 않는다.
function mkReq(rawUrl) {
  const qs = rawUrl.split('?')[1] || '';
  const query = {};
  qs.split('&').filter(Boolean).forEach((kv) => { const i = kv.indexOf('='); query[decodeURIComponent(kv.slice(0, i))] = decodeURIComponent(kv.slice(i + 1)); });
  return { method: 'GET', url: rawUrl, query, headers: { 'user-agent': DESK, referer: 'https://www.pap-magazine.com/article/x' } };
}
function mkRes() {
  const r = { code: null, loc: null, headers: {} };
  r.setHeader = (k, v) => { r.headers[k] = v; };
  r.status = (c) => { r.code = c; return { send: () => r, json: () => r }; };
  r.redirect = (c, l) => { r.code = c; r.loc = l; return r; };
  return r;
}
async function hit(raw) { inserted.length = 0; const res = mkRes(); await igOut(mkReq(raw), res); return { res, row: inserted[0] }; }

const OURS = '/api/ig-out?src=ssr_article&to=post&url=' + encodeURIComponent('https://www.instagram.com/p/DgJ8cj5GZqI/');
const LOWER = OURS.toLowerCase();

(async () => {
  console.log('\n=== 판정 함수 경계값 ===');
  const d = (c) => 'https://www.instagram.com/p/' + c + '/';
  t('우리 링크(대문자 이스케이프 + 섞인 숏코드) → 사람', !isLowercasedReplay({ url: OURS }, d('DgJ8cj5GZqI')));
  t('통째로 소문자(실측 모양) → 봇', isLowercasedReplay({ url: LOWER }, d('dgj8cj5gzqi')));
  t('진짜 소문자뿐 숏코드라도 우리 링크 모양(%3A 대문자)이면 사람',
    !isLowercasedReplay({ url: '/api/ig-out?src=ssr_top&url=https%3A%2F%2Fwww.instagram.com%2Fp%2Fabcdefgh12k%2F' }, d('abcdefgh12k')));
  t('이스케이프 없이 소문자 숏코드 → 봇', isLowercasedReplay({ url: '/api/ig-out?url=https://www.instagram.com/p/abcdefgh12k/' }, d('abcdefgh12k')));
  t('숏코드에 대문자 1개라도 있으면 사람(소문자 이스케이프여도)',
    !isLowercasedReplay({ url: '/api/ig-out?url=https%3a%2f%2fwww.instagram.com%2fp%2fabcdEfgh12k%2f' }, d('abcdEfgh12k')));
  t('숫자·기호뿐 숏코드(영문자 0)는 판정 안 함', !isLowercasedReplay({ url: '/api/ig-out?url=x' }, d('1234567_-90')));
  t('프로필 목적지는 판정 안 함', !isLowercasedReplay({ url: '/api/ig-out?url=https%3a%2f%2fwww.instagram.com%2fpap_magazine%2f' }, 'https://www.instagram.com/pap_magazine'));
  t('reel 도 같은 규칙', isLowercasedReplay({ url: '/api/ig-out?url=https%3a%2f%2fwww.instagram.com%2freel%2fabcxyz%2f' }, 'https://www.instagram.com/reel/abcxyz/'));
  t('req.url 없음·dest 없음 → 예외 없이 false', !isLowercasedReplay({}, null) && !isLowercasedReplay({}, ''));
  t('%2F 처럼 숫자+대문자 이스케이프도 우리 모양으로 인정',
    !isLowercasedReplay({ url: '/api/ig-out?url=https:%2F%2Fwww.instagram.com%2Fp%2Fabc12%2F' }, d('abc12')));

  console.log('\n=== 핸들러를 실제로 돌린다 ===');
  let r = await hit(OURS);
  t('우리 링크 클릭은 종전대로 기록', r.row && r.row.src === 'ssr_article' && r.row.target_url === d('DgJ8cj5GZqI'), r.row);
  t('우리 링크 리다이렉트 그대로', r.res.code === 302 && r.res.loc === d('DgJ8cj5GZqI'), r.res.loc);

  r = await hit(LOWER);
  t('소문자 재생 클릭은 기록 안 함', !r.row, r.row);
  t('소문자 재생도 리다이렉트는 완료(302 → instagram)', r.res.code === 302 && /^https:\/\/www\.instagram\.com\/p\//.test(r.res.loc), r.res);

  r = await hit('/api/ig-out?to=profile&url=' + encodeURIComponent('https://www.instagram.com/pap_magazine/').toLowerCase());
  t('소문자 프로필 링크는 종전대로 기록(nosrc)', r.row && r.row.src === 'nosrc', r.row);

  r = await hit('/api/ig-out?src=x&url=' + encodeURIComponent('https://evil.example/p/abc/').toLowerCase());
  t('오픈 리다이렉터 방어 그대로(홈으로)', r.res.code === 302 && !/evil/.test(r.res.loc) && !r.row, r.res);

  console.log(`\n${pass} 통과 / ${fail} 실패`);
  if (fail) process.exit(1);
})();
