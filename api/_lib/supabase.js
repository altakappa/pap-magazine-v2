require('./quietDep0169'); // DEP0169(url.parse) 소음 차단 — 파일 주석 참조
/**
 * PAP Magazine - Supabase Client (Server-side)
 * Service role key bypasses RLS for admin operations
 */

const { createClient } = require('@supabase/supabase-js');

// Public client (respects RLS)
const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_ANON_KEY
);

// Admin client (bypasses RLS)
const supabaseAdmin = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_KEY
);

/* 페이지 그리기(SSR)용 — 짧은 시간 제한 + 회로 차단기 (2026-12-21, _lib/dbGuard.js 머리말).
   기사·화보·브랜드 페이지만 쓴다. 크론·관리자·쓰기는 위 supabaseAdmin 그대로. */
const { createGuardedFetch } = require('./dbGuard');
const supabaseSsr = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_KEY,
  { global: { fetch: createGuardedFetch() }, auth: { persistSession: false, autoRefreshToken: false } }
);

module.exports = { supabase, supabaseAdmin, supabaseSsr };
