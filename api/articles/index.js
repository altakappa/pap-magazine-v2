/**
 * PAP Magazine - Articles API
 * GET  /api/articles      → 아티클 목록 조회 (공개)
 * POST /api/articles      → 아티클 등록 (관리자)
 */

const { supabaseAdmin } = require('../_lib/supabase');
const { handleCors } = require('../_lib/cors');
const { requireAdmin } = require('../_lib/auth');
const { rateLimit, RATE_LIMITS } = require('../_lib/rateLimit');
const { recordContentChange, attachAuthorship } = require('../_lib/audit');

// QA #222 — 편집자가 슬러그를 비워두면 제목에서 자동 생성한다(콜드 로드 시
// /article/<slug> 가 인덱스 조회로 바로 풀리도록).
// QA(2026-07) #7 — 예전에는 한글을 그대로 남기는 정책이라 URL 이 퍼센트
// 인코딩으로 노출됐다. 이제 공용 유틸(_lib/slug)로 ASCII 슬러그를 만든다:
// 영문 제목 우선 → 없으면 국어의 로마자 표기법으로 음역.
const { generateAsciiSlug, toAsciiSlug, ensureUniqueSlug } = require('../_lib/slug');
// 2026-12-13 — 웹 전용 기사(web_only). 홈 캐러셀에서만 뺀다. 열이 아직 없으면 빼고 다시 읽는다.
const { withWebOnlyFallback, stripWebOnly, isMissingWebOnly, normalizeWebOnly } = require('../_lib/webOnly');

