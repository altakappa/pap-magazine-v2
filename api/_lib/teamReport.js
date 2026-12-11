/**
 * 팀 성적표 — api/_lib/teamReport.js (2026-12-11, 도메니코 "1번은 진행하자")
 *
 * [왜] 서브미션 화보 한 편에는 크레딧이 평균 9.1명 적힌다. 그런데 성적표 메일은 제출자 한 명에게만 간다.
 *   크레딧된 인스타 아이디 1,781개 중 PAP 회원은 91개(5%)뿐이다. 나머지 여덟 명은 자기 작업이
 *   얼마나 읽혔는지 모르고, PAP 와 이어질 계기도 없다.
 *   60일 안에 다시 제출하는 사람은 118명 중 4명(3%)이다. 9월에 넣은 성적표·월간 메일로는 안 올랐다.
 *
 * [무엇] 제출자가 받는 성적표 메일에 "팀에게 공유" 링크를 넣는다. 링크를 받은 사람은
 *   가입 없이 숫자를 본다. 페이지는 가입과 다음 제출을 권한다.
 *
 * [도메니코 결정 2026-12-11]
 *   ① 비밀 링크만 있으면 바로 본다. 가입·인스타 확인 도장을 요구하지 않는다(도장 작업이 늘지 않게).
 *   ② 숫자는 성적표 1회분만. 메일이 나간 시점의 숫자를 그대로 보여 준다. 계속 갱신되는 통계는
 *      지금처럼 스탠다드 이상 유료 기능이다(api/editorials/mine.js).
 *
 * [링크] /team-report/<화보 id>/<토큰>. 토큰은 화보 id 를 JWT_SECRET 으로 서명한 값이라
 *   DB 에 저장하지 않는다. 화보 id 를 안다고 남의 성적표를 열 수 없다.
 *
 * [브랜드에게는] 이 페이지에 영업 문구를 넣지 않는다. 옷을 빌려준 PR 에게 결과를 돌려주는 일은
 *   스타일리스트가 이 링크로 한다. PAP 가 그 대여 관계를 광고 영업에 쓰지 않는다
 *   (볼트 45_Business/2026-12-11-함께빨리-공유인프라-서브미션-적용).
 *
 * DB 를 부르지 않는 함수만 둔다. 핸들러는 api/editorials/team-report.js.
 */
'use strict';
const crypto = require('crypto');
const R = require('./creatorReport');
const { REPORT, LOCALE_TAG } = require('./creatorMailCopy');

const SITE = process.env.NEXT_PUBLIC_URL || 'https://www.pap-magazine.com';
const LANGS = ['ko', 'en', 'it', 'fr', 'es', 'ja', 'zh', 'ru', 'de'];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN_LEN = 20;
const UTM = 'utm_source=team_report&utm_medium=web';

/** 화보 id 의 서명. 비밀값이 없으면 null (링크를 만들지 않는다). */
function teamToken(editorialId) {
  const secret = process.env.JWT_SECRET || '';
  const id = String(editorialId || '').toLowerCase();
  if (!secret || !UUID_RE.test(id)) return null;
  return crypto.createHmac('sha256', secret).update('team-report:' + id).digest('base64')
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '').slice(0, TOKEN_LEN);
}

function verifyTeamToken(editorialId, token) {
  const expected = teamToken(editorialId);
  const got = String(token || '');
  if (!expected || got.length !== expected.length) return false;
  try { return crypto.timingSafeEqual(Buffer.from(got), Buffer.from(expected)); } catch (_) { return false; }
}

/** 메일에 넣을 주소. 만들 수 없으면 null — 메일은 그 줄을 뺀다. */
function teamReportUrl(editorialId) {
  const t = teamToken(editorialId);
  return t ? SITE + '/team-report/' + String(editorialId).toLowerCase() + '/' + t : null;
}

/* 숫자 이름(도달·좋아요·저장·공유)과 기준일 문구는 메일과 같은 것을 쓴다(creatorMailCopy.REPORT).
   같은 숫자를 두 곳에서 다른 말로 부르지 않는다. */
