// PAP Magazine — Content harness, API sync + lazy loading sub-module
// (extracted from pap-app.js per HARNESS_CHECKLIST.md mission 8e).
//
// Owns:
//   - window._papShortsRender / window._papFilmAutoPlay render-callback hooks
//     (set early so they're available when JSON arrives)
//   - LAZY DATA LOADING IIFE: fetches data/articles.json, data/films.json,
//     data/shorts.json, data/creators.json — populates the corresponding
//     dataset slots and fires render callbacks
//   - SUPABASE API AUTO-SYNC IIFE: hydrates editorials, films, articles from
//     /api/editorials etc. on top of the static JSON, merging by slug, and
//     re-renders home cards + the all-editorials overlay if already built
//   - shortsResizeTimer (window resize → updateShortsPositions)
//
// Public surface:
//   window._papShortsRender / window._papFilmAutoPlay (callbacks)
//   window._papArticleRenderCards (referenced by pap-i18n.js's
//     _loadArticleI18n on language change for translation backfill)
//   window._papReapplyAIThemeLabels (for AI theme row re-translation)
//
// Dependencies (must be loaded before this file):
//   - pap-utils.js                   → escapeHtml, lockScroll/unlockScroll
//   - pap-i18n.js                    → lang
//   - pap-content-editorial.js       → edData, _renderEdAllPage, edAllBuilt,
//                                      openEditorial
//   - pap-content-article.js         → artData
//   - pap-content-film.js            → filmAllData
//   - pap-content-creator-shorts.js  → creatorData, buildShortsCarousel,
//                                      updateShortsPositions
//
// All references resolve at call time (fetch promise → render), by which
// point every script has loaded.

// ======== SUPABASE API AUTO-SYNC + LAZY DATA LOADING ========
// ======== SUPABASE API AUTO-SYNC ========

// Define render callbacks BEFORE lazy loading so they're available when JSON arrives

// 2026-08-05 — 에디토리얼 카드 링크 언어 접두어 헬퍼 (다인, 3차 라운드).
// 문제: 아래 카드 생성기들이 항상 '/editorial/<slug>' (한국어 정본) 을 써서,
// /en·/ja 페이지에서 SSR 이 올바르게 심어 둔 <a href="/en/editorial/..."> 를
// 클라이언트 렌더가 덮어썼다. 크롤러가 JS 실행 후 보는 내부 링크 그래프가
// 통째로 한국어로 되돌아간다(2026-08-05 라이브 확인).
// 제약: 무조건 접두어를 붙이면 안 된다 — api/seo/editorial/[slug].js 는
// 번역이 없는 항목에 대해 302(→/en) 를 내므로 "리디렉션이 포함된 페이지"가
// 다시 늘어난다. 그래서 /api/editorials/untranslated?lang=xx 로 '번역 없는
// 예외 목록'만 받아 제외한다(실측 최대 16편 — 응답 수십 바이트).
// 정의는 idempotent — 어느 파일이 먼저 로드돼도 안전하다.
if (!window._papLangPrefix) {
  window._papLangPrefix = function(){
    try{
      var m = String(location.pathname||'').match(/^\/(en|it|fr|es|ja|de|zh|ru)(\/|$)/);
      if (m) return '/' + m[1];
      if (window.__papDeepLinkLang) return '/' + window.__papDeepLinkLang;
    }catch(_){}
    return '';
  };
}
if (!window._papEdHref) {
  // null = 아직 미도착. 미도착일 땐 접두어를 붙이지 않는다(안전측 = 기존 동작).
  window.__papEdMissing = window.__papEdMissing || null;

  window._papEdHref = function(slugOrId){
    var base = '/editorial/' + encodeURIComponent(slugOrId);
    var p = window._papLangPrefix ? window._papLangPrefix() : '';
    if (!p) return base;                 // 한국어 정본
    if (p === '/en') return p + base;    // en 은 DB 원본 필드 — 항상 존재, 302 없음
    var miss = window.__papEdMissing;
    if (!miss) return base;
    return miss.has(String(slugOrId)) ? base : p + base;
  };

  // 예외 목록이 늦게 도착하면 이미 그려진 카드의 href 를 올려준다.
  // 대상은 우리가 심은 data-paped 앵커로 한정 — 다른 링크는 건드리지 않는다.
  window._papEdUpgradeHrefs = function(){
    try{
      var list = document.querySelectorAll('a[data-paped]');
      for (var i = 0; i < list.length; i++){
        var s = list[i].getAttribute('data-paped');
        if (s) list[i].setAttribute('href', window._papEdHref(s));
      }
    }catch(_){}
  };

  (function _papEdLoadMissing(){
    var p = window._papLangPrefix ? window._papLangPrefix() : '';
    if (!p || p === '/en') return;       // ko·en 은 조회 자체가 불필요
    if (window.__papEdMissingLoading) return;
    window.__papEdMissingLoading = true;
    try{
      fetch('/api/editorials/untranslated?lang=' + encodeURIComponent(p.slice(1)))
        .then(function(r){ return r.ok ? r.json() : null; })
        .then(function(j){
          if (!j) return;
          var keys = [];
          (j.slugs || []).forEach(function(s){ keys.push(String(s)); });
          (j.ids   || []).forEach(function(s){ keys.push(String(s)); });
          window.__papEdMissing = new Set(keys);
          window._papEdUpgradeHrefs();
        })
        .catch(function(){ /* 실패 시 미도착 상태 유지 = 기존 동작 */ });
    }catch(_){}
  })();
}

window._papShortsRender = function(){ buildShortsCarousel(); };

// 홈 메인 플레이어에 넣을 videoId 로 iframe 을 세팅한다(자동재생·무음·루프).
//
// 2026-11-17 도메니코 — "필름 페이지가 보여지면 자동으로 재생돼야 해."
// 그전까지는 **데이터가 도착한 순간** src 를 심었다. 필름 섹션은 홈 한참
// 아래에 있으니 화면 밖에서 autoplay 를 시작하는 꼴이었고, 모바일 브라우저는
// 화면 밖 iframe 의 자동재생을 미루거나 막는다(muted 여도). 그래서 스크롤해
// 내려오면 재생이 아니라 유튜브 재생 버튼이 떠 있었다. 실측 스크린샷이 그것이다.
// 이제 섹션이 화면에 들어온 뒤에 심는다 — 아래 _papHomeVideoOnView 참조.
//
// enablejsapi=1 은 다시 들어왔을 때 멈춤/재개를 postMessage 로 보내기 위한 것이다.
// 유튜브 iframe API 스크립트는 부르지 않는다 — CSP script-src 에 youtube.com 이
// 없고, 영상 하나 재개하자고 CSP 를 넓힐 이유는 없다.
function _papSetHomeVideo(vid){
  if(!vid) return false;
  var fp = document.getElementById('filmMainPlayer');
  if(!fp || !(fp.src === 'about:blank' || fp.src === '')) return false;
  // 개선요청 2026-07-16 — playsinline=1. iOS/모바일 사파리·크롬은 인라인 재생
  // 허용이 없으면 muted 여도 자동재생을 차단한다(전체화면 강제 전환 방지 정책).
  fp.src = 'https://www.youtube.com/embed/' + vid
    + '?rel=0&autoplay=1&mute=1&loop=1&playsinline=1&enablejsapi=1&playlist=' + vid;
  return true;
}

/* 이미 심어 둔 플레이어에 명령만 보낸다. 실패는 삼킨다 — 재개 명령이 안 먹는다고
   홈이 깨질 이유는 없고, 최악이라도 영상이 멈춰 있을 뿐이다. */
function _papHomeVideoCmd(func){
  try{
    var fp = document.getElementById('filmMainPlayer');
    if(!fp || !fp.contentWindow) return;
    if(String(fp.src).indexOf('youtube.com/embed/') === -1) return;
    fp.contentWindow.postMessage(
      JSON.stringify({ event: 'command', func: func, args: [] }),
      'https://www.youtube.com'
    );
  }catch(_){}
}

function _papFilmSectionVisible(){
  if(typeof window.__papFilmInView === 'boolean') return window.__papFilmInView;
  try{
    var sec = document.getElementById('films');
    if(!sec) return false;
    var r = sec.getBoundingClientRect();
    return r.top < (window.innerHeight || 0) && r.bottom > 0;
  }catch(_){ return false; }
}

/* 필름 섹션이 화면에 들어오고 나갈 때 pap-content-film.js 의 옵서버가 부른다.
   첫 진입에서만 src 를 심고, 그 뒤로는 재생/정지 명령만 보낸다 — src 를 다시
   쓰면 영상을 처음부터 다시 받는다. 나갈 때 멈추는 건 덤이 아니라 본론이다:
   24초짜리를 무음 루프로 계속 돌리면 모바일 데이터와 배터리를 그냥 태운다. */
window._papHomeVideoOnView = function(inView){
  var fp = document.getElementById('filmMainPlayer');
  if(!fp) return;
  var armed = String(fp.src).indexOf('youtube.com/embed/') !== -1;
  if(inView){
    if(!armed){
      if(window.__papHomeVideoId) _papSetHomeVideo(window.__papHomeVideoId);
      return;                                  // 막 심은 것은 autoplay=1 이 튼다
    }
    _papHomeVideoCmd('playVideo');
  }else if(armed){
    _papHomeVideoCmd('pauseVideo');
  }
};

// Auto-play in main player when film data loads (muted for autoplay policy)
//
// 2026-07-21 도메니코 요청 — "유튜브에서 홈 영상을 바꿀 때마다 그 영상이
// 홈페이지 영상으로 대체되게." 유튜브 채널 대표 영상(트레일러)을 /api/home-video
// 로 조회해 그걸 우선 튼다. 값이 없거나 조회 실패면 기존대로 최신 필름을 튼다.
// 폴백이 있어 유튜브 쪽 문제로 홈이 비지 않는다.
// 2026-11-17 — 여기서 하는 일은 **어느 영상을 틀지 정하는 것까지**다.
// 실제로 심는 시점은 섹션이 화면에 들어왔을 때(_papHomeVideoOnView).
// 이미 들어와 있으면 바로 심는다 — 작은 화면에서는 처음부터 보일 수 있다.
window._papFilmAutoPlay = function(){
  var fp = document.getElementById('filmMainPlayer');
  if(!fp || !(fp.src === 'about:blank' || fp.src === '')) return;
  if(window.__papHomeVideoId) return;                  // 이미 정해졌다(중복 호출 방지)
  var apiBase = (window.PAP_API_BASE || '/api').replace(/\/$/, '');

  function arm(vid){
    if(!vid || window.__papHomeVideoId) return;
    window.__papHomeVideoId = vid;
    if(_papFilmSectionVisible()) window._papHomeVideoOnView(true);
    /* 옵서버가 한 번도 보고하지 않으면(IntersectionObserver 미지원·예외) 영상이
       영영 안 뜬다. 그건 고치려던 것보다 나쁘다 — 스크롤로 대신 본다. */
    setTimeout(function(){
      if(typeof window.__papFilmInView === 'boolean') return;   // 옵서버 정상
      var onScroll = function(){
        if(!_papFilmSectionVisible()) return;
        window.removeEventListener('scroll', onScroll);
        window._papHomeVideoOnView(true);
      };
      window.addEventListener('scroll', onScroll, { passive: true });
      onScroll();
    }, 3000);
  }

  fetch(apiBase + '/home-video')
    .then(function(r){ return r.ok ? r.json() : null; })
    .then(function(j){
      var vid = j && j.videoId;                        // 대표 영상 우선
      if(!vid && filmAllData.length > 0) vid = filmAllData[0].yt; // 폴백: 최신 필름
      arm(vid);
    })
    .catch(function(){
      // 네트워크 실패 — 기존 동작(최신 필름)으로 폴백
      if(filmAllData.length > 0) arm(filmAllData[0].yt);
    });
};

