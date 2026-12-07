/**
 * PAP Magazine. 인용 도구 (2026-12-08)
 *
 * 왜 만들었나
 * 도메니코: "누군가에게 외부 언급을 요청하는 것보다, 누군가가 직접 우리를 언급하게끔 유인하는 장치".
 * 지금 PAP 를 스스로 언급하는 곳을 Ahrefs 로 세어 보면(최근 석 달, 새 참조 도메인) 팬 위키(fandom),
 * 위키백과 거울 사이트(wikiwand 등), 해외 매체(kompas, tirto, msn, yam), 커뮤니티(pantip, ameblo, note)다.
 * 전부 셀럽 기사를 "출처"로 붙이는 사람들이다. 크리에이터 쪽 장치(배지, 링크 킷)는 8/27 에 이미 있다.
 * 읽는 사람 쪽에는 아무 장치가 없었다. 출처를 적으려면 제목, 날짜, 주소를 손으로 옮겨야 했다.
 *
 * 하는 일 (기사와 화보 상세 SSR 페이지에서만)
 *  1) "이 글 인용하기" 상자: 한 줄 출처, 위키백과용 {{cite web}}, HTML 링크를 한 번에 복사.
 *     화보에는 이미 있는 "Featured in PAP" 배지 코드(승인 메일 링크 킷과 같은 것)도 함께 보여 준다.
 *  2) 본문을 길게(80자 이상) 복사하면 끝에 "출처: PAP Magazine, 주소" 한 줄을 붙인다.
 *     이름 하나, 문장 반 줄 같은 짧은 복사는 건드리지 않는다. 입력칸, 관리자는 제외.
 *
 * 하지 않는 일
 *  - 주소에 추적 꼬리표를 붙이지 않는다. 위키 편집자는 꼬리표 달린 주소를 지우거나 의심한다.
 *    대신 쓰인 횟수만 /api/funnel/step 에 센다 (cite_copy, copy_with_source).
 *  - 서버가 내보내는 HTML 에는 빈 자리(#papCiteMount)만 있다. 상자 글자는 여기서 그린다.
 *    8/22 에 다운로드 안내 문구가 네이버 검색 설명줄로 뽑힌 일이 있어서다.
 *
 * 화면 글자는 9개 언어를 이 파일이 직접 갖는다 (공용 사전은 한국어 키만 바꾼다).
 */