const PAGE = {
  ko: {
    heading: '팀 성적표',
    intro: 'PAP에 실린 {title}이(가) 이렇게 읽혔습니다.',
    team: '함께 만든 사람들',
    share: '이 페이지는 팀, 소속사, 의상을 빌려준 브랜드에게 그대로 보내도 됩니다.',
    joinTitle: '여기에 이름이 있나요?',
    joinBody: 'PAP 계정을 만들고 인스타그램 아이디를 등록하세요. 다음에는 직접 화보를 제출할 수 있습니다. 가입은 무료입니다.',
    joinCta: 'PAP 가입하기',
    submitCta: '화보 제출하기',
    gone: '이 성적표는 아직 볼 수 없습니다.',
    goneBody: '주소가 맞는지 확인해 주세요. 성적표는 게재 2~3주 뒤에 열립니다.',
  },
  en: {
    heading: 'Team Report',
    intro: 'Here is how {title} was seen after it went live on PAP.',
    team: 'The team',
    share: 'Feel free to forward this page to your team, your agency, and the brands that lent pieces for the shoot.',
    joinTitle: 'Are you credited here?',
    joinBody: 'Create a PAP account and add your Instagram handle. Next time, you can submit an editorial of your own. Joining is free.',
    joinCta: 'JOIN PAP',
    submitCta: 'SUBMIT AN EDITORIAL',
    gone: 'This report is not available yet.',
    goneBody: 'Please check the link. Reports open two to three weeks after publication.',
  },
  it: {
    heading: 'Report del team',
    intro: 'Ecco come è stato visto {title} dopo l’uscita su PAP.',
    team: 'Il team',
    share: 'Puoi inoltrare questa pagina al tuo team, alla tua agenzia e ai brand che hanno prestato i capi per lo shooting.',
    joinTitle: 'Il tuo nome è qui?',
    joinBody: 'Crea un account PAP e aggiungi il tuo profilo Instagram. La prossima volta potrai inviare un tuo editoriale. L’iscrizione è gratuita.',
    joinCta: 'ISCRIVITI A PAP',
    submitCta: 'INVIA UN EDITORIALE',
    gone: 'Questo report non è ancora disponibile.',
    goneBody: 'Controlla il link. I report si aprono due o tre settimane dopo la pubblicazione.',
  },
  fr: {
    heading: 'Rapport d’équipe',
    intro: 'Voici comment {title} a été vu après sa parution sur PAP.',
    team: 'L’équipe',
    share: 'Vous pouvez transférer cette page à votre équipe, à votre agence et aux marques qui ont prêté des pièces pour le shooting.',
    joinTitle: 'Votre nom figure ici ?',
    joinBody: 'Créez un compte PAP et ajoutez votre identifiant Instagram. La prochaine fois, vous pourrez soumettre votre propre éditorial. L’inscription est gratuite.',
    joinCta: 'REJOINDRE PAP',
    submitCta: 'SOUMETTRE UN ÉDITORIAL',
    gone: 'Ce rapport n’est pas encore disponible.',
    goneBody: 'Vérifiez le lien. Les rapports s’ouvrent deux à trois semaines après la parution.',
  },
  es: {
    heading: 'Informe del equipo',
    intro: 'Así se ha visto {title} tras publicarse en PAP.',
    team: 'El equipo',
    share: 'Puedes reenviar esta página a tu equipo, a tu agencia y a las marcas que prestaron prendas para la sesión.',
    joinTitle: '¿Apareces aquí?',
    joinBody: 'Crea una cuenta de PAP y añade tu usuario de Instagram. La próxima vez podrás enviar tu propio editorial. Unirse es gratis.',
    joinCta: 'ÚNETE A PAP',
    submitCta: 'ENVIAR UN EDITORIAL',
    gone: 'Este informe aún no está disponible.',
    goneBody: 'Comprueba el enlace. Los informes se abren dos o tres semanas después de la publicación.',
  },
  ja: {
    heading: 'チームレポート',
    intro: 'PAPに掲載された{title}は、このように見られました。',
    team: '制作チーム',
    share: 'このページは、チーム、所属事務所、衣装を貸し出したブランドにそのまま共有できます。',
    joinTitle: 'ここにお名前がありますか？',
    joinBody: 'PAPのアカウントを作成し、Instagramのアカウント名を登録してください。次回はご自身でエディトリアルを投稿できます。登録は無料です。',
    joinCta: 'PAPに登録する',
    submitCta: 'エディトリアルを投稿する',
    gone: 'このレポートはまだご覧いただけません。',
    goneBody: 'リンクをご確認ください。レポートは掲載から2〜3週間後に公開されます。',
  },
  zh: {
    heading: '团队报告',
    intro: '{title}在PAP发布后的表现如下。',
    team: '创作团队',
    share: '您可以把此页面转发给团队、经纪公司，以及为拍摄出借服装的品牌。',
    joinTitle: '这里有您的名字吗？',
    joinBody: '创建PAP账号并添加您的Instagram账号。下次您可以提交自己的作品。注册免费。',
    joinCta: '加入PAP',
    submitCta: '提交作品',
    gone: '此报告暂时无法查看。',
    goneBody: '请确认链接是否正确。报告在发布两到三周后开放。',
  },
  ru: {
    heading: 'Отчёт для команды',
    intro: 'Вот как увидели {title} после публикации в PAP.',
    team: 'Команда',
    share: 'Эту страницу можно переслать команде, агентству и брендам, которые предоставили вещи для съёмки.',
    joinTitle: 'Вы есть в этом списке?',
    joinBody: 'Создайте аккаунт PAP и добавьте свой Instagram. В следующий раз вы сможете отправить собственный эдиториал. Регистрация бесплатна.',
    joinCta: 'ПРИСОЕДИНИТЬСЯ К PAP',
    submitCta: 'ОТПРАВИТЬ ЭДИТОРИАЛ',
    gone: 'Этот отчёт пока недоступен.',
    goneBody: 'Проверьте ссылку. Отчёты открываются через две-три недели после публикации.',
  },
  de: {
    heading: 'Team-Report',
    intro: 'So wurde {title} nach der Veröffentlichung auf PAP gesehen.',
    team: 'Das Team',
    share: 'Du kannst diese Seite an dein Team, deine Agentur und die Marken weiterleiten, die Teile für das Shooting geliehen haben.',
    joinTitle: 'Stehst du hier in den Credits?',
    joinBody: 'Erstelle ein PAP-Konto und trage deinen Instagram-Namen ein. Beim nächsten Mal kannst du ein eigenes Editorial einreichen. Die Anmeldung ist kostenlos.',
    joinCta: 'BEI PAP ANMELDEN',
    submitCta: 'EDITORIAL EINREICHEN',
    gone: 'Dieser Report ist noch nicht verfügbar.',
    goneBody: 'Bitte prüfe den Link. Reports öffnen sich zwei bis drei Wochen nach der Veröffentlichung.',
  },
};