// ======== LAZY DATA LOADING ========
// 성능 최적화 (2026-07): 정적 JSON 6개(합계 ~6.7MB, 그중
// editorial-details.json 단독 4.5MB)가 첫 페인트와 대역폭을 놓고
// 경쟁하며 홈 로드를 10MB급으로 만들던 문제. 이 데이터는 API 싱크의
// 폴백/보강용이므로 첫 화면에는 필요 없다 → load 이벤트 후 유휴
// 시점으로 지연. 단, 딥링크(/editorial/... 직접 진입 등)는 상세
// 데이터가 곧바로 필요하므로 즉시 로드해 기존 동작을 100% 유지한다.
(function(){
  // QA(2026-07) — 정적 스냅샷이 API 동기화 결과를 덮어쓰는 경합 방지.
  // 정적 JSON 로드와 API 동기화(syncFilms/syncArticles/syncEditorials)가 각각
  // 배열을 비우고 채우는데, 늦게 끝난 쪽이 이겨서 정적 fetch 가 API 뒤에 도착하면
  // 최신 데이터가 오래된 정적 스냅샷으로 '리셋'됐다(특히 필름). 아래 플래그로
  // API 가 이미 채운 컬렉션은 정적 로드가 건드리지 않게 한다(API 가 항상 최신).
  // FIX(2026-07-10): 이 플래그는 아래 sync 함수들(별도 스코프)에서도 쓰이므로
  // IIFE 지역변수가 아닌 전역이어야 한다. var 선언이면 sync 쪽에서 ReferenceError
  // 로 동기화 전체가 죽어 카드가 스켈레톤으로 남는다.
  window._apiSynced = window._apiSynced || {};
  var _apiSynced = window._apiSynced;
  function loadJSON(url, target, renderCb, key){
    fetch(url).then(function(r){ return r.json(); }).then(function(data){
      // 이 fetch 가 도착했을 때 이미 API 가 최신으로 채웠으면 덮어쓰지 않는다.
      // FIX(2026-07-10): 단, 렌더 콜백은 실행한다 — 콜백에는 홈 필름 플레이어
      // 오토플레이(_papFilmAutoPlay) 같은 초기화가 실려 있어, 통째로 return
      // 하면 API 가 이긴 날 메인 필름이 about:blank 로 남는다.
      if(key && _apiSynced[key]){ if(renderCb) renderCb(); return; }
      target.length = 0;
      data.forEach(function(item){ target.push(item); });
      if(renderCb) renderCb();
      /* Loaded items from JSON */
    }).catch(function(e){
      console.warn('[PAP] Could not load ' + url + ', using API sync fallback');
    });
  }

  /* 2026-09-22 — 홈 정적 JSON 을 둘로 가른다 (테크 매니저 속도 연구).
     · 홈 화면 부품(films·creators·shorts, 합계 ~140KB): 필름 캐러셀·쇼츠가 실제로 읽는다 → 종전대로.
     · 카탈로그 시드(articles-snapshot 1.5MB · editorials.json 0.9MB · editorial-details.json 2.6MB):
       홈에는 그리는 곳이 없다. articles-snapshot 은 max-age=0 이라 매번 새로 받았고,
       editorial-details 는 9/16 게이트 이후 표지 1장짜리 껍데기다. 홈에서는 받지 않는다.
       '전체 목록'을 열 때만 시드 2종을 받는다(window._papStartCatalogSeeds — 목록이 즉시 차도록).
     · 딥링크(/editorial/… 등)·홈 아닌 페이지는 종전 그대로. */
  function startStaticLoads(){
    startHomeStaticLoads();
    startCatalogSeeds();
  }
  function startHomeStaticLoads(){
    // Use late-binding wrappers so callbacks are resolved when JSON arrives, not when loadJSON is called
    loadJSON('data/films.json', filmAllData, function(){ if(window._papFilmRenderCards) window._papFilmRenderCards(); if(window._papFilmAutoPlay) window._papFilmAutoPlay(); }, 'films');
    loadJSON('data/creators.json', creatorData);
    loadJSON('data/shorts.json', shortsData, function(){ if(window._papShortsRender) window._papShortsRender(); });
  }
  var _seedsStarted = false;
  function startCatalogSeeds(){
    if(_seedsStarted) return;
    _seedsStarted = true;
    // 2026-07-12 — 정적 스냅샷(articles.json)이 stale해지는 문제 해소: DB에서 항상
    // 최신을 주는 스냅샷 API(엣지 캐시)를 우선 사용, 실패 시 정적 파일로 폴백.
    (function(){
      var _artRender = function(){ if(window._papArticleRenderCards) window._papArticleRenderCards(); };
      fetch((window.PAP_API_BASE || '/api') + '/articles-snapshot')
        .then(function(r){ if(!r.ok) throw new Error('snap'); return r.json(); })
        .then(function(data){
          if(!Array.isArray(data) || !data.length) throw new Error('empty');
          if(_apiSynced.articles){ _artRender(); return; } // API가 이미 최신이면 덮어쓰지 않음
          artData.length = 0; data.forEach(function(i){ artData.push(i); });
          _artRender();
        })
        .catch(function(){
          // 스냅샷 API 실패 → 기존 정적 파일 폴백(현행과 동일 동작)
          loadJSON('data/articles.json', artData, _artRender, 'articles');
        });
    })();
    // 2026-07-22 QA(/editorial 1분 지연) — 기존 loadJSON(renderCb=null) 은 두 가지 문제:
    //  (a) 시드(2371건)가 도착해도 목록 오버레이를 재렌더하지 않음
    //  (b) API STAGE 1(최신 12건)이 _apiSynced 플래그를 먼저 세우면 시드가 통째로 버려져,
    //      전체 동기화가 끝날 때까지 edData 가 12건뿐 → /editorial 이 빈 화면으로 대기.
    // 시드를 'API 아래에' 제목 중복 제거로 병합하고, 오버레이가 열려 있으면 즉시 그린다.
    // (STAGE 2 전체 동기화가 끝나면 어차피 authoritative 데이터로 재정리된다.)
    fetch('data/editorials.json').then(function(r){ return r.json(); }).then(function(data){
      if(!Array.isArray(data) || !data.length) return;
      if(_apiSynced.editorials){
        var seen = {};
        edData.forEach(function(e){ var k=(e.title||'').trim().toLowerCase(); if(k) seen[k]=true; });
        data.forEach(function(e){ var k=(e.title||'').trim().toLowerCase(); if(k && !seen[k]){ seen[k]=true; edData.push(e); } });
      } else {
        edData.length = 0;
        data.forEach(function(e){ edData.push(e); });
      }
      if(typeof _renderEdAllPage === 'function' && typeof edAllBuilt !== 'undefined' && edAllBuilt){
        try { _renderEdAllPage(); } catch(_){}
      }
    }).catch(function(){ console.warn('[PAP] Could not load data/editorials.json, using API sync fallback'); });
  }
  window._papStartCatalogSeeds = startCatalogSeeds;
  function startDetailsLoad(){
    // For edDetails (object, not array):
    fetch('data/editorial-details.json?v=3').then(function(r){return r.json();}).then(function(data){
      Object.keys(data).forEach(function(k){ edDetails[k]=data[k]; });
      if(window._papEdDetailsReady){ window._papEdDetailsReady(); }
      /* Loaded editorial details */
    }).catch(function(e){ console.warn('[PAP] Could not load editorial details'); });
  }

  // Only load JSON if not running from file:// protocol
  if(window.location.protocol !== 'file:'){
    // 딥링크/해시 진입 = 상세 콘텐츠를 즉시 열어야 함 → 지연 없이 로드
    var deepLink = /^\/(editorial|article|film|short)\//.test(window.location.pathname)
      || /#(editorial|article|film|short)/.test(window.location.hash || '');

    // 홈인가 — 언어 프리픽스(/ja 등) 포함. 아래 sync IIFE 의 _isHomePath 와 같은 판정.
    var isHome = (function(){
      try {
        var p = String(window.location.pathname || '/').replace(/\/+$/, '');
        p = p.replace(/^\/(ko|ja|en|fr|it|es|de|ru|zh)(?=\/|$)/, '');
        return p === '' || p === '/index.html';
      } catch(_){ return false; }
    })();
    window._papIsHomePath = isHome;

    if(deepLink){
      startStaticLoads();
      startDetailsLoad();
    } else if(isHome){
      // 홈 — 화면 부품 3종만. 시드 2종은 전체 목록을 열 때(_papStartCatalogSeeds), 상세맵은 안 받는다.
      var kickHome = function(){ setTimeout(startHomeStaticLoads, 800); };
      if(document.readyState === 'complete'){ kickHome(); }
      else { window.addEventListener('load', kickHome); }
    } else {
      var kick = function(){
        // 가벼운 5종(합계 ~2.2MB)은 첫 유휴 시점, 4.5MB 상세맵은 그 뒤에
        setTimeout(startStaticLoads, 800);
        setTimeout(startDetailsLoad, 2000);
      };
      if(document.readyState === 'complete'){ kick(); }
      else { window.addEventListener('load', kick); }
    }
  }
})();
// Fetches films/articles from Supabase API and merges with hardcoded data.
// API data (from admin uploads) is prepended; hardcoded data serves as fallback.
// Works on all pages: index.html, films.html, articles.html, pap-magazine-v5.html
(function(){
  var PAP_API_BASE='';
  (function detectBase(){
    var h=window.location.hostname;
    if(h==='localhost'||h==='127.0.0.1'){
      PAP_API_BASE='http://localhost:3000/api';
    } else if(h.includes('vercel.app')){
      PAP_API_BASE=window.location.origin+'/api';
    } else if(h.includes('pap-magazine.com') || h.includes('papkorea.com')){
      PAP_API_BASE=window.location.origin+'/api';
    } else {
      // Local file:// or unknown host — skip sync
      PAP_API_BASE='';
    }
  })();

  if(!PAP_API_BASE){
    /* No API detected (local file mode). Using hardcoded data only. */
    return;
  }

  /* API sync active */

  // Convert Supabase film record → hardcoded filmAllData format
  function apiFilmToLocal(f){
    return {
      t: f.title||'',
      yt: f.youtube_id||'',
      th: f.thumbnail_url||'',
      d: f.published_date||'',
      cat: Array.isArray(f.categories)? f.categories.join(',') : (f.categories||'Film'),
      tags: Array.isArray(f.tags)? f.tags.join(',') : (f.tags||''),
      cr: Array.isArray(f.credits)? f.credits : [],
      // QA #162 — pass the embedded editorial (when /api/films joined it)
      // through to the overlay renderer so "Related Editorial" can be shown
      // without a second round-trip. Falls back to null when absent.
      rel: f.related_editorial || null,
      // QA #166 — slug for /film/<slug> clean URLs. Mirrors editorial flow.
      slug: f.slug || '',
      _api_id: f.id
    };
  }

  // Convert Supabase article record → hardcoded artData format
  //
  // QA #201 — articles.content was being treated as raw HTML/text in the
  // SPA renderer, but the admin editor (QA #199/#200) actually saves a
  // JSON-encoded block array: [{type:'text', content:'...'}, {type:'image', url:'...', content:'caption'}, ...].
  // When that string hit _renderArticleDetail unparsed, the raw JSON
  // bracket soup was either dumped as HTML (because it has < / > chars
  // in attribute values) or wrapped in a single <p>. Both look broken
  // on the public site. Here we parse once and expose:
  //   - `blocks`: the parsed array when content is valid JSON blocks
  //   - `desc`:   the original string for legacy articles (no blocks)
  // so the renderer can branch cleanly without re-parsing on every paint.
  function apiArticleToLocal(a){
    var rawContent = a.content || '';
    var parsedBlocks = null;
    if(typeof rawContent === 'string' && rawContent.trim().charAt(0) === '['){
      try {
        var maybe = JSON.parse(rawContent);
        if(Array.isArray(maybe)){
          // Coerce each entry to the canonical {type, content, url} shape
          // so the renderer never has to guess. Unknown types become
          // plain text so we never silently swallow content.
          parsedBlocks = maybe.map(function(b){
            if(!b || typeof b !== 'object') return { type:'text', content:String(b||'') };
            var t = b.type || 'text';
            // QA #221 — preserve every field the admin editor wrote.
            // Earlier we only copied content+url, which dropped quote.source
            // and any future block-specific attribute. Spread the original
            // block so unknown fields ride through, then normalise the two
            // well-known string fields.
            var out = Object.assign({}, b);
            out.type = t;
            out.content = typeof b.content === 'string' ? b.content : '';
            out.url = b.url || '';
            return out;
          });
        }
      } catch(_){ parsedBlocks = null; }
    }
    return {
      t: a.title||'',
      sub: a.subtitle||'',
      d: a.published_date||'',
      slug: a.slug||'',
      url: a.custom_url||a.slug||'',
      cat: a.category||'',
      th: a.thumbnail_url||'',
      img: a.hero_image_url||'',
      tags: Array.isArray(a.tags)? a.tags : [],
      cr: Array.isArray(a.credits)? a.credits : [],
      // Keep the raw string for legacy articles whose `content` is HTML
      // or plain text; the renderer falls back to this when `blocks` is null.
      desc: parsedBlocks ? '' : rawContent,
      blocks: parsedBlocks,
      gallery: Array.isArray(a.gallery)? a.gallery : [],
      videos: Array.isArray(a.videos)? a.videos : [],
      _api_id: a.id,
      // 참여 증폭 (2026-07) — 원본 IG 게시물 딥링크 (좋아요·저장·보내기 CTA)
      ig: a.source_instagram_url || '',
      // 2026-12-13 — 웹 전용 기사(인스타 미게시). 홈 최신기사 캐러셀에서만 뺀다.
      // 아티클 목록(/articles)·상세·검색에는 그대로 나온다.
      webOnly: a.web_only === true,
      // 2026-08-08 — SSR 에만 있던 FAQ·MORE ARTICLES 를 SPA 로 (화면 두 벌 통일).
      // 목록 응답에는 faq 가 없으므로 undefined 로 남고, 상세 GET 이 채운다
      // (undefined = 아직 안 물어봄, null = 물어봤는데 없음 — 재요청 방지 구분).
      faq: (a.faq === undefined ? undefined : (Array.isArray(a.faq) ? a.faq : null)),
      faqI18n: a.faq_i18n || undefined,   // 2026-09-10 — 언어별 FAQ (ko/en/번역)
      _more: a.more_articles || undefined,
      // Pass through any i18n fields the API exposes (varies by backend schema)
      //
      // QA(2026-07) #30 — 다국어 전환 시 제목 번역 미적용.
      // 프론트는 ti18n(다국어 맵)만 소비하는데 articles 테이블엔 title_i18n 컬럼이
      // 없고 title_en(영문 단일)만 있다. 게다가 title_en 은 API select 에서도
      // 빠져 있어(지금 추가) 프론트까지 오지도 않았다 → 언어를 바꿔도 대부분의
      // 기사 제목이 한국어로 고정됐다(IG 연동 기사만 정적 JSON 의 ti18n 덕에 번역됨).
      // 이제 title_en 을 ti18n.en 으로 실어 일관된 폴백을 만든다:
      //   한국어 → 원문 제목,  그 외 언어 → 영문 제목(있으면), 없으면 원문.
      // (렌더 폴백: ko → ti18n.ko||원문||en, 그 외 → ti18n[lang]||en||원문 — 2026-07-22 교정)
      ti18n: a.title_i18n || a.titleI18n || a.ti18n
             || (a.title_en && String(a.title_en).trim() ? { en: String(a.title_en).trim() } : null),
      subi18n: a.subtitle_i18n || a.subtitleI18n || a.subi18n || null,
      desci18n: a.content_i18n || a.contentI18n || a.desci18n || (a.content_en && String(a.content_en).trim() ? { en: String(a.content_en).trim() } : null)
    };
  }

  // Merge: API items first, then hardcoded (deduplicated by slug/title).
  // If local JSON has ti18n/subi18n for an API-matched article, enrich the API item
  // with those translations so the UI can render non-Korean titles.
  // authoritative=true 는 "apiItems 가 공개 기사 전량"이라는 뜻이다.
  // 이때 API 에 없는 시드 항목은 목록에서 뺀다 — 자세한 이유는 아래 마지막 블록 참고.
  function mergeData(apiItems, localItems, authoritative){
    var localBySlug={};
    var localByTitle={};
    localItems.forEach(function(item){
      if(item.slug) localBySlug[item.slug]=item;
      var tk=(item.t||'').trim().toLowerCase();
      if(tk) localByTitle[tk]=item;
    });
    var seen={};
    var merged=[];
    apiItems.forEach(function(item){
      var key=(item.t||'').trim().toLowerCase();
      if(!key || seen[key]) return;
      seen[key]=true;
      // Enrich with translations from local JSON when API lacks them
      var localMatch=(item.slug && localBySlug[item.slug]) || localByTitle[key];
      if(localMatch){
        if(!item.ti18n && localMatch.ti18n) item.ti18n=localMatch.ti18n;
        if(!item.subi18n && localMatch.subi18n) item.subi18n=localMatch.subi18n;
        if(!item.desci18n && localMatch.desci18n) item.desci18n=localMatch.desci18n;
      }
      merged.push(item);
    });
    // ── QA 2026-07-21 "아티클 상세 공백 페이지" 근본 원인 ──────────────────
    // 여기서 "API 가 안 돌려준 시드 항목"을 목록에 그대로 밀어넣고 있었다.
    // 그런데 API 가 안 돌려주는 이유는 대개 "그 기사가 공개 상태가 아니다"이다.
    // 결과: 카드는 시드에서 생기고(제목·카테고리·날짜·해시태그 있음),
    // 상세는 DB 를 보는데 공개 본문이 없어 대표이미지·본문만 빈 페이지가 됐다.
    // 실측(2026-07-21): 시드 61건 중 20건이 이 상태 — draft 19 + 본문 없는 published 1.
    //
    // 시드 파일(pap-article-db.json)은 "번역 사전"이지 콘텐츠 소스가 아니다.
    // 위쪽 ti18n 보강은 그대로 두고, 목록 주입만 막는다.
    //
    // 단 authoritative=false(최신 12건만 받은 fast path)에서는 시드를 빼면 안 된다.
    // 그 순간엔 API 결과가 전량이 아니라서, 빼면 목록이 12건으로 쪼그라든다.
    // 전량을 받은 syncArticles 가 authoritative=true 로 정리한다.
    if(!authoritative || !merged.length){
      localItems.forEach(function(item){
        var key=(item.t||'').trim().toLowerCase();
        if(key && !seen[key]){
          seen[key]=true;
          merged.push(item);
        }
      });
    }
    return merged;
  }

  // Fetch all pages of a collection.
  //
  // 2026-08-22 순차 → 병렬. 예전엔 1쪽을 받고 그 응답을 본 뒤에야 2쪽을 요청하는
  // 재귀였다. 실측(홈 · warm cache · 데스크톱): /articles 26쪽 + /editorials 24쪽
  // 을 하나씩 받느라 716ms → 4030ms, 3.3초가 통째로 날아갔다. 왕복이 느린
  // 모바일 필드에서는 이 구간이 LCP 6.0초의 본체다.
  //
  // 이제 1쪽으로 총 쪽수를 안 뒤 나머지를 동시 6개씩 받는다. 요청 "횟수"는
  // 그대로라 Vercel 함수 호출 비용은 동일하고, 대기 시간만 왕복 N번 → N/6번으로
  // 줄어든다. 동시 6개 상한은 이미지·폰트 대역폭을 다 빼앗지 않도록 일부러 둔 것.
  var FETCH_ALL_CONCURRENCY = 6;

  /* ── 전체 카탈로그 쪽 응답을 브라우저 Cache API 에 10분 보관 (2026-10-14) ──
     [실측 10/14, 크롬·서울] 홈/에디토리얼 허브 한 번 열 때 /api/articles 32회 4.0MB
     + /api/editorials 24회 2.2MB = 6.6MB. 서버 Cache-Control 이 max-age=0 이라
     (엣지는 s-maxage=300 으로 받아치지만) 브라우저는 매 방문 전량을 다시 받았다.
     전체 카탈로그는 목록·검색용이지 "최신 12건"(STAGE 1, 별도 fetch, 캐시 안 함)이 아니다.
     10분 안 재방문·페이지 이동은 전송량 0. 실패(프라이빗 모드, 용량)는 전부 네트워크로 폴백.
     TTL 지난 항목은 읽을 때 버리고, 쓸 때 오래된 키(TTL×6)를 치운다. */
  var CATALOG_CACHE = 'pap-catalog-v1';
  var CATALOG_TTL_MS = 10 * 60 * 1000;
  function _catalogJson(url){
    var net = function(){ return fetch(url).then(function(r){ return r.json(); }); };
    if (typeof caches === 'undefined' || !caches || !caches.open) return net();
    return caches.open(CATALOG_CACHE).then(function(c){
      return c.match(url).then(function(hit){
        var at = hit && Number(hit.headers.get('x-pap-cached-at') || 0);
        if (hit && at && (Date.now() - at) < CATALOG_TTL_MS) return hit.json();
        return fetch(url).then(function(r){
          if (!r || !r.ok || typeof r.clone !== 'function') return r.json();
          return r.clone().text().then(function(body){
            try {
              var h = new Headers({ 'content-type': 'application/json', 'x-pap-cached-at': String(Date.now()) });
              c.put(url, new Response(body, { headers: h })).catch(function(){});
              _catalogPrune(c);
            } catch (_) {}
            return JSON.parse(body);
          });
        });
      });
    }).catch(net);
  }
  var _pruned = false;
  function _catalogPrune(c){
    if (_pruned) return; _pruned = true;
    try {
      c.keys().then(function(reqs){
        reqs.forEach(function(req){
          c.match(req).then(function(res){
            var at = res && Number(res.headers.get('x-pap-cached-at') || 0);
            if (!at || (Date.now() - at) > CATALOG_TTL_MS * 6) c.delete(req).catch(function(){});
          }).catch(function(){});
        });
      }).catch(function(){});
    } catch (_) {}
  }

  /* ── 메인 스레드를 놓아주며 처리한다 (2026-08-22) ──────────────────────
     [측정] 라이브·데스크톱·warm cache·크롬 탭 포그라운드:
         홈       롱태스크 1개 969ms   · TBT 979ms
         기사     롱태스크 1개 1,765ms · TBT 1,862ms · FCP 6,876ms
     PSI 랩(에뮬레이션 Moto G Power · 느린 4G)은 **전 항목 Error!** —
     "페이지 응답이 중지되었기 때문에 URL 을 안정적으로 로드하지 못했습니다".
     4배 느린 CPU 면 저 블록이 4~7초다. 크롬이 페이지를 '멈춤'으로 보고
     라이트하우스가 측정을 포기한다. 즉 지금 우리는 랩 계기가 아예 없다.

     [왜 하나의 태스크로 뭉쳤나] 08-22 에 fetchAll 을 순차→병렬로 바꿨다.
     대기 시간은 3,315ms → 891ms 로 줄었지만(성공), 6개가 거의 동시에
     응답하니 각 응답의 .then(마이크로태스크)이 **한 태스크 안에서 연달아
     드레인**된다. 5,000건 변환이 통째로 한 덩어리가 된 것이다.
     즉 네트워크 대기를 줄인 대가로 블로킹을 한곳에 모았다.

     [고침] 두 겹.
       ① 각 쪽의 변환을 setTimeout(0) 으로 **자기 태스크**에 넣는다
          (마이크로태스크 연쇄를 끊는다).
       ② 그 안에서도 ~16ms 마다 양보한다(_sliceWork) — 한 쪽이 100건이라
          보통 한 조각에 끝나지만, 항목이 무거워져도 블록이 안 생긴다.
     결과적으로 총 CPU 시간은 같고, 잘게 쪼개져 프레임 사이에 들어간다. */
  var SLICE_MS = 16;
  function _nowMs(){
    return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
  }
  /* requestAnimationFrame 은 백그라운드 탭에서 아예 안 돌아 동기화가 멈춘다.
     setTimeout 은 백그라운드에서 느려질 뿐 계속 진행한다 — 그쪽이 안전하다. */
  function _sliceWork(items, perItem, done){
    var i = 0, n = items.length;
    if (!n){ if (done) done(); return; }
    (function step(){
      var t0 = _nowMs();
      while (i < n){
        perItem(items[i], i);
        i++;
        if (_nowMs() - t0 >= SLICE_MS) break;
      }
      if (i < n) setTimeout(step, 0);
      else if (done) done();
    })();
  }

  // Fetch all pages of a collection.
  //
  // 2026-08-22 순차 → 병렬. 예전엔 1쪽을 받고 그 응답을 본 뒤에야 2쪽을 요청하는
  // 재귀였다. 실측(홈 · warm cache · 데스크톱): /articles 26쪽 + /editorials 24쪽
  // 을 하나씩 받느라 716ms → 4030ms, 3.3초가 통째로 날아갔다.
  // 병렬로 바꾼 뒤 실측 185ms → 1076ms (891ms) — 3.7배.
  // 요청 "횟수"는 그대로라 Vercel 함수 호출 비용은 동일하다.
  // 동시 6개 상한은 이미지·폰트 대역폭을 다 빼앗지 않도록 일부러 둔 것.
  /* extraQuery (2026-09-22) — '&public=1' 같은 꼬리표. 에디토리얼 전량 동기화가
     이걸 안 붙여서 서버가 관리자용 굵은 컬럼(instagram_caption·seo_*·description_it·
     related_films 조인)까지 실어 보냈다. STAGE 1 은 이미 public=1 을 쓴다. */
  function fetchAll(endpoint, converter, callback, extraQuery){
    var limit = 100;
    var extra = extraQuery ? String(extraQuery) : '';
    function pageUrl(p){
      return PAP_API_BASE + endpoint + '?status=published&limit=' + limit + '&page=' + p + extra;
    }
    function flatten(buckets){
      // 여기 담기는 건 이미 변환이 끝난 배열이다 (변환은 absorb 에서 쪼개 했다).
      var all = [];
      for (var i = 0; i < buckets.length; i++){
        var b = buckets[i];
        if (!b) continue;
        for (var j = 0; j < b.length; j++) all.push(b[j]);
      }
      return all;
    }
    /* 한 쪽의 원본 배열을 "별도 태스크에서, 조각내어" 변환해 버킷에 넣는다. */
    function absorb(buckets, pageNo, raw, after){
      setTimeout(function(){
        var out = [];
        _sliceWork(raw, function(item){ out.push(converter(item)); }, function(){
          buckets[pageNo - 1] = out;
          after();
        });
      }, 0);
    }

    _catalogJson(pageUrl(1))
      .then(function(res){
        var first = (res && res.data) || [];
        if (!first.length){ callback([]); return; }
        var pages = (res.pagination && res.pagination.pages) || 1;
        var buckets = new Array(pages);

        var next = 2;      // 다음에 요청할 쪽
        var running = 0;   // 진행 중인 요청 수
        var settled = 0;   // 끝난 요청 수 (2쪽부터 셈)
        var doneCalled = false;
        function finish(){
          if (doneCalled) return;
          doneCalled = true;
          callback(flatten(buckets));
        }
        function pump(){
          while (running < FETCH_ALL_CONCURRENCY && next <= pages){
            var p = next;
            next++;
            running++;
            (function(pageNo){
              _catalogJson(pageUrl(pageNo))
                .then(function(res2){
                  return new Promise(function(resolve){
                    absorb(buckets, pageNo, (res2 && res2.data) || [], resolve);
                  });
                })
                .catch(function(err){
                  // 한 쪽이 실패해도 나머지는 살린다 (순차판은 거기서 멈췄다)
                  console.warn('[PAP Sync] page fetch error:', endpoint, pageNo, err);
                  buckets[pageNo - 1] = [];
                })
                .then(function(){
                  running--;
                  settled++;
                  if (settled >= pages - 1) finish();
                  else pump();
                });
            })(p);
          }
        }

        absorb(buckets, 1, first, function(){
          if (pages <= 1){ finish(); return; }
          pump();
        });
      })
      .catch(function(err){
        console.warn('[PAP Sync] Fetch error:', endpoint, err);
        callback([]);
      });
  }

  // Sync films
  function syncFilms(){
    if(typeof filmAllData==='undefined') return;
    fetchAll('/films',apiFilmToLocal,function(apiFilms){
      /* 2026-08-22 — 조각 처리. 렌더는 채우기가 끝난 뒤에만. */
      if(apiFilms.length>0){
        var merged=mergeData(apiFilms, filmAllData);
        // Replace filmAllData in-place (preserve reference)
        filmAllData.length=0;
        _sliceWork(merged, function(f){ filmAllData.push(f); }, function(){
          window._apiSynced.films = true; // 이후 늦게 도착하는 정적 films.json 이 덮어쓰지 못하게
          _afterFilmsFilled();
        });
      } else {
        /* Using hardcoded films only */
        _afterFilmsFilled();
      }
    });
  }

  /* syncFilms 의 후처리 — filmAllData 가 완전히 채워진 뒤에만 부른다. */
  function _afterFilmsFilled(){
    // Re-render film cards if the page has a renderCards function (/films)
    if(typeof window._papFilmRenderCards==='function'){
      window._papFilmRenderCards();
    }
    // FIX(2026-07-10): 홈 메인 필름 플레이어 시작 — 정적 films.json 경로에만
    // 있던 호출이라 API 동기화가 먼저 끝나면 재생이 시작되지 않았다.
    if(typeof window._papFilmAutoPlay==='function'){
      window._papFilmAutoPlay();
    }
  }

  // FAST PATH (2026-07-11): 홈 '최신기사' 갱신 지연 해소.
  // 기존엔 정적 4월 스냅샷이 먼저 깔리고, syncArticles가 유휴 시점에
  // 전체(451편·5페이지)를 다 받은 뒤에야 새 기사를 앞에 붙여서 갭이 컸다.
  // 여기서 최신 12편만 즉시 받아 홈 캐러셀에 프리펜드 → 새 기사가 바로 뜬다.
  // 전체 동기화(검색·전체목록용)는 기존대로 백그라운드에서 이어진다.
  function syncArticlesFast(){
    if(typeof artData==='undefined') return;
    /* 2026-12-13 — 홈에서는 웹 전용 기사를 서버에서 빼고 최신 12편을 받는다.
       클라이언트에서만 거르면 최신 12편이 모두 웹 전용일 때 홈 최신기사가 멈춘다.
       홈이 아닌 화면(목록)은 종전 그대로 전부 받는다. */
    var _woQ = _isHomePath() ? '&exclude_web_only=1' : '';
    fetch(PAP_API_BASE + '/articles?status=published&limit=12&page=1' + _woQ)
      .then(function(r){ return r.ok ? r.json() : null; })
      .then(function(res){
        if(!res || !Array.isArray(res.data) || !res.data.length) return;
        var quick = res.data.map(apiArticleToLocal);
        // 2026-07-12 — 목록 페이지(/articles)도 최신이 즉시 뜨도록 quick을 artData에
        // 병합 후 재렌더. 기존엔 홈 캐러셀만 갱신하고 artData 미병합이라, 목록은 전체
        // syncArticles(수 페이지, ~10초)가 끝나야 최신이 떠 '최근 기사 안 뜸'으로 보였다.
        // mergeData는 제목 기준 dedup이라 이후 전체 동기화와 충돌 없음.
        try {
          var _merged = mergeData(quick, artData);
          artData.length = 0;
          _merged.forEach(function(a){ artData.push(a); });
          window._apiSynced.articles = true; // 늦게 도착하는 정적 스냅샷이 덮어쓰지 못하게
        } catch(e){ /* non-fatal */ }
        try { _renderHomeFashionArticles(quick); } catch(e){ /* non-fatal */ }
        if(typeof window._papArticleRenderCards==='function'){
          try { window._papArticleRenderCards(); } catch(_){}
        }
        if(window.papReveal && typeof window.papReveal.refresh === 'function'){
          try { window.papReveal.refresh(); } catch(_){}
        }
      })
      .catch(function(){ /* 실패 시 전체 syncArticles가 백업 */ });
  }

  // Sync articles
  function syncArticles(){
    if(typeof artData==='undefined'){ _catalogPartDone('articles'); return; }
    fetchAll('/articles',apiArticleToLocal,function(apiArticles){
      /* 2026-08-22 — 채우기를 조각내면 "다 채워진 뒤"가 비동기가 된다.
         렌더는 반드시 그 뒤에 와야 한다(안 그러면 빈 목록을 그린다). */
      if(apiArticles.length>0){
        // 전량 동기화이므로 authoritative — API 에 없는 시드는 여기서 정리된다
        var merged=mergeData(apiArticles, artData, true);
        artData.length=0;
        _sliceWork(merged, function(a){ artData.push(a); }, function(){
          window._apiSynced.articles = true; // 늦게 도착하는 정적 articles.json 이 덮어쓰지 못하게
          _afterArticlesFilled(apiArticles);
        });
      } else {
        /* Using hardcoded articles only */
        _afterArticlesFilled(apiArticles);
      }
    });
  }

  /* syncArticles 의 후처리 — artData 가 완전히 채워진 뒤에만 부른다. */
  function _afterArticlesFilled(apiArticles){
    {
      _catalogPartDone('articles');
      // Re-render article cards if available (/articles)
      if(typeof window._papArticleRenderCards==='function'){
        window._papArticleRenderCards();
      }
      /* 2026-09-22 — 홈에서는 전량 동기화가 '전체 기사' 목록을 여는 순간에야 돈다.
         그 목록이 이미 열려 있으면(최신 12건만 그려진 채) 전량이 도착했을 때 다시 그린다. */
      try {
        var _artAll = document.getElementById('artAllOverlay');
        if(_artAll && _artAll.classList.contains('active') && typeof window._papArtAllRefresh === 'function'){
          window._papArtAllRefresh();
        }
      } catch(_){}
      // QA #226 — also surface newly-published articles on the home-page
      // "최신기사" carousel. The carousel HTML is a long list of static
      // cards (kept around so the page paints instantly with no JS), so
      // the API result is used to PREPEND any rows whose slug isn't
      // already on screen. This lets newly-published news show up at
      // the front without requiring a manual edit to index.html.
      try { _renderHomeFashionArticles(apiArticles); } catch(e){ /* non-fatal */ }
      // QA #238 — refresh scroll-reveal so the freshly prepended fashion
      // cards animate in like the static ones do.
      if(window.papReveal && typeof window.papReveal.refresh === 'function'){
        try { window.papReveal.refresh(); } catch(_){}
      }
    }
  }

  // QA #226 — prepend home-carousel cards for any article whose slug
  // isn't already a static card. We only consider the newest N posts
  // and intentionally avoid touching the existing static markup so the
  // first paint stays as-is (no flash, no reorder). The card markup
  // mirrors the static cards in index.html so the same CSS + click
  // handler (openArticleFromCard) keeps working.
  /* ── 2026-10-31 홈 캐러셀: 끝에 닿으면 이어 붙인다 ──────────────────────
     증상(도메니코): "홈에서 기사를 넘기면서 보다보면 일부 기사만 뜬다."
     실측: 캐러셀은 index.html 정적 카드 42장(2026-03-02 에서 멈춤) + API 최신 100편뿐.
     발행 3,250편 중 그 사이 1,628편이 홈에서 아예 보이지 않았다.
     상한을 푸는 것은 답이 아니다 — 2026-08-22 실측에서 2,424장을 그리자 캐러셀이
     페이지 DOM 의 74%, 롱태스크 713ms 였다. 가로로 2,424장을 넘기는 사람은 없다.
     그래서 '첫 100장 + 넘기는 만큼' 으로 바꾼다. 첫 페인트 비용은 그대로 0. */
  function _escCard(v){
    return String(v == null ? '' : v)
      .replace(/&/g,'&amp;').replace(/"/g,'&quot;')
      .replace(/'/g,'&#39;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  }
  /* 카드 한 장. 첫 배치와 이어붙이기가 같은 모양을 쓰도록 한 곳에 둔다. */
  function _makeFashionCard(a, eager){
    var card = document.createElement('a');
    card.className = 'fashion-card';
    card.setAttribute('data-dyn', '1');
    var slugAttr = a.slug || '';
    if(slugAttr){
      card.setAttribute('data-slug', slugAttr);
      card.setAttribute('href', '/article/' + encodeURIComponent(slugAttr));
    } else {
      card.setAttribute('href', '#');
    }
    card.setAttribute('onclick', 'event.preventDefault();openArticleFromCard(this)');
    var img = a.th || a.img || '';
    var meta = papFmtMeta(a.cat || '', a.d || a.published_date || '');
    var _lt = (typeof _papLocTitle==='function' && a.ti18n) ? (_papLocTitle(a)||a.t||'') : (a.t||'');
    var _enT = (a.ti18n && a.ti18n.en) ? a.ti18n.en : '';
    if(a.t) card.setAttribute('data-title-ko', a.t);
    if(_enT) card.setAttribute('data-title-en', _enT);
    card.innerHTML =
      '<div class="fashion-card-img"><img loading="' + (eager ? 'eager' : 'lazy') + '" decoding="async"' +
        (eager ? ' fetchpriority="high"' : '') + ' src="' + _escCard(img) + '" alt="' + _escCard(_lt) + '"></div>' +
      '<div class="fashion-card-info">' +
        '<div class="fashion-card-cat">' + _escCard(meta) + '</div>' +
        '<div class="fashion-card-title">' + _escCard(_lt) + '</div>' +
      '</div>';
    return card;
  }
  var HOME_CAROUSEL_MORE = 100;   // 끝에 닿을 때마다 이어 붙이는 장수
  var _homeMoreBusy = false;
  /* 지금 트랙에 붙어 있는 것 — slug 와 제목 둘 다로 본다(정적 카드엔 slug 가 없을 수 있다). */
  function _homeCarouselHave(track){
    var have = {};
    var cards = track.querySelectorAll('.fashion-card');
    for(var i = 0; i < cards.length; i++){
      var sg = cards[i].getAttribute('data-slug');
      if(sg) have[sg] = 1;
      var tEl = cards[i].querySelector('.fashion-card-title');
      var tt = tEl ? String(tEl.textContent || '').trim() : '';
      if(tt) have['t:' + tt] = 1;
    }
    return have;
  }
  function _homeCarouselMore(track){
    if(_homeMoreBusy) return 0;
    var all = (typeof artData !== 'undefined' && Array.isArray(artData)) ? artData : [];
    if(!all.length) return 0;          // 전량 카탈로그가 아직 안 왔다 — 다음 스크롤에 다시 온다
    _homeMoreBusy = true;
    var have = _homeCarouselHave(track);
    var added = 0;
    for(var i = 0; i < all.length && added < HOME_CAROUSEL_MORE; i++){
      var a = all[i];
      if(!a || a.webOnly) continue;   // 2026-12-13 — 웹 전용 기사는 홈 캐러셀에 안 붙인다
      var t = (a.t || '').trim();
      if(!t) continue;
      if((a.slug && have[a.slug]) || have['t:' + t]) continue;
      track.appendChild(_makeFashionCard(a, false));
      added++;
    }
    _homeMoreBusy = false;
    return added;
  }
  function _wireHomeCarouselMore(track){
    if(track.getAttribute('data-more-wired') === '1') return;
    track.setAttribute('data-more-wired', '1');
    track.addEventListener('scroll', function(){
      /* 오른쪽 끝 600px 안에 들어왔을 때만. 왼쪽으로 되돌아올 땐 아무 일도 없다. */
      if(track.scrollLeft + track.clientWidth < track.scrollWidth - 600) return;
      /* 홈은 이 순간까지 전량 요청이 0건이다(2026-09-22 결정). 여기서 연다. */
      try { if(typeof window.papEnsureFullCatalog === 'function') window.papEnsureFullCatalog(); } catch(_){}
      _homeCarouselMore(track);
    }, { passive: true });
  }

  function _renderHomeFashionArticles(apiArticles){
    var track = document.getElementById('fashionTrack');
    if(!track || !Array.isArray(apiArticles) || !apiArticles.length) return;
    // 버그수정 2026-07-16 — "홈 최신기사가 옛 기사에서 멈춤" (이중 prepend 순서 버그).
    // 이 함수는 syncArticlesFast(최신 12)와 syncArticles(전체)가 각각 호출하는데,
    // 기존엔 이미 화면에 있는 카드(JS 생성분 포함)를 전부 dedup 으로 건너뛰고
    // 나머지만 맨 앞에 prepend 했다. 그래서 fast 가 먼저 붙인 "진짜 최신 12장" 위로
    // 뒤늦은 전체 동기화가 그보다 오래된 중간 시기 기사를 얹어, 최신 기사가
    // 캐러셀 400번대 위치로 밀렸다(실측: 첫 카드가 07-14 안티뱅크시).
    // 수정: JS 생성 카드에 data-dyn 마킹을 하고, dedup(건너뛰기)은 정적 HTML 카드에만
    // 적용한다. 기존 dyn 카드는 candidates 에 다시 포함시키되 DOM 요소를 재사용해
    // (insertBefore 는 이동) 항상 apiArticles(published_date DESC) 순서로 재정렬한다.
    // 정적 마크업은 기존처럼 건드리지 않는다(첫 페인트 무변화).
    var existingSlugs = {};
    var existingTitles = {};
    var dynBySlug = {};
    var dynByTitle = {};
    var cards = track.querySelectorAll('.fashion-card');
    for(var ci = 0; ci < cards.length; ci++){
      var c = cards[ci];
      var isDyn = c.getAttribute('data-dyn') === '1';
      var s = c.getAttribute('data-slug');
      var tEl = c.querySelector('.fashion-card-title');
      var tt = tEl ? String(tEl.textContent || '').trim() : '';
      if(isDyn){
        if(s) dynBySlug[s] = c;
        if(tt) dynByTitle[tt] = c;
      } else {
        if(s) existingSlugs[s] = 1;
        if(tt) existingTitles[tt] = 1;
      }
    }
    // 2026-07-21 QA(표기 재발) — 자체 월 이름표/_fmt 제거.
    // 발행일 표기는 pap-utils.js 의 papFmtMeta 하나만 쓴다.
    function _esc(s){
      return String(s == null ? '' : s)
        .replace(/&/g,'&amp;').replace(/"/g,'&quot;')
        .replace(/'/g,'&#39;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
    }
    // QA #344 — 이전에는 slice(0,8)로 최신 8개만 prepend했는데, 그러면 API에는
    // 있고 정적 HTML에는 없는 "중간 시기" 아티클들이 홈 최신기사 캐로셀에
    // 영원히 노출되지 않는 문제가 있었다. 그래서 상한을 아예 없앴다.
    //
    // ── 2026-08-22: 상한을 없앤 대가를 실측했다 ─────────────────────────
    // 라이브 홈(데스크톱·warm·포그라운드):
    //     #fashionTrack 카드 2,424장 · <img> 2,424개
    //     그 안의 DOM 노드 14,544 = 페이지 전체 19,558 의 **74%**
    //     롱태스크 713ms (@993ms) · TBT 726ms
    // 가로 캐러셀은 한 번에 4~6장을 보여준다. 2,424장을 옆으로 넘기는
    // 사람은 없다. 아무도 안 보는 카드를 그리느라 메인 스레드가 멈춘다.
    //
    // 상한을 되살리되 8이 아니라 100 으로 둔다.
    //  · 8 은 QA #344 가 지적한 그 문제(중간 시기 누락)를 되살린다
    //  · 100 이면 정적 스냅샷(현재 42장·최신 2026-03-02) 위로 최근 몇 달이
    //    통째로 덮인다. 가로로 100장을 넘기는 사용자는 없다
    //  · 노드는 14,544 → 약 600 (96% 감소)
    //
    // 전체 목록은 캐러셀의 일이 아니다 — /articles 그리드와 사이트맵이 한다.
    // ⚠ 근본 원인은 index.html 정적 카드가 2026-03-02 에서 멈춰 있고
    //    그보다 새 기사가 919편이라는 것이다. 스냅샷 갱신은 별건으로 남긴다.
    var HOME_CAROUSEL_MAX = 100;
    var candidates = apiArticles.filter(function(a){
      if(!a) return false;
      if(a.webOnly) return false;   // 2026-12-13 — 웹 전용 기사는 홈 캐러셀 제외(목록·상세는 노출)
      var title = (a.t || '').trim();
      var slug = a.slug || '';
      if(slug && existingSlugs[slug]) return false;
      if(title && existingTitles[title]) return false;
      return !!(title);
    }).slice(0, HOME_CAROUSEL_MAX);   // apiArticles 는 published_date DESC — 앞이 최신
    // Reverse so insertBefore(track.firstChild) yields newest-first order.
    // QA #344 — 첫 화면에 노출되는 카드 3장은 loading="eager" + fetchpriority="high"
    // 로 명시해서 lazy-load 지연으로 인한 '뒤늦게 로드' 체감을 줄인다.
    // (candidates가 reverse된 상태이므로 원래 배열 기준 앞 3개 = reverse의 뒤 3개)
    var _n = candidates.length;
    var _eagerCutoff = Math.max(0, _n - 3); // 이 인덱스 이상은 eager
    candidates.reverse().forEach(function(a, idx){
      // reverse 이후 idx가 클수록 원래 배열의 앞쪽(=최신). 상위 3장은 eager.
      var isTop = idx >= _eagerCutoff;
      // 버그수정 2026-07-16 — 이미 JS 로 생성돼 화면에 있는 dyn 카드는 새로 만들지
      // 않고 기존 요소를 맨 앞으로 이동(insertBefore 는 move)시켜 재정렬만 한다.
      // 이미지 재로드 없이 순서가 항상 apiArticles(최신순)를 따르게 된다.
      var _title = (a.t || '').trim();
      var existingDyn = (a.slug && dynBySlug[a.slug]) || (_title && dynByTitle[_title]) || null;
      if(existingDyn){
        track.insertBefore(existingDyn, track.firstChild);
        return;
      }
      /* 2026-10-31 — 카드 만들기는 _makeFashionCard 하나로 모았다.
         이어붙이기(끝에 닿았을 때)와 모양이 갈리지 않게 하려는 것. */
      var card = _makeFashionCard(a, isTop);
      track.insertBefore(card, track.firstChild);
    });
    // QA #344 — 위 prepend가 끝난 뒤, 정적 HTML의 첫 3장도 eager로 강제 승격.
    // (사용자 최초 뷰포트에 들어가는 카드가 항상 즉시 로드되도록 안전 장치)
    try {
      var _allCards = track.querySelectorAll('.fashion-card img');
      for(var i = 0; i < Math.min(3, _allCards.length); i++){
        _allCards[i].setAttribute('loading', 'eager');
        _allCards[i].setAttribute('fetchpriority', 'high');
        _allCards[i].setAttribute('decoding', 'async');
      }
    } catch(_){}
    /* 2026-10-31 — 첫 배치가 붙었으면 2026-03-02 에서 멈춘 정적 카드를 걷는다.
       날짜 순서가 '최신 100편 → 7개월 전' 으로 끊기던 자리가 여기다.
       정적 카드는 JS 없는 첫 페인트용 폴백이지 목록이 아니다 — 크롤러에는 그대로 남는다.
       API 가 아무것도 주지 못한 장애 상황에서는 걷지 않는다(빈 캐러셀보다 낫다). */
    try {
      if(track.querySelector('.fashion-card[data-dyn="1"]')){
        var _stale = track.querySelectorAll('.fashion-card:not([data-dyn="1"])');
        for(var _si = 0; _si < _stale.length; _si++){
          if(_stale[_si].parentNode) _stale[_si].parentNode.removeChild(_stale[_si]);
        }
      }
    } catch(_){}
    _wireHomeCarouselMore(track);
  }

  // Convert Supabase editorial record → hardcoded edData format.
  // editorials.json uses long keys (title/img/date/url/tags) instead of
  // the short keys films/articles use (t/th/d). We keep the same long
  // keys so card-render code can stay one path.
  function apiEditorialToLocal(e){
    var slug = e.slug || '';
    // TWO independent slots from the admin (썸네일 ≠ 커버):
    //   thumbnail  → small home-grid CARD image (img)
    //   cover_image → big editorial-detail TOP image (hero)
    // Each falls back to the other when one is missing so older posts
    // that only filled one slot still render in both places.
    var thumb = e.thumbnail   || e.cover_image || e.thumbnail_url || '';
    var hero  = e.cover_image || e.thumbnail   || e.thumbnail_url || '';
    return {
      title: e.title || '',
      img:   thumb,
      hero:  hero,
      date:  e.published_date || e.created_at || '',
      url:   slug ? ('/'+slug+'/') : ('/editorial/'+(e.id||'')),
      // QA #166 — slug for clean URL routing (/editorial/<slug>).
      // edDetails consumer reads this when building pushState so the
      // in-app navigation matches the SSR endpoint served on direct hits.
      slug:  slug,
      tags:  Array.isArray(e.tags) ? e.tags : (typeof e.tags==='string' ? e.tags.split(',').map(function(t){return t.trim();}).filter(Boolean) : []),
      // 참여 증폭 2.0 (2026-07) — 원본 IG 게시물 permalink.
      ig:    e.source_instagram_url || '',
      _api_id: e.id,
      // Carry the rest through so editorial-detail rendering can lift
      // credits / fashion / gallery off the same record without a
      // second fetch.
      // `issue` is the admin's "발행호" subtitle (e.g. "APR. 2026 ISSUE",
      // or "3월호" — year-less inputs get normalized downstream).
      issue:    e.issue || '',
      credits:  Array.isArray(e.credits) ? e.credits : e.credits || [],
      fashion:  e.fashion || null,
      gallery:  Array.isArray(e.gallery) ? e.gallery : [],
      // 2026-08-21 — 열람 게이트. 공개 목록은 이미지 세트를 싣지 않고
      // '몇 장인지 / 어느 등급이 필요한지'만 준다. 광고를 띄울지 말지를
      // 여기서 판단해야 '광고 보고 → 잠금화면' 이라는 최악의 동선을 피한다.
      requiredTier: e.required_tier || '',
      galleryCount: Number(e.gallery_count || 0),
      // QA #192 — keep KR field for backward compat + ship EN separately
      // so anything downstream that wants language switching can read it.
      description: e.description || '',
      description_en: e.description_en || '',
      // QA #163 — films pointing at this editorial via the
      // related_editorial_id FK. /api/editorials embeds them under
      // related_films; pass through unmodified so the detail overlay
      // can render a "Related Films" card section.
      related_films: Array.isArray(e.related_films) ? e.related_films : [],
      // 2026-07-28 — 관리자가 인스타 편집 모달에서 조정한 로고/프레이밍 설정.
      // 회원 다운로드(_papDownloadLogoZip)가 관리자 ZIP 과 같은 결과를 내려면
      // 이 값이 상세 화면까지 흘러야 한다. 없으면 null → 기존 기본값 합성.
      insta_logo_settings: (e.insta_logo_settings && typeof e.insta_logo_settings === 'object')
        ? e.insta_logo_settings : null,
    };
  }

  // edData merger — keys differ from films/articles ('title' instead of
  // 't'), so reuse the same dedupe logic but read the editorial-shaped
  // key directly. API items win when titles collide so admin updates
  // override the static JSON snapshot.
  function mergeEditorials(apiItems, localItems){
    var seen = {};
    var merged = [];
    apiItems.forEach(function(item){
      var key = (item.title || '').trim().toLowerCase();
      if(!key || seen[key]) return;
      seen[key] = true;
      merged.push(item);
    });
    localItems.forEach(function(item){
      var key = (item.title || '').trim().toLowerCase();
      if(key && !seen[key]){
        seen[key] = true;
        merged.push(item);
      }
    });
    return merged;
  }

  // Feed edDetails (the per-editorial detail map keyed by title) with
  // the API record. The map is also seeded by editorial-details.json
  // (a curated snapshot baked at deploy time) — when a key lives in
  // both places the API record WINS, because the admin edits land in
  // the DB and we want those changes visible immediately. We still
  // borrow `issue` from the curated entry as a fallback when the API
  // didn't store one.
  // Issue-label normalizer — collapses every input variant
  // (Korean "4월호", English "APR. ISSUE", numeric dates, etc.) into the
  // unified quarterly volume label "VOL.<n> ISSUE".
  //
  // Quarter-to-volume mapping (anchor: 2026 Q2 = Vol 30):
  //   Q1 = Jan / Feb / Mar
  //   Q2 = Apr / May / Jun
  //   Q3 = Jul / Aug / Sep
  //   Q4 = Oct / Nov / Dec
  //   vol = year*4 + quarter - 8076
  //   →  2026 Q2 (Apr-Jun) = Vol 30
  //   →  2026 Q1 (Jan-Mar) = Vol 29
  //   →  2025 Q4 (Oct-Dec) = Vol 28
  //   →  2025 Q3 (Jul-Sep) = Vol 27
  //   →  2025 Q2 (Apr-Jun) = Vol 26 …
  //
  // Examples:
  //   "4월호"           + 2026 → "VOL.31 ISSUE"
  //   "2026년 4월호"           → "VOL.31 ISSUE"
  //   "MAR. ISSUE"      + 2026 → "VOL.29 ISSUE"
  //   "APR."            + 2026 → "VOL.31 ISSUE"
  //   "APR. 2026 ISSUE"        → "VOL.31 ISSUE"   (re-normalized)
  //   "VOL.31 ISSUE"           → "VOL.31 ISSUE"   (early-return)
  //   "2026-04-15" date         → "VOL.31 ISSUE"
  function _normalizeIssueLabel(raw, dateSource){
    var monthAbbrevs = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];
    var monthFullEn = ['JANUARY','FEBRUARY','MARCH','APRIL','MAY','JUNE','JULY','AUGUST','SEPTEMBER','OCTOBER','NOVEMBER','DECEMBER'];
    var s = (raw == null) ? '' : String(raw).trim();

    // Already vol-formatted? Keep the editor's exact wording. Matches
    // "VOL.31", "Vol. 30", "VOL 30 ISSUE" etc.
    if(/\bVOL\.?\s*\d+/i.test(s)) return s;

    var year = '';
    var monthIdx = -1; // 0..11

    if(s){
      // 1) 4-digit year
      var ym = s.match(/\b(19|20)\d{2}\b/);
      if(ym) year = ym[0];

      // 2) Korean "<n>월" — strongest signal in Korean labels
      var km = s.match(/(\d{1,2})\s*월/);
      if(km){
        var k = parseInt(km[1], 10);
        if(k >= 1 && k <= 12) monthIdx = k - 1;
      }

      // 3) English abbreviation / full name (case-insensitive)
      if(monthIdx === -1){
        for(var i = 0; i < 12; i++){
          var reAbbr = new RegExp('\\b' + monthAbbrevs[i] + '\\.?', 'i');
          var reFull = new RegExp('\\b' + monthFullEn[i] + '\\b', 'i');
          if(reFull.test(s) || reAbbr.test(s)){ monthIdx = i; break; }
        }
      }

      // 4) Numeric date prefix like "2026-04-15" / "2026/4/15"
      if(monthIdx === -1){
        var dm = s.match(/(\d{4})[\-\/\.](\d{1,2})/);
        if(dm){
          if(!year) year = dm[1];
          var n = parseInt(dm[2], 10);
          if(n >= 1 && n <= 12) monthIdx = n - 1;
        }
      }
    }

    // Year/month fallback from dateSource
    if(!year || monthIdx === -1){
      if(dateSource){
        var d = new Date(dateSource);
        if(!isNaN(d.getTime())){
          if(!year) year = String(d.getFullYear());
          if(monthIdx === -1) monthIdx = d.getMonth();
        }
      }
    }
    // Last resort: today
    if(!year || monthIdx === -1){
      var today = new Date();
      if(!year) year = String(today.getFullYear());
      if(monthIdx === -1) monthIdx = today.getMonth();
    }

    if(monthIdx >= 0 && monthIdx < 12 && year){
      var y = parseInt(year, 10);
      var quarter = Math.ceil((monthIdx + 1) / 3); // 1..4
      var vol = y * 4 + quarter - 8076;
      return 'VOL.' + vol + ' ISSUE';
    }

    // Truly unparseable — return original so the field isn't blank.
    return s;
  }

  function _populateEdDetailsFromApi(apiEd){
    if(typeof edDetails === 'undefined') return;
    var key = apiEd.title;
    if(!key) return;
    var existing = edDetails[key] || {};
    edDetails[key] = {
      // DB UUID — needed by /api/editorials/:id/view tracking. Static-JSON
      // snapshot entries don't have this; tracker skips them on open.
      id:     apiEd._api_id || existing.id || '',
      // QA #166 — slug for clean URL routing. _openEditorialInner reads
      // this when building the pushState URL (/editorial/<slug>).
      // Static-snapshot entries lack a slug; the consumer falls back to
      // a title-derived slug for those.
      slug:   apiEd.slug || existing.slug || '',
      // 참여 증폭 2.0 — 원본 IG 게시물 permalink (detail 렌더러가 임베드).
      ig:     apiEd.ig || existing.ig || '',
      // 2026-07-28 — 인스타 합성 로고/프레이밍 설정(관리자 저장값).
      // 회원 다운로드 버튼이 data-logosettings 로 실어 보낸다.
      instaLogoSettings: apiEd.insta_logo_settings || existing.instaLogoSettings || null,
      // Issue subtitle. Priority: admin-typed value (apiEd.issue) wins
      // because that's the live source of truth; curated existing.issue
      // is the static-JSON snapshot and only used as fallback. Year is
      // injected by _normalizeIssueLabel when missing so newly uploaded
      // posts no longer display "MAR. ISSUE" without a year.
      issue:  _normalizeIssueLabel(apiEd.issue || existing.issue || '', apiEd.date),
      // Detail page hero reads from .thumb (see heroImg.src = det.thumb).
      // Always use the latest API hero — that's where admin's ◆ COVER
      // pick lands.
      thumb:  apiEd.hero || apiEd.img || existing.thumb || '',
      requiredTier: apiEd.requiredTier || existing.requiredTier || '',
      galleryCount: Number(apiEd.galleryCount || existing.galleryCount || 0),
      images: apiEd.gallery && apiEd.gallery.length
                ? apiEd.gallery
                : (existing.images && existing.images.length
                    ? existing.images
                    : (apiEd.hero ? [apiEd.hero] : (apiEd.img ? [apiEd.img] : []))),
      // Convert {roles[], name, instagram} array → {r, h:[{n,id}]} display shape.
      credits: (function(raw){
        if(typeof _normalizeCreditsForDisplay === 'function') return _normalizeCreditsForDisplay(raw);
        return Array.isArray(raw) ? raw : [];
      })(apiEd.credits || (existing.credits && existing.credits.length ? null : null)) ,
      fashion: (apiEd.fashion && Array.isArray(apiEd.fashion.brands) && apiEd.fashion.brands.length)
        ? apiEd.fashion.brands.map(function(b){ return b.instagram || b.name || ''; }).filter(Boolean)
        : (Array.isArray(existing.fashion) ? existing.fashion : []),
      // Per-image outfit credits typed in admin under "이미지별 착장 크레딧".
      // Shape: { img_1: "@brand1 Jacket, @brand2 Pants", img_2: "..." }.
      // The detail-page renderer prefers this map over the rotating-brand
      // fallback when an image has its own credit string.
      imageCredits: (apiEd.fashion && apiEd.fashion.imageCredits && typeof apiEd.fashion.imageCredits === 'object')
        ? apiEd.fashion.imageCredits
        : (existing.imageCredits || {}),
      // QA #192 — pass description as an object keyed by language so the
      // detail renderer (pap-content-editorial.js line ~470) can swap
      // between ko/en based on the user's localStorage 'pap-lang'. The
      // renderer ALREADY supports the object form; it just wasn't
      // receiving one — the API mapper used to ship plain Korean only,
      // so non-Korean visitors saw KR text regardless of locale.
      //
      // Fallback chain inside the renderer:
      //   user lang exact match → en → ko → '' (empty)
      // For the 7 locales without a stored translation (it/fr/es/ja/zh/
      // ru/de) the .en value lands them on English copy, which matches
      // the rest of the SPA's "EN as global fallback" pattern.
      desc: (function(){
        var ko = apiEd.description || (existing.desc && existing.desc.ko) || '';
        var en = apiEd.description_en || (existing.desc && existing.desc.en) || '';
        if(!ko && !en){
          // Backward compat — older edDetails entries kept desc as a
          // bare string. Preserve that shape rather than substituting
          // an empty object that the renderer's typeof-check treats
          // as "object" and renders nothing for.
          return existing.desc || '';
        }
        return { ko: ko, en: en };
      })(),
      // QA #163 — films pointing at this editorial. apiFilmToLocal/...
      // doesn't run on these (they come straight from the editorials
      // join), so use the raw column names here.
      relatedFilms: Array.isArray(apiEd.related_films) ? apiEd.related_films : (existing.relatedFilms || [])
    };
    // If API came back with no credits at all but the curated entry had
    // some, keep those so the detail page doesn't go blank on edit.
    if((!apiEd.credits || (Array.isArray(apiEd.credits) && apiEd.credits.length===0))
       && Array.isArray(existing.credits) && existing.credits.length){
      edDetails[key].credits = existing.credits;
    }
  }

  // Populates the right-side thumbnail strip on the community CTA banner
  // (between hero and 최신기사). Pulls trending moodboards from the
  // discovery API; gracefully no-ops when the API is empty (cold-start
  // period before any boards exist), leaving the centered text-only banner
  // intact. Hidden on mobile via CSS so we never fight responsive layout.
  function _renderCommunityCtaThumbs(){
    var holder = document.getElementById('ccaThumbs');
    if(!holder) return; // index.html only — community page doesn't render this
    var apiBase = (window.PAP_CONFIG && window.PAP_CONFIG.API_BASE) || '/api';
    fetch(apiBase + '/community/discovery')
      .then(function(r){ return r.ok ? r.json() : null; })
      .then(function(json){
        if(!json) return;
        // Discovery API can return `trendingMoodboards` (preferred — visual)
        // or `recentScraps`. Use whichever is non-empty; fall back gracefully.
        var pool = (Array.isArray(json.trendingMoodboards) && json.trendingMoodboards.length)
          ? json.trendingMoodboards
          : (Array.isArray(json.recentScraps) ? json.recentScraps : []);
        if(!pool.length) return;
        var html = '';
        for(var i = 0; i < pool.length && i < 4; i++){
          var item = pool[i] || {};
          // Try multiple shape variants — discovery API hasn't been formally
          // contract-locked, so be defensive about field names.
          var img = item.cover_image || item.image_url || item.thumbnail
                 || (Array.isArray(item.images) ? item.images[0] : '')
                 || item.url || '';
          if(!img) continue;
          var safeImg = String(img).replace(/"/g, '&quot;');
          html += '<div class="community-cta-thumb" style="background-image:url(\'' + safeImg + '\')"></div>';
        }
        if(html) holder.innerHTML = html;
      })
      .catch(function(){ /* Banner stays valid without thumbs — never block UX */ });
  }

  // Re-renders the "최신 에디토리얼" row on the home page from edData,
  // sorted by published_date desc (newest first), capped at 12 cards.
  // Called after syncEditorials merges the API response into edData so the
  // home page always reflects what's currently in the database.
  function _renderLatestRow(){
    if(typeof edData === 'undefined' || !Array.isArray(edData)) return;
    var track = document.querySelector('#editorials .ed-row .ed-row-track')
             || document.querySelector('.ed-row-track');
    if(!track) return;

    // Sort by date desc — fall back to 0 for items without a date so they
    // sink to the bottom rather than reordering randomly.
    var sorted = edData.slice().sort(function(a, b){
      var da = a && a.date ? new Date(a.date).getTime() : 0;
      var db = b && b.date ? new Date(b.date).getTime() : 0;
      return (db||0) - (da||0);
    });

    // Take top 12, skip records without a thumbnail (broken renders).
    var top = [];
    for(var i = 0; i < sorted.length && top.length < 12; i++){
      var e = sorted[i];
      if(e && e.img && e.title) top.push(e);
    }

    var html = '';
    for(var j = 0; j < top.length; j++){
      var ed = top[j];
      var safeTitle = String(ed.title||'').replace(/"/g, '&quot;');
      var safeImg   = String(ed.img||'').replace(/"/g, '&quot;');
      // 2026-07-22 QA 날짜 표기통일 — 홈 카드도 공통 papFmtDate(DD Mon YYYY) 사용
      var dateLabel = ed.date ? (window.papFmtDate ? papFmtDate(ed.date) : String(ed.date).split('T')[0]) : '';
      var catLabel  = 'EDITORIAL' + (dateLabel ? (' - ' + dateLabel) : '');
      var tagsAttr  = Array.isArray(ed.tags) ? ed.tags.join(',') : '';
      // SEO — 실제 <a href="/editorial/<slug>"> 카드 (크롤러 링크 그래프용).
      var latestHref = ed.slug ? window._papEdHref(ed.slug) : '#';
      var latestPed  = String(ed.slug || '').replace(/"/g, '&quot;');
      html +=
        '<a class="ed-row-card" href="' + latestHref + '" data-paped="' + latestPed + '" data-tags="' + tagsAttr + '" data-api-rendered="1" ' +
        'onclick=\'event.preventDefault();openEditorial("' + safeTitle + '","' + safeImg + '")\'>' +
          '<div class="ed-row-card-img">' +
            '<img loading="lazy" src="' + safeImg + '" alt="' + safeTitle + '" ' +
                 'onerror="if(window.edImgError)edImgError(this)">' +
          '</div>' +
          '<div class="ed-row-card-info">' +
            '<div class="ed-row-card-cat">' + catLabel + '</div>' +
            '<div class="ed-row-card-title">' + String(ed.title||'').toUpperCase() + '</div>' +
          '</div>' +
        '</a>';
    }
    track.innerHTML = html;
  }

  // Re-renders the personalised theme rows from /api/editorials/themes.
  // Replaces the previous inline IIFE in index.html that scored hardcoded
  // theme bundles against DOM-card data-tags. Source of truth for theme
  // definitions now lives in api/_lib/themes.js.
  //
  // Containers: split across #aiThemeRows1 (between Film and Shorts) and
  // #aiThemeRows2 (below Shorts). Each gets exactly 2 rows, per the
  // "에디토리얼은 2/2/2 짝지어 노출" home design rule. The /editorials/themes
  // endpoint returns 4 rows total — first 2 land in container #1, the
  // remaining 2 in container #2.
  //
  // Logged-in personalisation: server picks themes from user_preferences;
  // client-side here also reorders cards inside each row "unseen first"
  // using the localStorage `pap-viewed-eds` set populated by
  // _openEditorialInner. Within the seen / unseen halves we keep the
  // server's order (which is published_date desc), so the row stays
  // chronologically coherent.
  function _renderThemeRows(){
    var c1 = document.getElementById('aiThemeRows1');
    var c2 = document.getElementById('aiThemeRows2');
    if(!c1) return;
    var lang = localStorage.getItem('pap-lang') || 'ko';
    var apiBase = (window.PAP_CONFIG && window.PAP_CONFIG.API_BASE) || '/api';
    fetch(apiBase + '/editorials/themes?lang=' + encodeURIComponent(lang) + '&perRow=10', {
      headers: (function(){
        var t = localStorage.getItem('pap-token');
        return t ? { 'Authorization': 'Bearer ' + t } : {};
      })()
    })
      .then(function(r){ return r.ok ? r.json() : null; })
      .then(function(json){
        if(!json || !Array.isArray(json.rows) || json.rows.length === 0){
          // 2026-08-22 — 정적 스켈레톤이 영원히 남지 않게 비운다.
          // (스켈레톤은 CLS 때문에 넣은 자리표시자일 뿐, 콘텐츠가 아니다)
          _clearThemeSkeleton(c1, c2);
          return;
        }

        // Unseen-first reorder. Empty set on first visit = no-op (server
        // order wins, which is published_date desc).
        var seenSet = (function(){
          try {
            var raw = localStorage.getItem('pap-viewed-eds');
            var arr = raw ? JSON.parse(raw) : [];
            var s = {};
            (Array.isArray(arr) ? arr : []).forEach(function(id){ s[id] = 1; });
            return s;
          } catch(_){ return {}; }
        })();
        function unseenFirst(cards){
          var unseen = [], seen = [];
          cards.forEach(function(c){
            if(c && c.id && seenSet[c.id]) seen.push(c); else unseen.push(c);
          });
          return unseen.concat(seen);
        }

        function buildRow(row){
          var ordered = unseenFirst(row.cards || []);
          if(ordered.length === 0) return '';
          var h = '<div class="ed-row"><h3 class="ed-row-label" data-theme-id="' + row.themeId + '">' + (row.label || '') + '</h3>';
          h += '<div class="ed-row-wrap"><button class="ed-row-arrow ed-row-left" onclick="scrollEdRow(this,-1)" aria-label="Scroll left">&#8249;</button><div class="ed-row-track">';
          ordered.forEach(function(ed){
            var safeTitle = String(ed.title || '').replace(/"/g, '&quot;');
            var safeImg   = String(ed.img   || '').replace(/"/g, '&quot;');
            // 2026-07-22 QA 날짜 표기통일 — 공통 papFmtDate
            var dateLabel = ed.date ? (window.papFmtDate ? papFmtDate(ed.date) : String(ed.date).split('T')[0]) : '';
            var catLabel  = 'EDITORIAL' + (dateLabel ? (' - ' + dateLabel) : '');
            var tagsAttr  = Array.isArray(ed.tags) ? ed.tags.join(',') : '';
            // SEO — 실제 <a href="/editorial/<slug>"> 로 렌더. 크롤러가
            // 홈 → 에디토리얼 상세 링크를 따라갈 수 있게 한다 (클릭은
            // preventDefault 후 기존 SPA 오버레이 유지).
            var edHref = ed.slug ? window._papEdHref(ed.slug) : '#';
            var edPed  = String(ed.slug || '').replace(/"/g, '&quot;');
            h += '<a class="ed-row-card" href="' + edHref + '" data-paped="' + edPed + '" data-tags="' + tagsAttr + '" data-api-rendered="1" ' +
                 'onclick=\'event.preventDefault();openEditorial("' + safeTitle + '","' + safeImg + '")\'>' +
                   '<div class="ed-row-card-img">' +
                     '<img loading="lazy" src="' + safeImg + '" alt="' + safeTitle + '" ' +
                          'onerror="if(window.edImgError)edImgError(this)">' +
                   '</div>' +
                   '<div class="ed-row-card-info">' +
                     '<div class="ed-row-card-cat">' + catLabel + '</div>' +
                     '<div class="ed-row-card-title">' + String(ed.title || '').toUpperCase() + '</div>' +
                   '</div>' +
                 '</a>';
          });
          h += '</div><button class="ed-row-arrow ed-row-right" onclick="scrollEdRow(this,1)" aria-label="Scroll right">&#8250;</button></div></div>';
          return h;
        }

        // Split rows: first 2 → upper container (between Film and Shorts),
        // remaining (typically 2) → lower container (below Shorts). Slicing
        // is defensive — if the API returns fewer than 4 rows the lower
        // container simply renders fewer cards rather than breaking layout.
        var rows = json.rows || [];
        c1.innerHTML = rows.slice(0, 2).map(buildRow).join('');
        if(c2) c2.innerHTML = rows.slice(2, 4).map(buildRow).join('');
        // 스켈레톤 표시를 뗀다 (실제 데이터로 교체 완료)
        if(c1.classList) c1.classList.remove('ed-rows-skeleton');
        if(c2 && c2.classList) c2.classList.remove('ed-rows-skeleton');

        // Re-translate row labels when the language picker changes — same
        // hook the previous inline IIFE used so other modules don't need
        // to know themes moved.
        window._papReapplyAIThemeLabels = function(newLang){
          var curLang = newLang || localStorage.getItem('pap-lang') || 'ko';
          // Refetch with the new lang so labels stay in sync. Cheap (60s
          // edge cache, returns the same theme picks since they're either
          // user-pref-based or day-of-year-based, neither lang-dependent).
          _renderThemeRows();
          // Suppress lint about unused var — caller may pass a lang we
          // already wrote into localStorage before invoking us.
          return curLang;
        };
      })
      .catch(function(){
        /* themes are nice-to-have, never block UX — 다만 스켈레톤은 치운다 */
        _clearThemeSkeleton(c1, c2);
      });
  }

  /* 2026-08-22 — 테마 행 스켈레톤 정리.
     정적 HTML 의 스켈레톤은 CLS 를 막으려고 높이만 잡아 둔 자리표시자다.
     실제 데이터가 오면 innerHTML 통째 교체로 사라지지만, 응답이 비었거나
     실패하면 남는다. 그때는 비운다 — 빈 컨테이너가 가짜 카드보다 낫다. */
  function _clearThemeSkeleton(c1, c2){
    [c1, c2].forEach(function(el){
      if (el && el.classList && el.classList.contains('ed-rows-skeleton')) {
        el.innerHTML = '';
        el.classList.remove('ed-rows-skeleton');
      }
    });
  }

  // Re-renders the "인기 에디토리얼" row from /api/editorials/trending.
  // Uses the same card markup as _renderLatestRow so the visual is identical
  // — only the source of the order differs (view count vs published_date).
  //
  // Cold-start safety: trending API needs view records to return anything
  // useful. If it returns fewer than 6 items we leave the static-HTML cards
  // in place so the row never looks broken in the early days post-launch.
  // Same threshold as a "ed-row scrolls comfortably" floor.
  function _renderTrendingRow(){
    var track = document.getElementById('edTrendingTrack');
    if(!track) return;
    var apiBase = (window.PAP_CONFIG && window.PAP_CONFIG.API_BASE) || '/api';
    fetch(apiBase + '/editorials/trending?period=7d&limit=12')
      .then(function(r){ return r.ok ? r.json() : null; })
      .then(function(json){
        if(!json || !Array.isArray(json.data) || json.data.length < 6) return;
        var html = '';
        json.data.forEach(function(ed){
          // RPC returns the joined editorial fields; mirror the field
          // selection apiEditorialToLocal does for the latest row.
          var thumb = ed.thumbnail || ed.cover_image || '';
          var title = ed.title || '';
          if(!thumb || !title) return;
          var safeTitle = String(title).replace(/"/g, '&quot;');
          var safeImg   = String(thumb).replace(/"/g, '&quot;');
          // 2026-07-22 QA 날짜 표기통일 — 공통 papFmtDate
          var dateLabel = ed.published_date ? (window.papFmtDate ? papFmtDate(ed.published_date) : String(ed.published_date).split('T')[0]) : '';
          var catLabel  = 'EDITORIAL' + (dateLabel ? (' - ' + dateLabel) : '');
          var tagsAttr  = Array.isArray(ed.tags) ? ed.tags.join(',') : '';
          // SEO — 실제 <a href="/editorial/<slug>"> 카드 (크롤러 링크 그래프용).
          var trendHref = ed.slug ? window._papEdHref(ed.slug) : '#';
          var trendPed  = String(ed.slug || '').replace(/"/g, '&quot;');
          html +=
            '<a class="ed-row-card" href="' + trendHref + '" data-paped="' + trendPed + '" data-tags="' + tagsAttr + '" data-api-rendered="1" ' +
            'onclick=\'event.preventDefault();openEditorial("' + safeTitle + '","' + safeImg + '")\'>' +
              '<div class="ed-row-card-img">' +
                '<img loading="lazy" src="' + safeImg + '" alt="' + safeTitle + '" ' +
                     'onerror="if(window.edImgError)edImgError(this)">' +
              '</div>' +
              '<div class="ed-row-card-info">' +
                '<div class="ed-row-card-cat">' + catLabel + '</div>' +
                '<div class="ed-row-card-title">' + String(title).toUpperCase() + '</div>' +
              '</div>' +
            '</a>';
        });
        if(html) track.innerHTML = html;
      })
      .catch(function(){ /* trending is a nice-to-have, never block UX */ });
  }

  // 2026-07-22 QA(히어로 배너 공백) — slug 로 에디토리얼 1건을 서버에서 직접 가져와
  // 로컬 카탈로그(edData/edDetails)에 주입하는 훅. 딥링크(?ed=)·배너 클릭이 클라이언트
  // 카탈로그에 아직 없는 항목(최신12 밖 + 정적 시드 밖)을 만나면 이걸로 복구한다.
  window._papFetchEditorialBySlug = function(slug, cb){
    cb = (typeof cb === 'function') ? cb : function(){};
    if(!slug){ cb(null); return; }
    fetch(PAP_API_BASE + '/editorials/' + encodeURIComponent(String(slug).toLowerCase()))
      .then(function(r){ return r.ok ? r.json() : null; })
      .then(function(j){
        var row = j && (j.data || j.editorial || (j.id ? j : null));
        if(!row || !row.id){ cb(null); return; }
        var local = apiEditorialToLocal(row);
        var exists = false;
        try{ exists = edData.some(function(e){ return e && (e._api_id === row.id || (e.title||'') === (local.title||'')); }); }catch(_){}
        if(!exists){ try{ edData.push(local); }catch(_){} }
        try{ _populateEdDetailsFromApi(local); }catch(_){}
        cb(local);
      })
      .catch(function(){ cb(null); });
  };

  // 2026-08-08 — 기사 딥링크(?art=) 안전핀. SSR 브릿지가 &artid=<uuid> 를 실어
  // 보내므로, 전량 목록 동기화(451편·수 초)가 아직 안 끝났어도 단건 GET 으로
  // 즉시 열 수 있다. 이미 목록에 있으면 그 인덱스를, 없으면 push 한 인덱스를
  // 돌려준다. 실패는 -1 — 호출부(pap-content-seo.js)가 폴링으로 폴백한다.
  window._papFetchArticleById = function(id, cb){
    cb = (typeof cb === 'function') ? cb : function(){};
    if(!id || typeof artData === 'undefined'){ cb(-1); return; }
    fetch(PAP_API_BASE + '/articles/' + encodeURIComponent(id))
      .then(function(r){ return r.ok ? r.json() : null; })
      .then(function(j){
        var row = j && j.data;
        if(!row || !row.id){ cb(-1); return; }
        for(var i = 0; i < artData.length; i++){
          if(artData[i] && artData[i]._api_id === row.id){ cb(i); return; }
        }
        var local = apiArticleToLocal(row);
        artData.push(local);
        cb(artData.length - 1);
      })
      .catch(function(){ cb(-1); });
  };

  function syncEditorials(){
    if(typeof edData==='undefined'){ _catalogPartDone('editorials'); return; }

    // Two-stage sync to fix "newest editorial appears with a delay" UX:
    //
    //   STAGE 1 — fetch only the first 12 (newest) and re-render the home
    //   "최신 에디토리얼" row + trending + theme rows IMMEDIATELY. The
    //   static index.html now ships skeleton cards (no stale 데이터),
    //   so this is the first paint with real data the user sees.
    //
    //   STAGE 2 — paginate the rest in the background to populate edData
    //   for search and the edAllOverlay. Re-render the overlay once it's
    //   already been opened. The home row doesn't need re-rendering after
    //   stage 2 because the top-12 ordering can't change from receiving
    //   older items.
    //
    // Why this matters: previously fetchAll() awaited every page (~2-5
    // round-trips when the catalog grew past 100 items) before rendering
    // anything, so a freshly published editorial took 0.5-2s to appear
    // above the static HTML cards.

    /* 2026-08-22 — 조각 처리. _populateEdDetailsFromApi 는 항목마다 객체를
       새로 조립한다(issue 라벨 정규화·크레딧 변환·갤러리 배열 구성).
       전량 동기화 때 2,400회가 한 태스크에 몰려 메인 스레드를 잡아먹었다.
       ~16ms 마다 양보한다. 완료 시점이 필요하므로 콜백을 받는다.
       (STAGE 1 은 12건이라 보통 첫 조각에서 끝나고 콜백도 동기로 불린다) */
    function applyToEdData(items, done){
      var merged = mergeEditorials(items, edData);
      edData.length = 0;
      _sliceWork(merged, function(e){
        edData.push(e);
        _populateEdDetailsFromApi(e);
      }, function(){
        window._apiSynced.editorials = true; // 늦게 도착하는 정적 editorials.json 이 2371로 되돌리지 못하게
        if (done) done();
      });
    }

    // STAGE 1: fast-path — newest 12 only.
    fetch(PAP_API_BASE + '/editorials?status=published&limit=12&page=1&public=1')
      .then(function(r){ return r.ok ? r.json() : null; })
      .then(function(res){
        if(!res || !Array.isArray(res.data) || res.data.length === 0) return;
        var quick = res.data.map(apiEditorialToLocal);
        applyToEdData(quick, function(){
        _renderLatestRow();
        _renderTrendingRow();
        _renderThemeRows();
        // 2026-07-22 QA(/editorial 1분 지연) — 목록 오버레이가 이미 열려 있으면
        // STAGE 2(전체 카탈로그, 수십 초)를 기다리지 말고 최신 12건으로 먼저 그린다.
        // 기존엔 STAGE 2 완료時에만 재렌더해, /editorial 진입 시 빈 화면이 length
        // 동기화 내내 유지됐다(실측: 카드 0개가 20초+).
        if(typeof _renderEdAllPage === 'function' && typeof edAllBuilt !== 'undefined' && edAllBuilt){
          try { _renderEdAllPage(); } catch(_){}
        }
        // QA #238 — re-scan the DOM so the freshly inserted cards pick up
        // the global fade-in-up scroll reveal. Without this, dynamic rows
        // bypassed the IntersectionObserver setup (which only ran once at
        // DOMContentLoaded against whatever was already in the markup).
        if(window.papReveal && typeof window.papReveal.refresh === 'function'){
          try { window.papReveal.refresh(); } catch(_){}
        }
        });
      })
      .catch(function(err){ console.warn('[PAP Sync] editorials fast fetch:', err); })
      .finally(function(){
        // STAGE 2: full catalog in the background — populates search + overlay.
        // 2026-08-22 — 예전엔 여기서 곧바로 시작해 첫 화면이 그려지는 동안
        // 24쪽을 받았다. 이제 _queueFullSync 에 넣어 load 이후 유휴에 돈다.
        _queueFullSync(function(){
        /* public=1 (2026-09-22) — 슬림 컬럼. 상세(관련 필름·IG 원본 등)는 열 때
           /api/editorials/:id 하이드레이트가 채운다. */
        fetchAll('/editorials', apiEditorialToLocal, function(apiEds){
          if(apiEds.length === 0){ _catalogPartDone('editorials'); return; }
          applyToEdData(apiEds, function(){
            _catalogPartDone('editorials');
            if(typeof _renderEdAllPage === 'function' && typeof edAllBuilt !== 'undefined' && edAllBuilt){
              try { _renderEdAllPage(); } catch(_){}
            }
            // QA #238 — same refresh hook for the full-catalog second pass.
            if(window.papReveal && typeof window.papReveal.refresh === 'function'){
              try { window.papReveal.refresh(); } catch(_){}
            }
          });
        }, '&public=1');
        });
      });
  }

  // QA #186 — staggered fetch strategy. Before this change, all four
  // syncs fired in parallel on DOMContentLoaded, so the homepage was
  // hitting 13+ API endpoints at once. With Vercel serverless cold
  // starts that meant 5-7s waits everywhere. Now:
  //   • syncEditorials (newest 12) is the ONLY critical-path call —
  //     it powers what the user sees above the fold.
  //   • Everything else (films, articles, community discovery) is
  //     deferred to `requestIdleCallback` so it runs after first
  //     paint settles. Below-the-fold sections render skeletons in
  //     the meantime; users on slow connections actually see the
  //     editorial grid up to 2s earlier.
  //
  // 2026-08-22 — 그 "유휴"가 충분히 늦지 않았다. requestIdleCallback 의
  // timeout:1500 은 DOMContentLoaded(≈350ms) 기준이라 실제로는 700ms 쯤,
  // 즉 첫 화면이 그려지는 도중에 터졌다. 그때부터 3.3초 동안 51번의 목록
  // 요청이 돌아 화면에 보이지도 않는 5,000건을 받아 파싱했다 — LCP·INP 를
  // 그만큼 밀어냈고, DOM 은 19,557 노드까지 불었다.
  //
  // 이제 전체 카탈로그(articles·films·editorials STAGE 2)는:
  //   • load 이벤트 이후 + 유휴(최대 3초 대기)에만 시작하고,
  //   • 사용자가 검색을 먼저 열면 타이머를 기다리지 않고 즉시 시작한다.
  // 화면에 보이는 최신 12건(STAGE 1 · syncArticlesFast)은 종전 그대로 즉시.
  //
  // 2026-09-22 — 홈에서는 타이머로도 돌리지 않는다 (테크 매니저 속도 연구).
  // 실측: 홈이 /api/articles 28쪽 + /api/editorials 23쪽 = 51 요청, 압축 해제 24.6MB 를
  // 사람이 아무것도 안 눌러도 받았다. 게다가 첫 pointerdown 에도 즉시 시작하게 돼 있어
  // 손가락이 화면에 닿는 순간 51 요청이 터졌다 — 스크롤이 버벅이던 이유.
  // 홈의 검색창은 Enter 로 /search 페이지에 가므로(pap-search.js) 카탈로그가 필요 없다.
  // 카탈로그가 정말 필요한 건 '전체 에디토리얼 / 전체 기사' 목록을 열 때뿐이다.
  // → 홈: 그때만 window.papEnsureFullCatalog() 로 시작한다. 그 전엔 요청 0.
  // → 홈이 아닌 목록·상세 화면: 종전대로 곧 돈다.
  // 필름 전량(2쪽)은 홈 필름 카드 클릭이 filmAllData 를 보므로 홈에서도 load 이후 유휴에 받는다.
  var _fullQueue = [];
  var _fullFired = false;
  function _queueFullSync(fn){
    if(_fullFired){ try { fn(); } catch(e){ console.warn('[PAP Sync] full:', e); } return; }
    _fullQueue.push(fn);
  }
  /* 목록 화면이 "불러오는 중"을 그릴 수 있도록 상태를 공개한다.
     _papCatalogState: 'idle'(아직 요청 안 함) → 'loading' → 'done' */
  var _catalogParts = { articles: false, editorials: false };
  window._papCatalogState = 'idle';
  function _catalogPartDone(part){
    _catalogParts[part] = true;
    /* 크리에이터 DB(pap-content-creator-shorts.js#getCreatorDB)는 edDetails 를 한 번 훑어 캐시한다.
       카탈로그가 뒤늦게 차면 캐시를 버려 다음 팝업이 전체 크레딧으로 다시 만들게 한다. */
    if(part === 'editorials'){ try { window.creatorDB = null; } catch(_){} }
    if(_catalogParts.articles && _catalogParts.editorials && window._papCatalogState !== 'done'){
      window._papCatalogState = 'done';
      /* 라이브 실측(2026-09-22 첫 배포): 에디토리얼이 먼저 끝나고 기사가 나중에 끝나면
         에디토리얼 목록은 'LOADING…' 인 채로 남았다 — 마지막 재렌더가 state 가 done 이 되기 전이었다.
         둘 다 끝난 순간 열려 있는 목록을 한 번 더 그려 LOADING 을 걷고 업셀을 그린다. */
      try {
        var _edAll = document.getElementById('edAllOverlay');
        if(_edAll && _edAll.classList.contains('active') && typeof _renderEdAllPage === 'function') _renderEdAllPage();
      } catch(_){}
      try {
        var _artAll2 = document.getElementById('artAllOverlay');
        if(_artAll2 && _artAll2.classList.contains('active') && typeof window._papArtAllRefresh === 'function') window._papArtAllRefresh();
      } catch(_){}
    }
  }
  function _flushFullSyncs(){
    if(_fullFired) return;
    _fullFired = true;
    if(!(_catalogParts.articles && _catalogParts.editorials)) window._papCatalogState = 'loading';
    // 홈: 정적 시드 2종(articles-snapshot · editorials.json)도 이때 받는다 — 목록이 즉시 차도록.
    if(_isHomePath() && typeof window._papStartCatalogSeeds === 'function'){
      try { window._papStartCatalogSeeds(); } catch(_){}
    }
    var q = _fullQueue;
    _fullQueue = [];
    q.forEach(function(fn){ try { fn(); } catch(e){ console.warn('[PAP Sync] full:', e); } });
  }
  // 검색·전체목록이 완전한 카탈로그를 필요로 할 때 직접 부를 수 있는 문.
  window.papEnsureFullCatalog = _flushFullSyncs;

  // 홈인가? — 홈은 화면에 최신 12건만 보인다. 목록·상세 화면은 전체 카탈로그가
  // 곧 화면 그 자체라서 미루면 안 된다. 그래서 미루기는 홈에서만 한다.
  function _isHomePath(){
    try {
      var p = String(location.pathname || '/').replace(/\/+$/, '');
      p = p.replace(/^\/(ko|ja|en|fr|it|es|de|ru|zh)(?=\/|$)/, '');
      return p === '' || p === '/index.html';
    } catch(_){ return false; }
  }

  function _scheduleFullSyncs(){
    var idleSoon = (typeof requestIdleCallback === 'function')
      ? function(cb){ requestIdleCallback(cb, { timeout: 1500 }); }
      : function(cb){ setTimeout(cb, 400); };

    if(!_isHomePath()){
      idleSoon(_flushFullSyncs);   // 목록·상세는 종전 그대로
      return;
    }

    // 홈 — 타이머 없음. 전체 목록을 여는 쪽(openAllEditorials / openAllArticles)이
    // window.papEnsureFullCatalog() 를 부를 때까지 기사·에디토리얼 전량 요청은 0건이다.
    // (2026-08-22 의 load+유휴 타이머와 첫 pointerdown 트리거는 2026-09-22 에 제거 —
    //  홈에서 아무도 안 보는 5,000건을 받던 51 요청이 그 둘에서 나왔다.)
  }

  /* 홈에서만 쓰는 '가벼운 후속' 스케줄 — load 이후 유휴. 필름 전량(2쪽)이 여기로 간다. */
  function _afterLoadIdle(fn){
    var go = function(){
      if(typeof requestIdleCallback === 'function'){
        requestIdleCallback(fn, { timeout: 3000 });
      } else {
        setTimeout(fn, 1200);
      }
    };
    if(document.readyState === 'complete') go();
    else window.addEventListener('load', go, { once: true });
  }

  function _kickDeferredSyncs(){
    if(_isHomePath()){
      _afterLoadIdle(function(){ try { syncFilms(); } catch(e){ console.warn('[PAP Sync] films:', e); } });
    } else {
      _queueFullSync(function(){ syncFilms(); });
    }
    _queueFullSync(function(){ syncArticles(); });
    // 커뮤니티 CTA 썸네일은 요청 1건짜리 화면 요소 — 종전대로 유휴에 바로.
    var idle = (typeof requestIdleCallback === 'function')
      ? function(cb){ requestIdleCallback(cb, { timeout: 1500 }); }
      : function(cb){ setTimeout(cb, 400); };
    idle(function(){ try { _renderCommunityCtaThumbs(); } catch(e){ console.warn(e); } });
    _scheduleFullSyncs();
  }
  if(document.readyState==='loading'){
    document.addEventListener('DOMContentLoaded',function(){
      syncEditorials();
      syncArticlesFast();   // 홈 최신기사 즉시 갱신 (전체 목록은 아래 유휴 동기화)
      _kickDeferredSyncs();
    });
  } else {
    // DOM already loaded — small delay to let page scripts initialize first
    setTimeout(function(){
      syncEditorials();
      syncArticlesFast();   // 홈 최신기사 즉시 갱신 (전체 목록은 아래 유휴 동기화)
      _kickDeferredSyncs();
    },100);
  }
})();

// ======== SHORTS RESIZE TIMER (sub-shorts) ========
// buildShortsCarousel() is now called via _papShortsRender callback after data loads

var shortsResizeTimer=null;
window.addEventListener('resize',function(){
  clearTimeout(shortsResizeTimer);
  shortsResizeTimer=setTimeout(updateShortsPositions,150);
});