module.exports = async function handler(req, res) {
  if (handleCors(req, res)) return;
  if (rateLimit(req, res, RATE_LIMITS.api)) return;

  // GET: 아티클 목록 (공개)
  if (req.method === 'GET') {
    try {
      const { status, category, page = 1, limit: rawLimit = 25 } = req.query;
      const limit = Math.min(Math.max(1, parseInt(rawLimit) || 25), 100);
      const offset = (parseInt(page) - 1) * limit;
      const requestedStatus = status || 'published';

      // QA #199 — 'scheduled' is a VIRTUAL status (no DB enum change).
      // Mirror of the editorials behavior shipped in QA #196:
      // rows with status='published' AND scheduled_publish_at in the
      // future. The public-list .or() gate below hides these from
      // visitors; this filter is what surfaces them to admin under the
      // "예약" tab so the editor can preview / edit / publish-now.
      const isScheduledFilter = requestedStatus === 'scheduled';

      // Drafts (and any non-published view) are admin-only — work in
      // progress should never leak to the public list.
      if (requestedStatus !== 'published') {
        const admin = await requireAdmin(req, res);
        if (!admin) return;
      }

      // QA #220 — edge cache for the anonymous public list so the
      // same Vercel POP doesn't replay the same query to Supabase
      // 28K times per day. s-maxage=60: a single fetch per POP per
      // minute. stale-while-revalidate=300: keep serving the cached
      // copy for 5 more minutes while the next refresh runs in the
      // background. Authenticated requests skip the cache to avoid
      // serving admin / staff a stale list right after they publish.
      const isPublicAnon = requestedStatus === 'published'
        && !req.headers.authorization
        && req.method === 'GET';
      if (isPublicAnon) {
        // QA #294 — Disk IO 경고 대응. s-maxage 60→300, SWR 300→3600.
        res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=300, stale-while-revalidate=3600');
      } else {
        res.setHeader('Cache-Control', 'no-store, max-age=0');
      }

      // QA #186 — list-view projection drops `gallery` + `credits`.
      // QA #199 — re-include scheduled_publish_at + admin_edited_at so
      //           the admin list can render scheduled-time badges and
      //           last-edited pills without a per-row second fetch.
      // QA #221 — re-include `content` (the JSON block array). The SPA
      //           consumes /api/articles directly with fetchAll and never
      //           does a per-article second fetch, so dropping `content`
      //           here meant every block (text/image/quote/video) silently
      //           vanished on the public detail page. Article bodies are
      //           small (≤ ~10 KB for a typical post), and the QA #220
      //           edge cache means the larger payload is served almost
      //           entirely from the POP after the first hit.
      const LIST_COLUMNS = [
        'id','title','subtitle','slug','thumbnail_url','hero_image_url',
        // QA(2026-07) #30 — 다국어 제목. title_en 이 select 에 없어서 프론트까지
        // 도달하지 못했고(프론트는 ti18n 맵만 소비), 그 결과 언어를 바꿔도 대부분의
        // 기사 제목이 한국어로 고정됐다. 영문 제목을 내려 ti18n.en 폴백에 쓴다.
        'title_en',
        'category','tags','published_date','custom_url','status',
        'scheduled_publish_at','admin_edited_at','updated_at',
        'content',
        // 2026-07-25 — 영어 본문. content_en 을 목록에 실어야 SPA 리더가
        // 언어 변경 시 본문을 영어로 렌더할 수 있다(title_en 과 동일 논리).
        'content_en',
        // 2026-07 — IG 수집 기사의 캐러셀 전체를 SPA 상세에서 표시 (QA #221
        // 과 같은 논리: SPA 는 목록 응답만 소비하므로 여기 없으면 사라진다.
        // 갤러리는 URL 배열이라 가볍고 QA #220 에지 캐시가 흡수).
        'gallery',
        'videos',
        // 참여 증폭 (2026-07) — SPA 기사 상세에서 "원본 IG 게시물에
        // 좋아요·저장·보내기" CTA 딥링크 소스.
        'source_instagram_url',
        // QA #202 — surface authorship in the admin list (created_at +
        // FK columns; attachAuthorship resolves to display_name).
        'created_at','created_by','updated_by',
        // 2026-12-13 — 웹 전용 표시. 홈 캐러셀이 이 값으로 걸러낸다(목록·상세는 그대로 노출).
        'web_only'
      ].join(',');

      /* 관리자 목록(?fields=admin)용 슬림 컬럼 — QA(2026-07) 페이지네이션 건.
         기본 LIST_COLUMNS 는 SPA 기사 상세가 목록 응답만 소비하는 구조라
         content·gallery·videos 까지 실어 보낸다(행당 2.3KB). 관리자 목록은
         646행을 전부 순회해야 해서 그대로 쓰면 1.5MB 가 된다.
         관리자 테이블·검색·정렬·기간필터가 읽는 필드만 남긴다. 편집 폼은
         이미 단건 재조회를 한다(editArticle: "Always re-fetch the full row
         instead of trusting the list cache").
         ⚠ 기본 LIST_COLUMNS 는 절대 줄이지 말 것 — SPA 상세가 깨진다. */
      const ADMIN_LIST_COLUMNS = [
        'id','title','slug','custom_url','thumbnail_url','category','tags',
        'published_date','status','scheduled_publish_at','view_count',
        'created_at','created_by','updated_at','updated_by','admin_edited_at',
        'web_only'
      ].join(',');

      const isAdminList = req.query.fields === 'admin';
      // 2026-12-13 — 홈 '최신기사' 빠른 경로(최신 12편)는 ?exclude_web_only=1 로 부른다.
      // 클라이언트에서만 거르면 최신 12편이 전부 웹 전용 셀럽 기사일 때 홈이 갱신되지 않는다.
      const excludeWebOnly = req.query.exclude_web_only === '1';
      const buildQuery = (withWebOnly) => {
        const cols = isAdminList ? ADMIN_LIST_COLUMNS : LIST_COLUMNS;
        let query = supabaseAdmin
          .from('articles')
          .select(withWebOnly ? cols : stripWebOnly(cols), { count: 'exact' });

        if (withWebOnly && excludeWebOnly) {
          query = query.eq('web_only', false);
        }

        if (isScheduledFilter) {
          // QA #199 — scheduled = status='published' + future
          // scheduled_publish_at. Sort by the PUBLISH date (soonest first)
          // so the admin sees what's about to go live at the top.
          query = query.eq('status', 'published')
                       .gt('scheduled_publish_at', new Date().toISOString())
                       .order('scheduled_publish_at', { ascending: true });
        } else {
          // 정렬 (2026-07-20 수정): published_date 는 DATE 타입(시각 없음)이라
          // 같은 날 발행분의 순서가 불확정이었다 — 인스타 자동수입은 하루에도
          // 여러 건이 올라오므로 최신 기사가 아래로 밀리는 현상이 생긴다.
          // created_at(타임스탬프)을 2차 키로 넣어 항상 최신이 위로 오게 고정.
          query = query.eq('status', requestedStatus)
                       .order('published_date', { ascending: false })
                       .order('created_at', { ascending: false });
        }

        if (category) {
          query = query.eq('category', category);
        }

        query = query.range(offset, offset + parseInt(limit) - 1);

        // For the public-facing 'published' view, hide articles whose
        // scheduled_publish_at is still in the future. The OR clause
        // keeps backward-compat with rows that don't have
        // scheduled_publish_at set. (isScheduledFilter already targets
        // FUTURE rows above, so we skip the gate.)
        if (requestedStatus === 'published' && !isScheduledFilter) {
          query = query.or(`scheduled_publish_at.is.null,scheduled_publish_at.lte.${new Date().toISOString()}`);
        }

        return query;
      };

      const { data, error, count } = await withWebOnlyFallback(buildQuery);
      if (error) throw error;

      // QA #202 — batch-resolve created_by / updated_by into _creator /
      // _editor objects so the admin list can render display names.
      if (Array.isArray(data)) await attachAuthorship(data);

      // QA #186 — edge cache the published list. Drafts/scheduled stay
      // no-store because they are admin-only and change frequently.
      if (requestedStatus === 'published' && !isScheduledFilter) {
        // QA #294 — Disk IO 경고 대응.
        res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=3600');
      } else {
        res.setHeader('Cache-Control', 'private, no-store');
      }

      return res.status(200).json({
        data,
        pagination: {
          page: parseInt(page),
          limit: parseInt(limit),
          total: count,
          pages: Math.ceil(count / parseInt(limit))
        }
      });
    } catch (err) {
      console.error('Articles GET error:', err);
      return res.status(500).json({ error: 'Failed to fetch articles' });
    }
  }

  // POST: 아티클 등록 (관리자)
  if (req.method === 'POST') {
    const user = await requireAdmin(req, res);
    if (!user) return;

    try {
      const {
        title, title_en, subtitle, slug, published_date, category, tags,
        thumbnail_url, hero_image_url, content, gallery, credits,
        custom_url, status,
        // QA #199 — editor-tunable scheduled-publish stamp. Optional.
        scheduled_publish_at,
      } = req.body;
      // 2026-12-13 — 웹 전용 기사 표시(체크박스). 안 보내면 false(종전처럼 홈에 나옴).
      const webOnly = normalizeWebOnly(req.body.web_only) === true;

      if (!title) {
        return res.status(400).json({ error: 'title is required' });
      }

      // QA #222 — when the admin leaves slug empty we fill it from the
      // title so cold-load /article/<slug> resolves on a fast indexed
      // path instead of the SSR title-ilike fallback.
      //
      // QA(2026-07) #7 — 슬러그 정책 통일. 기존 generateArticleSlug 는 한글을
      // 그대로 남겨(정책상 의도) 관리자 등록 기사 URL 이 퍼센트 인코딩
      // (%EA%B2%90%EC%A1%B0…)으로 노출됐고, IG 연동 기사(영문 슬러그)와 형식이
      // 갈렸다. 이제 영문 제목 우선 → 없으면 한글을 국어의 로마자 표기법으로
      // 음역해 ASCII 슬러그를 만든다(예: 겐조 니고의 세 번째 컬렉션 →
      // genjo-nigoui-se-beonjjae-keolreksyeon). 중복 시 -2, -3 … 을 붙인다.
      // 이미 발행된 한글 슬러그 기사는 건드리지 않는다(공유 링크·색인 보존).
      const baseSlug = (slug && slug.trim())
        ? toAsciiSlug(slug.trim()) || generateAsciiSlug(title, title_en)
        : generateAsciiSlug(title, title_en);
      const finalSlug = await ensureUniqueSlug(supabaseAdmin, 'articles', baseSlug);
      const row = {
        title,
        subtitle: subtitle || null,
        slug: finalSlug,
        published_date: published_date || null,
        category: category || null,
        tags: tags || [],
        thumbnail_url: thumbnail_url || null,
        hero_image_url: hero_image_url || null,
        content: content || '',
        gallery: gallery || [],
        credits: credits || [],
        custom_url: custom_url || null,
        status: status || 'published',
        scheduled_publish_at: scheduled_publish_at || null,
        // QA #202 — authorship stamps (creator == initial editor).
        created_by: user.id,
        updated_by: user.id,
        web_only: webOnly,
      };
      let { data, error } = await supabaseAdmin
        .from('articles').insert(row).select().single();
      // 마이그레이션 198 미적용이면 web_only 없이 등록한다(기사 등록 자체가 막히지 않게).
      if (error && isMissingWebOnly(error)) {
        console.error('[articles POST] web_only 열 없음 — 마이그레이션 198 미적용. 플래그 없이 등록');
        delete row.web_only;
        ({ data, error } = await supabaseAdmin
          .from('articles').insert(row).select().single());
      }

      if (error) throw error;

      // QA #202 — audit ledger entry.
      await recordContentChange({
        content_type: 'article',
        content_id: data.id,
        action: 'create',
        actor: user,
        summary: `뉴스 등록: ${data.title}`,
      });

      return res.status(201).json({ data });
    } catch (err) {
      console.error('Articles POST error:', err);
      return res.status(500).json({ error: 'Failed to create article' });
    }
  }

  return res.status(405).json({ error: 'Method not allowed' });
};
