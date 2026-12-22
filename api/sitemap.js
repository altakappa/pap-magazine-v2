/**
 * PAP Magazine - Dynamic sitemap.xml
 *
 * Generates a sitemap.xml that includes ONLY the main static pages
 * (home / magazine / articles / films / about / legal ...).
 *
 * 2026-08-04 — 에디토리얼 2,293건을 여기서 빼냈다. 같은 URL 이
 * /sitemap-editorials.xml 에 이미 전량 들어 있어서 두 파일이 통째로
 * 중복됐고(색인 리포트 수치 왜곡 + 매 요청마다 불필요한 DB 전량 조회),
 * 이제 역할을 나눈다: sitemap.xml = 정적 페이지, sitemap-editorials*.xml =
 * 에디토리얼. 둘 다 /sitemap-index.xml 과 robots.txt 에 등재돼 있다.
 *
 * Served at /sitemap.xml via vercel.json rewrite. Cached at the CDN
 * for 1 hour so we don't hammer the database on every crawler hit.
 */

const { handleCors } = require('./_lib/cors');

const BASE = 'https://www.pap-magazine.com';

// Static pages with their priorities and change frequencies. Tuned for a
// magazine — home and listing pages refresh weekly, legal/about monthly.
// 구조 최적화 (2026-07) — QA #325 의 "순차 전환 예정"을 완결. 전 페이지
// 클린 URL 통일: 내부 링크·canonical·사이트맵 모두 클린 경로만 사용하고
// .html 은 vercel.json 301 로 수렴한다 (auth.html 만 리다이렉트 제외 —
// Supabase 복구 메일 해시 보존 이슈).
const STATIC_PAGES = [
  { path: '/',            priority: '1.0', changefreq: 'daily'   },
  { path: '/magazine',    priority: '0.9', changefreq: 'weekly'  },
  { path: '/articles',    priority: '0.9', changefreq: 'weekly'  },
  { path: '/films',       priority: '0.8', changefreq: 'weekly'  },
  { path: '/community',   priority: '0.8', changefreq: 'weekly'  },
  { path: '/subscribe',   priority: '0.9', changefreq: 'monthly' },
  { path: '/pullletter',  priority: '0.7', changefreq: 'monthly' },
  { path: '/archive',     priority: '0.8', changefreq: 'daily'   },
  { path: '/partners',    priority: '0.7', changefreq: 'weekly'  },
  { path: '/network',     priority: '0.7', changefreq: 'monthly' },
  { path: '/about',       priority: '0.7', changefreq: 'monthly' },
  { path: '/business',    priority: '0.6', changefreq: 'monthly' },
  { path: '/glossary',    priority: '0.6', changefreq: 'monthly' },
  { path: '/editorial-policy', priority: '0.5', changefreq: 'yearly' },
  { path: '/contributors', priority: '0.5', changefreq: 'weekly' },
  // 2026-07-29: pap-studios.com 을 접고 /studio 로 일원화하면서 등재.
  // 그동안 사이트맵에도 내부 링크에도 없어 색인 경로가 아예 없었다.
  { path: '/studio',      priority: '0.7', changefreq: 'monthly' },
  // 2026-08-17: /digital-magazine — 카테고리 정의 페이지(GEO 핵심)가 사이트맵에도
  // 내부 링크(about 1곳)에도 거의 없어 /studio 때와 같은 '색인 경로 없음' 상태였다.
  { path: '/digital-magazine', priority: '0.7', changefreq: 'monthly' },
  // 2026-08-23: /instagram-magazine — "인스타그램 매거진"(월 200, 이 카테고리 최대 검색어)
  // 전용 페이지. SERP 1페이지가 정의·리스트형 글로 채워져 있어 그 형태로 만들었다.
  { path: '/instagram-magazine', priority: '0.7', changefreq: 'monthly' },
  // 2026-10-15: 도메니코 "챗GPT 가 우리를 더 인용하게" — 타깃 의도 2개의 답변 페이지.
  // /web-magazine "국내 웹매거진 추천" (경쟁사 공정 포함 리스티클), /ad-media 광고주용 매체 선택 기준.
  { path: '/web-magazine', priority: '0.7', changefreq: 'monthly' },
  { path: '/ad-media', priority: '0.7', changefreq: 'monthly' },
  // 2026-10-15: 공개 미디어킷 PDF(frontend/media-kit/). /mediakit 계측 경로는 봇에게 noindex 라
  // AI·검색엔진이 미디어킷을 읽을 길이 없었다. 정적 PDF 를 직접 등재한다. 영문판은 4월판이라 미공개(도메니코 10/15).
  { path: '/media-kit/PAP-Magazine-Media-Kit-2026-KO.pdf', priority: '0.5', changefreq: 'yearly' },
  // 2026-11-16 영문판 공개 (11/15 신규본). 10/15 의 EN 미공개 사유(4월 낡은 판)가 해소됐다.
  { path: '/media-kit/PAP-Magazine-Media-Kit-2026-EN.pdf', priority: '0.5', changefreq: 'yearly' },
  // 2026-08-26: /submissions — 공개 서브미션 랜딩 (SERP 실측: 'fashion magazine
  // submissions' 상위 10 중 6개가 매거진 자체 /submissions 페이지, KD 0)
  { path: '/submissions', priority: '0.7', changefreq: 'monthly' },
  // 2026-08-20: 영문판 분리. 영어권 'korean fashion magazines' SERP 는
  // 잡지 쇼핑몰·이베이·아마존이 채우고 있고 DR11 블로그가 7위다. 문서가 없는 자리다.
  { path: '/korean-digital-magazines', priority: '0.7', changefreq: 'monthly' },
  // 2026-12-08: 영어 소개 페이지 분리. 8/28 에 정한 기준(/about CTR 6% 미만이면 언어판 착수)에
  // 실측 2.0%(8/28~12/5, 노출 5,882)가 걸렸고, ChatGPT 추천 답이 경쟁 매체의 영어 소개 페이지를 인용한다.
  { path: '/en/about', priority: '0.7', changefreq: 'monthly' },
  // 2026-12-08: 주제 묶음 목록. 인물·브랜드·패션위크별로 이미 발행한 기사를 모은 페이지의 입구다.
  // 묶음 낱장(/topic/:slug)은 /sitemap-topics.xml 에 있다.
  { path: '/topics', priority: '0.6', changefreq: 'weekly' },
  { path: '/en/topics', priority: '0.6', changefreq: 'weekly' },
  // 2026-12-08: 화보 매거진 가이드. AI 에게 '화보가 좋은 한국 패션 매거진'을 물으면 PAP 는 10번 중 1번 나왔다(다른 매체 56번).
  // 그 질문에 답하는 글이 없었다. /web-magazine 과 같은 방식(경쟁지를 공정하게 넣은 분류 글).
  { path: '/editorial-magazine', priority: '0.7', changefreq: 'monthly' },
  // 2026-08-20: 언어별 진입 페이지. 기사는 9개 언어인데 홈·목록은 한국어뿐이라
  // 구글 입장에서 '일본어 사이트'가 존재하지 않았다(기사 낱장만 있었다).
  // ja 는 유입 2위 언어. en 은 영어권 진입. 나머지 언어는 종전대로 / 로 301.
  { path: '/ja',          priority: '0.9', changefreq: 'daily'   },
  { path: '/en',          priority: '0.9', changefreq: 'daily'   },
  // 2026-12-22: 나머지 여섯 언어의 진입 페이지도 열었다 (api/seo/locale-home.js 머리말).
  { path: '/de',          priority: '0.8', changefreq: 'daily'   },
  { path: '/es',          priority: '0.8', changefreq: 'daily'   },
  { path: '/fr',          priority: '0.8', changefreq: 'daily'   },
  { path: '/it',          priority: '0.8', changefreq: 'daily'   },
  { path: '/zh',          priority: '0.8', changefreq: 'daily'   },
  { path: '/ru',          priority: '0.8', changefreq: 'daily'   },
  { path: '/contact',     priority: '0.6', changefreq: 'monthly' },
  { path: '/submission',  priority: '0.7', changefreq: 'monthly' },
  { path: '/terms',       priority: '0.3', changefreq: 'yearly'  },
  { path: '/privacy',     priority: '0.3', changefreq: 'yearly'  },
  { path: '/refund',      priority: '0.3', changefreq: 'yearly'  },
];