function esc(v) {
  return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** ?lang= 이 먼저, 없으면 브라우저 언어, 그것도 없으면 영어. */
function pickLang(query, acceptLanguage) {
  const q = String((query && query.lang) || '').toLowerCase().slice(0, 2);
  if (LANGS.includes(q)) return q;
  for (const part of String(acceptLanguage || '').split(',')) {
    const code = part.trim().toLowerCase().slice(0, 2);
    if (LANGS.includes(code)) return code;
  }
  return 'en';
}

/** 크레딧에서 인스타 아이디만 안전하게 꺼낸다. "@a@b" 처럼 붙여 쓴 것은 첫 번째만. */
function cleanHandle(raw) {
  const m = String(raw || '').match(/@?([A-Za-z0-9._]{1,30})/);
  return m ? m[1] : '';
}

/** 화면에 그릴 팀 목록. 같은 사람이 역할별로 여러 줄이면 한 줄로 합친다. */
function teamList(credits) {
  const out = [];
  const byKey = new Map();
  for (const c of (Array.isArray(credits) ? credits : [])) {
    if (!c || typeof c !== 'object') continue;
    const name = String(c.name || '').trim().slice(0, 80);
    const handle = cleanHandle(c.instagram);
    if (!name && !handle) continue;
    const roles = (Array.isArray(c.roles) ? c.roles : (c.role ? [c.role] : []))
      .map((r) => String(r || '').trim().slice(0, 40)).filter(Boolean);
    const key = (handle || name).toLowerCase();
    const cur = byKey.get(key);
    if (cur) { for (const r of roles) if (!cur.roles.includes(r)) cur.roles.push(r); continue; }
    const row = { name: name || '@' + handle, handle, roles };
    byKey.set(key, row); out.push(row);
    if (out.length >= 40) break;
  }
  return out;
}

function shell(lang, title, body) {
  return '<!doctype html><html lang="' + esc(lang) + '"><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width,initial-scale=1">'
    + '<meta name="robots" content="noindex,nofollow">'
    + '<title>' + esc(title) + '</title>'
    + '<link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@700;800&family=Inter:wght@400;600;700&display=swap" rel="stylesheet">'
    + '<style>body{margin:0;background:#f5f5f5;color:#111;font-family:Inter,-apple-system,Helvetica,Arial,sans-serif}'
    + '.card{max-width:600px;margin:0 auto;background:#fff}.pad{padding:0 32px}'
    + '.mont{font-family:Montserrat,Inter,Helvetica,Arial,sans-serif}'
    + '.btn{display:inline-block;padding:14px 30px;font-size:11px;font-weight:800;letter-spacing:2.5px;text-transform:uppercase;text-decoration:none}'
    + 'a{color:#111}@media(max-width:480px){.pad{padding:0 22px}}</style></head><body><div class="card">'
    + '<div style="background:#000;padding:26px 20px;text-align:center"><a href="' + esc(SITE) + '/?' + UTM + '"><img src="' + esc(SITE) + '/pap-logo.png" width="72" alt="PAP MAGAZINE" style="display:inline-block"></a></div>'
    + body
    + '<div style="background:#1a1a1a;padding:24px 20px;text-align:center;color:#fff;font-size:11px;font-weight:700;letter-spacing:4px">P A P &nbsp; M A G A Z I N E</div>'
    + '</div></body></html>';
}

/** 주소가 틀렸거나 아직 성적표가 안 나간 화보. 어느 쪽인지 구분해 알려 주지 않는다. */
function renderUnavailable(lang) {
  const P = PAGE[lang] || PAGE.en;
  return shell(lang, 'PAP Magazine',
    '<div class="pad" style="padding-top:56px;padding-bottom:56px;text-align:center">'
    + '<div class="mont" style="font-size:20px;font-weight:800;letter-spacing:1px;text-transform:uppercase">' + esc(P.gone) + '</div>'
    + '<p style="font-size:14px;color:#555;line-height:1.85;margin:18px 0 0">' + esc(P.goneBody) + '</p></div>');
}

/**
 * @param {{ed:object, ig:(object|null), web:number, asOf:string, lang:string, selfUrl?:string}} d
 *   ig  = creatorReport.pickIgMetrics 결과 (메일과 같은 모양)
 *   web = 인스타 숫자가 없을 때만 쓰는 웹 조회수
 */
function renderTeamReport(d) {
  const lang = LANGS.includes(d && d.lang) ? d.lang : 'en';
  const P = PAGE[lang];
  const C = REPORT[lang] || REPORT.en;
  const ed = (d && d.ed) || {};
  const title = String(ed.title || '');
  const ig = (d && d.ig) || null;
  const rows = [];
  if (ig && ig.reach > 0) rows.push([C.reach, ig.reach], [C.likes, ig.likes], [C.saved, ig.saved], [C.shares, ig.shares]);
  else if (Number(d && d.web) > 0) rows.push([C.web, Number(d.web)]);
  const dateStr = d && d.asOf
    ? new Date(String(d.asOf).slice(0, 10) + 'T00:00:00Z').toLocaleDateString(LOCALE_TAG[lang] || 'en-GB', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' })
    : '';
  const stat = rows.map(([k, v], i) => '<tr><td style="padding:12px 0;border-top:1px solid #e5e5e5;font-size:13px;color:#555">' + esc(k) + '</td>'
    + '<td align="right" class="mont" style="padding:12px 0;border-top:1px solid #e5e5e5;font-size:' + (i === 0 ? 24 : 16) + 'px;font-weight:800;color:' + (i === 0 ? '#891717' : '#111') + '">' + R.fmtNum(v) + '</td></tr>').join('');
  const team = teamList(ed.credits).map((m) => '<tr><td style="padding:9px 0;border-top:1px solid #eee;font-size:13px;color:#111;font-weight:600">' + esc(m.name)
    + (m.roles.length ? '<div style="font-size:11px;color:#888;font-weight:400;margin-top:2px">' + esc(m.roles.join(', ')) + '</div>' : '') + '</td>'
    + '<td align="right" style="padding:9px 0;border-top:1px solid #eee;font-size:12px">'
    + (m.handle ? '<a href="https://www.instagram.com/' + esc(m.handle) + '/" rel="nofollow noopener" style="color:#555;text-decoration:none">@' + esc(m.handle) + '</a>' : '') + '</td></tr>').join('');
  const cover = ed.cover_image || ed.thumbnail || '';
  const pageUrl = ed.slug ? SITE + '/editorial/' + encodeURIComponent(ed.slug) + '?' + UTM : '';
  const langLinks = d && d.selfUrl
    ? '<div style="padding:22px 32px 30px;text-align:center;font-size:11px;color:#999">' + LANGS.map((l) => l === lang
      ? '<b style="color:#111">' + l.toUpperCase() + '</b>'
      : '<a href="' + esc(d.selfUrl + '?lang=' + l) + '" style="color:#999;text-decoration:none">' + l.toUpperCase() + '</a>').join(' &nbsp; ') + '</div>'
    : '<div style="height:30px"></div>';

  const body = ''
    + '<div class="mont" style="padding:40px 32px 0;text-align:center;font-size:10px;font-weight:800;color:#891717;letter-spacing:4px">EDITORIAL REPORT</div>'
    + '<div class="mont" style="padding:12px 32px 0;text-align:center;font-size:22px;font-weight:800;line-height:1.4;letter-spacing:1px;text-transform:uppercase">' + esc(P.heading) + '</div>'
    + (cover ? '<div class="pad" style="padding-top:26px"><img src="' + esc(cover) + '" alt="' + esc(title) + '" style="display:block;width:100%;height:auto"></div>' : '')
    + '<div class="pad" style="padding-top:24px;font-size:14px;color:#555;line-height:1.85">' + esc(R.fill(P.intro, { title: '"' + title + '"' })) + '</div>'
    + (stat ? '<div class="pad" style="padding-top:16px"><table width="100%" cellpadding="0" cellspacing="0">' + stat + '</table></div>' : '')
    + (dateStr ? '<div class="pad" style="padding-top:10px;font-size:11px;color:#999;line-height:1.6">' + esc(R.fill(C.asOf, { date: dateStr })) + '</div>' : '')
    + (pageUrl ? '<div class="pad" style="padding-top:14px"><a href="' + esc(pageUrl) + '" style="font-size:13px;font-weight:700">' + esc(C.view) + '</a></div>' : '')
    + (team ? '<div class="pad mont" style="padding-top:34px;font-size:11px;font-weight:800;letter-spacing:3px;text-transform:uppercase">' + esc(P.team) + '</div>'
      + '<div class="pad" style="padding-top:10px"><table width="100%" cellpadding="0" cellspacing="0">' + team + '</table></div>' : '')
    + '<div class="pad" style="padding-top:22px;font-size:12px;color:#777;line-height:1.75">' + esc(P.share) + '</div>'
    + '<div style="margin:34px 32px 0;padding:26px 24px;background:#f5f5f5;text-align:center">'
    + '<div class="mont" style="font-size:15px;font-weight:800;letter-spacing:.5px">' + esc(P.joinTitle) + '</div>'
    + '<p style="font-size:13px;color:#555;line-height:1.8;margin:12px 0 20px">' + esc(P.joinBody) + '</p>'
    + '<a class="btn mont" href="' + esc(SITE + '/auth?mode=signup&' + UTM + '&utm_campaign=join') + '" style="background:#000;color:#fff">' + esc(P.joinCta) + '</a>'
    + '<div style="height:12px"></div>'
    + '<a href="' + esc(SITE + '/submissions?' + UTM + '&utm_campaign=submit') + '" style="font-size:12px;font-weight:700;color:#891717">' + esc(P.submitCta) + ' →</a>'
    + '</div>'
    + langLinks;
  return shell(lang, (title ? title + ' · ' : '') + P.heading + ' · PAP Magazine', body);
}

module.exports = {
  LANGS, PAGE, UUID_RE, UTM,
  teamToken, verifyTeamToken, teamReportUrl,
  pickLang, cleanHandle, teamList,
  renderTeamReport, renderUnavailable,
};
