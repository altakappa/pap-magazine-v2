/**
 * GET /api/ig-card
 * 2026-12-14 — 인스타 프로필 카드 데이터 (도메니코: "카드만 만들어줘").
 *
 * 웹 전용 기사(인스타에 원본 게시물이 없는 기사)는 인스타 게시물 임베드를 띄울 수 없다.
 * 그 자리에 인스타 임베드처럼 생긴 '프로필 카드'를 그린다 (frontend/pap-ig-card.js).
 * 카드는 게시물이 아니라 프로필 첫 화면으로 보낸다. 이 엔드포인트는 카드에 필요한
 * 숫자와 썸네일만 준다:
 *   - followers, media_count: ig_account_snapshot 의 @pap_magazine 최신 1행 (매시 수집)
 *   - posts: 인스타에서 들어온 최신 기사 6편의 대표 이미지 (= 인스타 최신 게시물 썸네일)
 * 엣지 캐시 30분. 읽기만 한다. 실패해도 200 + 빈 값 (카드는 숫자·사진 없이도 그려진다).
 */

const { supabaseAdmin } = require('./_lib/supabase');

const STORAGE_PREFIX = 'https://igcazquhkwxtqsaqpznx.supabase.co/storage/v1/object/public/';

module.exports = async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method Not Allowed' });
  }
  const out = { handle: 'pap_magazine', followers: null, media_count: null, posts: [] };
  try {
    const { data } = await supabaseAdmin.from('ig_account_snapshot')
      .select('followers, media_count')
      .eq('handle', 'pap_magazine')
      .order('captured_at', { ascending: false })
      .limit(1).maybeSingle();
    if (data) {
      out.followers = Number.isFinite(data.followers) ? data.followers : null;
      out.media_count = Number.isFinite(data.media_count) ? data.media_count : null;
    }
  } catch (_) { /* 숫자 없이 그린다 */ }
  try {
    const { data } = await supabaseAdmin.from('articles')
      .select('thumbnail_url')
      .eq('status', 'published')
      .not('source_instagram_url', 'is', null)
      .not('thumbnail_url', 'is', null)
      .order('created_at', { ascending: false })
      .limit(12);
    out.posts = (data || [])
      .map((r) => String(r.thumbnail_url || ''))
      .filter((u) => u.startsWith(STORAGE_PREFIX))   // 우리 저장소 사진만 (외부 주소 차단)
      .slice(0, 6)
      .map((img) => ({ img }));
  } catch (_) { /* 사진 없이 그린다 */ }
  res.setHeader('Cache-Control', 'public, s-maxage=1800, stale-while-revalidate=86400');
  return res.status(200).json(out);
};
