/**
 * GET /api/admin/members — List all members (admin only)
 */

const { supabaseAdmin } = require('../_lib/supabase');
const { requireAdmin } = require('../_lib/auth');
const { handleCors } = require('../_lib/cors');
const { rateLimit, RATE_LIMITS } = require('../_lib/rateLimit');

module.exports = async function handler(req, res) {
  if (handleCors(req, res)) return;
  if (rateLimit(req, res, RATE_LIMITS.api)) return;

  if (req.method !== 'GET') {
    return res.status(405).json({ message: 'Method not allowed' });
  }

  try {
    const admin = await requireAdmin(req, res);
    if (!admin) return;
  } catch (authErr) {
    console.error('Admin auth error:', authErr);
    return res.status(401).json({ message: 'Auth failed' });
  }

  try {
    const { data: members, error } = await supabaseAdmin
      .from('profiles')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      console.error('Profiles query error:', error);
      return res.status(500).json({ message: 'DB query failed' });
    }

    // Enrich with submission and pullletter counts (non-blocking)
    const submissionMap = {};
    const pullletterMap = {};

    try {
      const { data: subCounts } = await supabaseAdmin
        .from('submissions')
        .select('user_id');
      if (subCounts) {
        subCounts.forEach(s => {
          submissionMap[s.user_id] = (submissionMap[s.user_id] || 0) + 1;
        });
      }
    } catch (e) { /* table may not exist */ }

    try {
      const { data: plCounts } = await supabaseAdmin
        .from('pullletters')
        .select('user_id');
      if (plCounts) {
        plCounts.forEach(p => {
          pullletterMap[p.user_id] = (pullletterMap[p.user_id] || 0) + 1;
        });
      }
    } catch (e) { /* table may not exist */ }

    /* 2026-12-09 도메니코 "회원 목록에서 연회원의 경우에는 연회원인 것도 써줘".
       profiles.subscription_plan 은 'premium' 같은 등급만 있고 연·월 구분은 subscriptions
       행에만 있다(premiumFeeWaiver.js 와 같은 판정). 지금 이용 중인 구독만 본다:
       active/trialing/past_due, 또는 해지했지만 결제한 기간이 아직 남은 canceled. */
    const cycleMap = {};
    try {
      const { data: subs } = await supabaseAdmin
        .from('subscriptions')
        .select('user_id, plan, billing_cycle, status, current_period_end, created_at')
        .in('status', ['active', 'trialing', 'past_due', 'canceled']);
      const now = Date.now();
      (subs || [])
        .filter((s) => s.status !== 'canceled' || (s.current_period_end && Date.parse(s.current_period_end) > now))
        .sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')))
        .forEach((s) => {
          const yearly = /^(yearly|annual)$/i.test(String(s.billing_cycle || '')) || /_(yearly|annual)$/i.test(String(s.plan || ''));
          /* 2026-12-11 도메니코 "연간 프리미엄 회원이랑 연간 스탠다드 회원은 다르긴 해야 해" —
             등급도 같은 구독 행에서 읽는다 (profiles 와 어긋나면 실제 결제한 쪽이 맞다) */
          const p = String(s.plan || '').toLowerCase();
          const tier = /^premium/.test(p) ? 'premium' : /^standard/.test(p) ? 'standard' : null;
          cycleMap[s.user_id] = { cycle: yearly ? 'yearly' : 'monthly', tier };   // 최신 행이 마지막에 덮는다
        });
    } catch (e) { /* 표가 없거나 조회 실패 — 연·월 표시만 빠진다 */ }

    return res.status(200).json({
      members: (members || []).map(m => ({
        id: m.id,
        email: m.email,
        name: m.display_name || m.name || m.email,
        role: m.role || 'member',
        // QA #219 — creator recognition. is_creator flips true via DB
        // trigger when a member's submission gets published; the admin
        // UI shows a "🎨 크리에이터" chip + the recognition date.
        isCreator: !!m.is_creator,
        creatorSince: m.creator_since || null,
        subscriptionPlan: m.subscription_plan || m.plan || 'free',
        subscriptionStatus: m.subscription_status || m.status || 'inactive',
        billingCycle: (cycleMap[m.id] && cycleMap[m.id].cycle) || null,   // 'yearly' | 'monthly' | null(구독 행 없음)
        billingTier: (cycleMap[m.id] && cycleMap[m.id].tier) || null,     // 'premium' | 'standard' | null
        location: m.location || '',
        instagram: m.instagram || '',
        instagramVerified: !!m.instagram_verified_at,   // 2026-10-03 확인 도장
        joinedAt: m.created_at,
        submissionCount: submissionMap[m.id] || 0,
        pullletterCount: pullletterMap[m.id] || 0,
      })),
    });
  } catch (error) {
    console.error('Admin members error:', error);
    return res.status(500).json({ message: 'Server error' });
  }
};
