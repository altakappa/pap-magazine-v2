/**
 * 관리자 회원 목록: 연회원 표시 (2026-12-09 도메니코 "회원 목록에서 연회원의 경우에는 연회원인 것도 써줘")
 * profiles 에는 등급(premium/standard)만 있고 연·월은 subscriptions 행에만 있다.
 * 핸들러를 스텁 위에서 돌려 billingCycle 판정을 확인한다.
 */
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..');
const P = (f) => path.join(ROOT, f);
const fs = require('fs');
let pass = 0, fail = 0;
function t(n, c, d) { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n, d || ''); } }
function stub(rel, exp) { const k = require.resolve(P(rel)); require.cache[k] = { id: k, loaded: true, exports: exp }; }

const future = new Date(Date.now() + 30 * 864e5).toISOString();
const past = new Date(Date.now() - 864e5).toISOString();
const PROFILES = [
  { id: 'a', email: 'a@x', subscription_plan: 'premium', created_at: '2026-01-01' },
  { id: 'b', email: 'b@x', subscription_plan: 'standard', created_at: '2026-01-01' },
  { id: 'c', email: 'c@x', subscription_plan: 'premium', created_at: '2026-01-01' },
  { id: 'd', email: 'd@x', subscription_plan: 'premium', created_at: '2026-01-01' },
  { id: 'e', email: 'e@x', subscription_plan: 'free', created_at: '2026-01-01' },
  { id: 'f', email: 'f@x', subscription_plan: 'standard', created_at: '2026-01-01' },
];
const SUBS = [
  { user_id: 'a', plan: 'premium_yearly', billing_cycle: 'yearly', status: 'active', current_period_end: future, created_at: '2026-11-01' },
  { user_id: 'b', plan: 'standard_monthly', billing_cycle: 'monthly', status: 'active', current_period_end: future, created_at: '2026-11-01' },
  // c: 예전엔 연간이었다가 최근 월간으로 → 최신 행(월간)
  { user_id: 'c', plan: 'premium_yearly', billing_cycle: 'yearly', status: 'active', current_period_end: future, created_at: '2025-01-01' },
  { user_id: 'c', plan: 'premium_monthly', billing_cycle: 'monthly', status: 'active', current_period_end: future, created_at: '2026-11-01' },
  // d: 연간 해지, 기간 남음 → 아직 연회원 / 기간 끝난 해지 행은 무시
  { user_id: 'd', plan: 'premium_yearly', billing_cycle: 'yearly', status: 'canceled', current_period_end: future, created_at: '2026-10-01' },
  { user_id: 'e', plan: 'standard_yearly', billing_cycle: 'yearly', status: 'canceled', current_period_end: past, created_at: '2026-01-01' },
  { user_id: 'f', plan: 'standard_yearly', billing_cycle: 'yearly', status: 'active', current_period_end: future, created_at: '2026-11-01' },
];
let inStatuses = null;
function chain(table) {
  const c = {};
  c.select = () => c; c.order = () => c;
  c.in = (k, v) => { if (table === 'subscriptions') inStatuses = v; return c; };
  c.then = (res, rej) => {
    let data = [];
    if (table === 'profiles') data = PROFILES;
    else if (table === 'subscriptions') data = SUBS.filter((s) => !inStatuses || inStatuses.includes(s.status));
    return Promise.resolve({ data, error: null }).then(res, rej);
  };
  return c;
}
stub('api/_lib/supabase.js', { supabaseAdmin: { from: chain } });
stub('api/_lib/auth.js', { requireAdmin: async () => ({ id: 'admin' }) });
stub('api/_lib/cors.js', { handleCors: () => false });
stub('api/_lib/rateLimit.js', { rateLimit: () => false, RATE_LIMITS: { api: {} } });
const handler = require(P('api/admin/members.js'));

(async () => {
  const res = { code: 0, body: null, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
  await handler({ method: 'GET', headers: {}, query: {} }, res);
  const by = {}; ((res.body && res.body.members) || []).forEach((m) => { by[m.id] = m; });
  t('200', res.code === 200, res.code);
  t('연간 프리미엄 활성 → yearly', by.a && by.a.billingCycle === 'yearly');
  t('월간 스탠다드 → monthly', by.b && by.b.billingCycle === 'monthly');
  t('연간이었다가 월간으로 바꾼 회원 → 최신 행(monthly)', by.c && by.c.billingCycle === 'monthly');
  t('연간 해지했지만 기간 남음 → 아직 yearly', by.d && by.d.billingCycle === 'yearly');
  t('기간 끝난 해지 행만 있음 → null', by.e && by.e.billingCycle === null);
  t('연간 프리미엄 → tier premium', by.a && by.a.billingTier === 'premium');
  t('월간 스탠다드 → tier standard', by.b && by.b.billingTier === 'standard');
  t('연간 해지 기간 남은 프리미엄 → tier premium', by.d && by.d.billingTier === 'premium');
  t('연간 스탠다드 → yearly + standard (연간 프리미엄과 구분)', by.f && by.f.billingCycle === 'yearly' && by.f.billingTier === 'standard');

  const ADM = fs.readFileSync(P('frontend/pap-admin.js'), 'utf8');
  t('목록 표: 연간 프리미엄 / 연간 스탠다드 배지가 따로', />연간 프리미엄<\/span>/.test(ADM) && />연간 스탠다드<\/span>/.test(ADM) && /_yTier==='premium'/.test(ADM));
  t('두 배지 색이 다르다', /연간 결제 · 프리미엄" style="[^"]*#891717/.test(ADM) && /연간 결제 · 스탠다드" style="[^"]*#1f2937/.test(ADM));
  t('CSV 에도 (연간 프리미엄)/(연간 스탠다드)', /' \(연간 프리미엄\)'/.test(ADM) && /' \(연간 스탠다드\)'/.test(ADM));
  t('캐시버스트 180 이상', Number((fs.readFileSync(P('frontend/admin.html'), 'utf8').match(/pap-admin\.js\?v=(\d+)/) || [])[1]) >= 180);

  console.log(`\nadmin-members-yearly: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