function fmtDate(d) {
  if (!d) return new Date().toISOString().slice(0, 10);
  try { return new Date(d).toISOString().slice(0, 10); }
  catch (e) { return new Date().toISOString().slice(0, 10); }
}

module.exports = async function handler(req, res) {
  if (handleCors(req, res)) return;

  try {
    const urls = [];

    // Static pages
    const today = fmtDate(new Date());
    STATIC_PAGES.forEach(p => {
      urls.push(
        '  <url>\n' +
        '    <loc>' + BASE + p.path + '</loc>\n' +
        '    <lastmod>' + today + '</lastmod>\n' +
        '    <changefreq>' + p.changefreq + '</changefreq>\n' +
        '    <priority>' + p.priority + '</priority>\n' +
        '  </url>'
      );
    });

    const xml =
      '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"\n' +
      '        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n' +
      urls.join('\n') + '\n' +
      '</urlset>\n';

    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    // Cache for 1 hour at the CDN, allow 24h stale-while-revalidate so
    // a cold cache doesn't block crawlers waiting for a fresh build.
    res.setHeader('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
    res.status(200).send(xml);
  } catch (err) {
    console.error('Sitemap generation error:', err);
    // Fallback: serve just the static pages if DB lookup fails so we
    // never return a 500 to a crawler.
    const today = fmtDate(new Date());
    const fallback =
      '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
      STATIC_PAGES.map(p =>
        '  <url><loc>' + BASE + p.path + '</loc><lastmod>' + today +
        '</lastmod><changefreq>' + p.changefreq + '</changefreq>' +
        '<priority>' + p.priority + '</priority></url>'
      ).join('\n') + '\n' +
      '</urlset>\n';
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.status(200).send(fallback);
  }
};