(function (root) {
  'use strict';

  var MIN_COPY = 80;
  var BADGE = 'https://www.pap-magazine.com/badge.svg';

  var T = {
    ko: { title: '이 글 인용하기', hint: '인용하거나 옮길 때는 출처와 링크를 함께 적어 주세요.', plain: '한 줄 출처', wiki: '위키백과용', html: '웹사이트용 링크', badge: '참여 크리에이터용 배지', copy: '복사', copied: '복사됨', src: '출처' },
    en: { title: 'Cite this page', hint: 'When you quote or share this, please credit PAP Magazine with a link.', plain: 'Plain citation', wiki: 'For Wikipedia', html: 'HTML link', badge: 'Badge for credited contributors', copy: 'Copy', copied: 'Copied', src: 'Source' },
    ja: { title: 'このページを引用する', hint: '引用や転載の際は、出典とリンクを明記してください。', plain: '出典(1行)', wiki: 'ウィキペディア用', html: 'HTMLリンク', badge: 'クレジット掲載者向けバッジ', copy: 'コピー', copied: 'コピーしました', src: '出典' },
    zh: { title: '引用本页', hint: '引用或转载时，请注明出处并附上链接。', plain: '单行出处', wiki: '维基百科格式', html: 'HTML 链接', badge: '署名创作者徽章', copy: '复制', copied: '已复制', src: '来源' },
    de: { title: 'Diese Seite zitieren', hint: 'Bitte nennen Sie beim Zitieren PAP Magazine als Quelle und setzen Sie einen Link.', plain: 'Quellenangabe', wiki: 'Für Wikipedia', html: 'HTML-Link', badge: 'Badge für genannte Mitwirkende', copy: 'Kopieren', copied: 'Kopiert', src: 'Quelle' },
    fr: { title: 'Citer cette page', hint: 'Si vous citez ou partagez ce contenu, merci de créditer PAP Magazine avec un lien.', plain: 'Citation simple', wiki: 'Pour Wikipédia', html: 'Lien HTML', badge: 'Badge pour les contributeurs crédités', copy: 'Copier', copied: 'Copié', src: 'Source' },
    it: { title: 'Cita questa pagina', hint: 'Quando citi o condividi, indica PAP Magazine come fonte con un link.', plain: 'Citazione semplice', wiki: 'Per Wikipedia', html: 'Link HTML', badge: 'Badge per i collaboratori accreditati', copy: 'Copia', copied: 'Copiato', src: 'Fonte' },
    es: { title: 'Citar esta página', hint: 'Si citas o compartes este contenido, acredita a PAP Magazine con un enlace.', plain: 'Cita simple', wiki: 'Para Wikipedia', html: 'Enlace HTML', badge: 'Insignia para colaboradores acreditados', copy: 'Copiar', copied: 'Copiado', src: 'Fuente' },
    ru: { title: 'Цитировать страницу', hint: 'При цитировании указывайте PAP Magazine как источник и ставьте ссылку.', plain: 'Краткая ссылка', wiki: 'Для Википедии', html: 'HTML-ссылка', badge: 'Значок для указанных участников', copy: 'Копировать', copied: 'Скопировано', src: 'Источник' }
  };

  function tr(lang) { return T[lang] || T.en; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function clean(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }

  /* 인용문 네 가지를 만든다. c = { title, url, date, lang, kind }, today = 'YYYY-MM-DD' */
  function build(c, today) {
    var title = clean(c && c.title);
    var url = clean(c && c.url).split('#')[0].split('?')[0];
    var date = /^\d{4}-\d{2}-\d{2}/.test(String((c && c.date) || '')) ? String(c.date).slice(0, 10) : '';
    var lang = T[c && c.lang] ? c.lang : 'en';
    var out = {};
    out.plain = '"' + title + '". PAP Magazine.' + (date ? ' ' + date + '.' : '') + ' ' + url;
    out.wiki = '{{cite web |url=' + url
      + ' |title=' + title.replace(/\|/g, '{{!}}')
      + ' |website=PAP Magazine'
      + (date ? ' |date=' + date : '')
      + (today ? ' |access-date=' + today : '')
      + ' |language=' + lang + '}}';
    out.html = '<a href="' + esc(url) + '">' + esc(title) + ' | PAP Magazine</a>';
    if (c && c.kind === 'editorial') {
      out.badge = '<a href="' + esc(url) + '"><img src="' + BADGE + '" alt="Featured in PAP Magazine" width="240" height="64"></a>';
    }
    return out;
  }

  /* 길게 복사했을 때만 붙일 꼬리. 짧으면 빈 문자열. */
  function tail(text, lang, url) {
    if (clean(text).length < MIN_COPY) return '';
    var u = clean(url).split('#')[0].split('?')[0];
    if (!u) return '';
    return '\n\n' + tr(lang).src + ': PAP Magazine, ' + u;
  }

  var api = { build: build, tail: tail, T: T, MIN_COPY: MIN_COPY };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; }
  if (!root || !root.document) return;
  if (root.__papCiteInit) return;
  root.__papCiteInit = true;
  root.PapCite = api;

  var doc = root.document;

  function count(step) {
    try {
      root.fetch('/api/funnel/step', {
        method: 'POST', credentials: 'same-origin', keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ step: step, source: 'internal', path: (root.location.pathname || '').slice(0, 200) })
      }).catch(function () {});
    } catch (e) { /* 계측이 화면을 망가뜨리면 안 된다 */ }
  }

  function writeClipboard(text, done) {
    try {
      if (root.navigator && root.navigator.clipboard && root.navigator.clipboard.writeText) {
        root.navigator.clipboard.writeText(text).then(function () { done(true); }, function () { done(fallback(text)); });
        return;
      }
    } catch (e) { /* 아래 폴백으로 */ }
    done(fallback(text));
  }
  function fallback(text) {
    try {
      var ta = doc.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.top = '-1000px';
      doc.body.appendChild(ta); ta.select();
      var ok = doc.execCommand('copy');
      doc.body.removeChild(ta);
      return !!ok;
    } catch (e) { return false; }
  }

  function css() {
    if (doc.getElementById('pap-cite-css')) return;
    var s = doc.createElement('style');
    s.id = 'pap-cite-css';
    s.textContent = [
      '.pap-cite{max-width:800px;margin:40px auto;padding:0 24px}',
      '.pap-cite details{border-top:1px solid rgba(255,255,255,.1);border-bottom:1px solid rgba(255,255,255,.1);padding:12px 0}',
      '.pap-cite summary{font-size:12px;letter-spacing:.12em;text-transform:uppercase;opacity:.7;cursor:pointer;list-style:none}',
      '.pap-cite summary::-webkit-details-marker{display:none}',
      '.pap-cite summary::after{content:"+";float:right;opacity:.6}',
      '.pap-cite details[open] summary::after{content:"\\2212"}',
      '.pap-cite .pc-hint{margin:14px 0 6px;padding:0;max-width:none;font-size:13px;line-height:1.7;color:rgba(255,255,255,.6)}',
      '.pap-cite .pc-row{display:flex;gap:10px;align-items:flex-start;padding:10px 0;border-top:1px dashed rgba(255,255,255,.08)}',
      '.pap-cite .pc-lab{flex:0 0 118px;font-size:11px;letter-spacing:.06em;color:rgba(255,255,255,.5);padding-top:8px}',
      '.pap-cite code{flex:1 1 auto;min-width:0;display:block;padding:8px 10px;background:rgba(255,255,255,.05);color:rgba(255,255,255,.82);font-size:11.5px;line-height:1.6;word-break:break-all;white-space:pre-wrap;user-select:all;-webkit-user-select:all}',
      '.pap-cite button{flex:0 0 auto;background:transparent;color:#fff;border:1px solid rgba(255,255,255,.3);padding:7px 12px;font-size:11px;letter-spacing:.08em;cursor:pointer;font-family:inherit}',
      '.pap-cite button:hover{background:#891717;border-color:#891717}',
      '@media(max-width:600px){.pap-cite .pc-row{flex-wrap:wrap}.pap-cite .pc-lab{flex:1 0 100%;padding-top:0}}'
    ].join('\n');
    (doc.head || doc.documentElement).appendChild(s);
  }

  function mount() {
    var host = doc.getElementById('papCiteMount');
    if (!host || host.firstChild) return null;
    var c = {
      title: host.getAttribute('data-title') || doc.title,
      url: host.getAttribute('data-url') || (root.location.origin + root.location.pathname),
      date: host.getAttribute('data-date') || '',
      lang: host.getAttribute('data-lang') || 'ko',
      kind: host.getAttribute('data-kind') || 'article'
    };
    if (!clean(c.title) || !clean(c.url)) return c;
    var L = tr(c.lang);
    var b = build(c, ymd(new Date()));
    var rows = [['plain', L.plain], ['wiki', L.wiki], ['html', L.html]];
    if (b.badge) rows.push(['badge', L.badge]);
    css();
    host.className = 'pap-cite';
    host.innerHTML = '<details><summary>' + esc(L.title) + '</summary>'
      + '<p class="pc-hint">' + esc(L.hint) + '</p>'
      + rows.map(function (r) {
        return '<div class="pc-row"><span class="pc-lab">' + esc(r[1]) + '</span>'
          + '<code>' + esc(b[r[0]]) + '</code>'
          + '<button type="button" data-k="' + r[0] + '">' + esc(L.copy) + '</button></div>';
      }).join('') + '</details>';
    host.addEventListener('click', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('button[data-k]') : null;
      if (!btn) return;
      var k = btn.getAttribute('data-k');
      writeClipboard(b[k], function (ok) {
        if (!ok) return;
        btn.textContent = L.copied;
        root.setTimeout(function () { btn.textContent = L.copy; }, 1600);
        count('cite_copy');
      });
    });
    return c;
  }

  function start() {
    var c = mount();
    if (!c) return;
    doc.addEventListener('copy', function (e) {
      try {
        if (typeof root._papIsPrivileged === 'function' && root._papIsPrivileged()) return;
        var sel = root.getSelection ? root.getSelection() : null;
        if (!sel || sel.isCollapsed || !e.clipboardData) return;
        var node = sel.anchorNode;
        var el = node && (node.nodeType === 1 ? node : node.parentElement);
        if (!el || !el.closest) return;
        if (!el.closest('main.seo-content')) return;
        if (el.closest('#papCiteMount, input, textarea, [contenteditable="true"], .pap-engage')) return;
        var text = String(sel);
        var t = tail(text, c.lang, c.url);
        if (!t) return;
        e.clipboardData.setData('text/plain', text + t);
        e.preventDefault();
        count('copy_with_source');
      } catch (err) { /* 복사는 원래대로 두고 조용히 넘어간다 */ }
    });
  }

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', start);
  else start();
})(typeof window !== 'undefined' ? window : null);
