/* PAP 인스타 프로필 카드 (2026-12-14, 도메니코: "카드만 만들어줘")
 *
 * 인스타에 원본 게시물이 없는 기사(웹 전용 기사)에는 인스타 임베드를 못 띄운다.
 * 그 자리에 인스타 임베드처럼 생긴 카드를 그린다. 게시물이 없으니 모든 링크는
 * 프로필 첫 화면(instagram.com/pap_magazine)으로 간다. /api/ig-out 을 거쳐 클릭을 센다.
 *
 * 쓰는 법: <div data-pap-igcard data-src="igcard|ssr_igcard" data-lang="ko"></div>
 *   SSR(api/_lib/seoRenderer.js)과 SPA(pap-content-article.js)가 같은 이 파일로 그린다
 *   (SSR·SPA 화면이 갈라지지 않게 그리는 곳은 한 군데).
 * 데이터: /api/ig-card (팔로워 수, 최신 게시물 썸네일 6장). 실패해도 카드는 그린다. */
(function () {
  'use strict';
  if (window.PapIgCard) return;
  var PROFILE = 'https://www.instagram.com/pap_magazine/';
  var T = {
    ko: { f: '팔로워', v: '프로필 보기', m: 'Instagram에서 더 보기', c: '더 많은 패션·뷰티·셀럽 소식은 PAP 인스타그램에서 매일 만나보세요.' },
    en: { f: 'followers', v: 'View profile', m: 'View more on Instagram', c: 'More fashion, beauty and celebrity news every day on PAP’s Instagram.' },
    it: { f: 'follower', v: 'Vedi profilo', m: 'Altro su Instagram', c: 'Ogni giorno più moda, bellezza e celebrità sull’Instagram di PAP.' },
    fr: { f: 'abonnés', v: 'Voir le profil', m: 'Voir plus sur Instagram', c: 'Chaque jour, plus de mode, de beauté et de célébrités sur l’Instagram de PAP.' },
    es: { f: 'seguidores', v: 'Ver perfil', m: 'Ver más en Instagram', c: 'Más moda, belleza y celebridades cada día en el Instagram de PAP.' },
    de: { f: 'Follower', v: 'Profil ansehen', m: 'Mehr auf Instagram', c: 'Täglich mehr Mode, Beauty und Promis auf dem Instagram von PAP.' },
    ja: { f: 'フォロワー', v: 'プロフィールを見る', m: 'Instagramでもっと見る', c: 'ファッション・ビューティー・セレブのニュースはPAPのInstagramで毎日。' },
    zh: { f: '粉丝', v: '查看主页', m: '在 Instagram 上查看更多', c: '更多时尚、美妆与明星资讯，每天在 PAP 的 Instagram 更新。' },
    ru: { f: 'подписчиков', v: 'Открыть профиль', m: 'Больше в Instagram', c: 'Больше моды, красоты и звёзд каждый день в Instagram PAP.' }
  };
  var CSS = ''
    + '.pap-igcard{max-width:420px;margin:28px auto 0;background:#fff;color:#262626;border:1px solid #dbdbdb;border-radius:4px;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;text-align:left;overflow:hidden}'
    + '.pap-igcard a{color:inherit;text-decoration:none}'
    + '.pap-igcard-head{display:flex;align-items:center;gap:12px;padding:14px 16px}'
    + '.pap-igcard-av{flex:0 0 auto;width:42px;height:42px;border-radius:50%;overflow:hidden;background:#000;box-shadow:0 0 0 2px #fff,0 0 0 3.5px #d6249f}'
    + '.pap-igcard-av img{width:100%;height:100%;object-fit:cover;display:block}'
    + '.pap-igcard-id{flex:1 1 auto;min-width:0;line-height:1.3}'
    + '.pap-igcard-name{font-weight:600;font-size:15px}'
    + '.pap-igcard-fol{font-size:13px;color:#737373}'
    + '.pap-igcard-btn{flex:0 0 auto;background:#4150f7;color:#fff !important;font-size:13px;font-weight:600;padding:8px 14px;border-radius:6px;white-space:nowrap}'
    + '.pap-igcard-copy{padding:0 16px 12px;font-size:13.5px;line-height:1.6;color:#262626}'
    + '.pap-igcard-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:2px;background:#fff}'
    + '.pap-igcard-grid span{display:block;aspect-ratio:1/1;background:#efefef;overflow:hidden}'
    + '.pap-igcard-grid img{width:100%;height:100%;object-fit:cover;display:block}'
    + '.pap-igcard-more{display:block;padding:13px 16px;font-size:14px;font-weight:600;color:#4150f7 !important;border-top:1px solid #efefef}';

  function langOf(el) {
    var l = (el && el.getAttribute('data-lang')) || '';
    if (!l) { try { l = localStorage.getItem('pap-lang') || ''; } catch (_) {} }
    if (!l) l = (document.documentElement.getAttribute('lang') || 'ko');
    l = String(l).toLowerCase().slice(0, 2);
    return T[l] ? l : 'en';
  }
  function fmt(n, l) {
    if (typeof n !== 'number' || !isFinite(n)) return '';
    try { return new Intl.NumberFormat(l, { notation: 'compact', maximumSignificantDigits: 3 }).format(n); }
    catch (_) { return String(n); }
  }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function out(src) {
    return '/api/ig-out?src=' + encodeURIComponent(src || 'igcard') + '&to=profile&url=' + encodeURIComponent(PROFILE);
  }
  function thumb(u) { return '/_vercel/image?url=' + encodeURIComponent(u) + '&w=320&q=75'; }
  function css() {
    if (document.getElementById('papIgCardCss')) return;
    var s = document.createElement('style'); s.id = 'papIgCardCss'; s.textContent = CSS;
    (document.head || document.documentElement).appendChild(s);
  }
  function html(el, data) {
    var l = langOf(el), t = T[l], href = out(el.getAttribute('data-src'));
    var a = '<a href="' + href + '" target="_blank" rel="noopener"';
    var f = data && data.followers != null ? fmt(data.followers, l) : '';
    var posts = (data && data.posts) || [];
    var grid = posts.length >= 3
      ? a + ' class="pap-igcard-grid" aria-label="Instagram @pap_magazine">'
        + posts.slice(0, posts.length >= 6 ? 6 : 3).map(function (p) {
            return '<span><img src="' + esc(thumb(p.img)) + '" alt="" loading="lazy" decoding="async"></span>';
          }).join('') + '</a>'
      : '';
    return '<div class="pap-igcard-head">'
      + a + ' class="pap-igcard-av"><img src="/apple-touch-icon.png" alt="PAP Magazine" width="42" height="42"></a>'
      + a + ' class="pap-igcard-id"><div class="pap-igcard-name">pap_magazine</div>'
      + (f ? '<div class="pap-igcard-fol">' + esc(f) + ' ' + esc(t.f) + '</div>' : '') + '</a>'
      + a + ' class="pap-igcard-btn">' + esc(t.v) + '</a>'
      + '</div>'
      + '<div class="pap-igcard-copy">' + esc(t.c) + '</div>'
      + grid
      + a + ' class="pap-igcard-more">' + esc(t.m) + '</a>';
  }
  var _p = null;
  function load() {
    if (_p) return _p;
    _p = fetch('/api/ig-card', { credentials: 'omit' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; });
    return _p;
  }
  function mount(root) {
    css();
    var scope = root || document;
    var els = scope.matches && scope.matches('[data-pap-igcard]') ? [scope] : [];
    els = els.concat(Array.prototype.slice.call(scope.querySelectorAll('[data-pap-igcard]')));
    if (!els.length) return;
    els.forEach(function (el) {
      el.classList.add('pap-igcard');
      if (!el.innerHTML) el.innerHTML = html(el, null);   // 숫자·사진 오기 전에도 카드 모양은 바로
    });
    load().then(function (data) {
      if (!data) return;
      els.forEach(function (el) { el.innerHTML = html(el, data); });
    });
  }
  window.PapIgCard = { mount: mount, _html: html, _T: T };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { mount(document); });
  else mount(document);
})();
