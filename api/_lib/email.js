/**
 * PAP Magazine - Email Service
 * Nodemailer-based transactional email sender
 */

const { SUPPORTED_LANGS, LANG_LABELS, emailUiStrings } = require('./emailLocale');
const { nlCopy } = require('./newsletterCopy');   // 비회원 뉴스레터 (2026-09-25)
const { weeklyCopy, localDate, mailChrome } = require('./weeklyNewsCopy');   // 메일 틀 문구 9개 언어 (2026-09-25)

/* nodemailer 는 실제로 메일을 보낼 때만 불러온다 (2026-07-30 CI 실패 후 수정).
 *
 * CI(.github/workflows/test.yml)는 `npm ci` 를 하지 않는다 — 하네스 테스트는
 * node_modules 없이 도는 것이 설계다(테스트는 supabase 등 무거운 의존을
 * require.cache 주입으로 스텁한다). 그런데 이 파일이 최상단에서 nodemailer 를
 * 요구하면, 이 파일을 (직접 아니라도) 체인으로 끌어오는 테스트가 CI 에서
 * MODULE_NOT_FOUND 로 죽는다.
 *   실제 사례: backfill-translations 크론을 withCronGuard 로 감싼 순간
 *   cronGuard → email → nodemailer 체인이 생겨 seo-translate-backfill 테스트가
 *   CI 에서만 죽었다(로컬은 node_modules 가 있어 통과).
 * 지연 로드로 두면 "메일을 보내지 않는 코드 경로"는 nodemailer 를 필요로 하지
 * 않는다. 로컬 검증은 반드시 node_modules 없는 클린 클론에서 할 것. */
let transporter = null;

function getTransporter() {
  if (!transporter) {
    const nodemailer = require('nodemailer');
    /* 2026-09-25 — 연결 풀 + 속도 제한.
     * 실측: 주간 뉴스레터 816통 중 191통(23%)이 실패. 오류는 두 가지뿐이었다 —
     *   421 4.3.0 Temporary System Problem (158) · 454 4.7.0 Too many login attempts (33).
     * 원인은 주소가 아니라 우리 쪽이었다. 풀 없는 트랜스포터에 50통을 동시에 던지면
     * 메일마다 SMTP 연결을 새로 열고 로그인한다 → 몇 초 사이 50번 로그인 → Gmail 이 막는다.
     * 연결 2개를 재사용하고 초당 4통으로 묶으면 로그인은 2번이다. */
    transporter = nodemailer.createTransport(transportOptions(process.env));
  }
  return transporter;
}

/* 2026-09-25 — 보내는 곳에 맞춰 속도를 고른다.
 *   Gmail(기본): 연결 2개 · 초당 4통  (위 실측: 50통 동시 로그인이 421·454 를 불렀다)
 *   Amazon SES : 연결 4개 · 초당 10통 (계정 한도 초당 14통, 여유를 남긴다)
 * SMTP_HOST 만 바꾸면 속도도 같이 바뀐다. 주간 발송 함수는 300초라, 초당 4통이면
 * 약 1,100명이 한계다. SES 로 옮기면 약 2,900명까지 한 번에 간다. */
function transportOptions(env) {
  const e = env || {};
  const host = e.SMTP_HOST || 'smtp.gmail.com';
  const isSes = /\.amazonaws\.com$/i.test(host);
  return {
    pool: true,
    maxConnections: isSes ? 4 : 2,
    maxMessages: 100,
    rateDelta: 1000,
    rateLimit: isSes ? 10 : 4,
    host,
    port: parseInt(e.SMTP_PORT || '587'),
    secure: false,
    auth: {
      user: e.SMTP_USER,
      pass: e.SMTP_PASS,
    },
  };
}

const FROM = process.env.EMAIL_FROM || 'PAP Magazine <contact@pap-magazine.com>';
const FRONTEND_URL = process.env.NEXT_PUBLIC_URL || 'https://www.pap-magazine.com';
/* 2026-08-08 — 성장 헌법 3조: 이메일→웹 링크는 전부 utm=newsletter 로 계측한다.
   화이트리스트(socialInclick.js)에 자리만 있고 아무도 안 보내던 유령 채널이었다.
   이메일→IG(FOLLOW 버튼)는 /api/ig-out?src=newsletter 경유 — 플라이휠 양방향 계측. */
const UTM_MAIL = 'utm_source=newsletter&utm_medium=email';
const withMailUtm = (u) => u + (String(u).includes('?') ? '&' : '?') + UTM_MAIL;
const IG_FOLLOW_MAIL = FRONTEND_URL + '/api/ig-out?src=newsletter&to=profile&url=' + encodeURIComponent('https://www.instagram.com/pap_magazine/');

/* 2026-08-03 — 서브미션 거절 기본 문구 (도메니코 지시, 영문 원문 그대로).
 * 실측 배경: rejected 32건 중 30건이 admin_notes 공란이었다. 즉 거절된 작가는
 * MY SUBMISSIONS 에서도 메일에서도 아무 설명을 못 받았다. 이제 심사자가 별도
 * 메모를 남기지 않으면 이 편지가 자동으로 들어간다.
 *
 * 노출 경로는 웹 한 곳뿐이다:
 *   submissions.admin_notes 기본값 → MY SUBMISSIONS 에 노출
 *   (api/submissions/[id]/review.js 의 reviewPatch)
 *
 * 2026-08-03 도메니코 결정 — 메일에는 넣지 않는다. 심사 결과를 수신함에
 * 드러내지 않는 기존 설계(QA #165)를 그대로 유지하고, 거절 안내는 작가가
 * 직접 MY SUBMISSIONS 에 들어와 확인하게 한다. 그래서 REJECTION_LETTER_BODY
 * 는 메일 템플릿이 아니라 admin_notes 조립과 회귀 테스트에서만 쓰인다.
 *
 * 편지 전문(DEFAULT_REJECTION_NOTE)은 도메니코 원문의 줄바꿈까지 그대로
 * 복원한다. 본문 5줄은 REJECTION_LETTER_BODY 가 단일 소스다. */
const REJECTION_LETTER_BODY = [
  'Thank you for your email and for sharing your materials with us. Unfortunately, It does not quite align with our aesthetic standard.',
  'Please rest assured that any images not selected for publication will remain private and will be promptly deleted.',
  'We truly appreciate your kind offer and hope for the opportunity to collaborate again in the future.',
  'All the best,',
  'PAP Magazine Editorial Team,',
];

const DEFAULT_REJECTION_NOTE = [
  'Dear,',
  '',
  REJECTION_LETTER_BODY[0],
  REJECTION_LETTER_BODY[1],
  '',
  REJECTION_LETTER_BODY[2],
  REJECTION_LETTER_BODY[3],
  '',
  REJECTION_LETTER_BODY[4],
].join('\n');

/* 풀레터 발급 메일의 "팀원에게 알려 주세요" 블록 (2026-09-25). 회원이 아닌 팀원 이름만 싣고,
 * 가입 링크는 풀레터 번호로 utm_campaign 을 달아 몇 명이 들어왔는지 잰다. 팀원이 없으면 빈 문자열. */
function teamInviteBlock(opts, lang, esc) {
  var names = (opts && Array.isArray(opts.inviteNames) ? opts.inviteNames : []).map(function (n) { return String(n || '').trim(); }).filter(Boolean).slice(0, 8);
  if (!names.length) return '';
  var TC = require('./pullletterTeamCopy');
  var T = TC.TEAM_INVITE[lang] || TC.TEAM_INVITE.en;
  var url = FRONTEND_URL + '/auth?mode=signup&utm_source=pl_team_invite&utm_medium=email&utm_campaign=' + encodeURIComponent('pl-' + String((opts && opts.id) || '').slice(0, 8));
  return '<div style="margin:20px 0;padding:16px;background:#1a1a1a;border-left:3px solid #fff;">'
    + '<div style="color:#fff;font-size:13px;font-weight:700;margin-bottom:6px;">' + esc(T.title) + '</div>'
    + '<div style="color:#bbb;font-size:13px;line-height:1.7;">' + esc(T.body.replace('{names}', names.join(', '))) + '</div>'
    + '<div style="margin-top:10px;"><a href="' + url + '" style="color:#fff;font-size:12px;font-weight:700;text-decoration:underline;">' + esc(T.link) + '</a>'
    + '<div style="color:#777;font-size:11px;margin-top:4px;word-break:break-all;">' + url.replace(/&/g, '&amp;') + '</div></div>'
    + '</div>';
}

// ── Shared HTML wrapper ──
function wrapHtml(content, lang) {
  const _ui = emailUiStrings(lang || 'en');
  const _igTag = _ui.igFollowTagline || "New editorials and fashion news, every day —<br>see them first on Instagram.";
  const _M = mailChrome(lang || 'en');          // 2026-09-25 틀도 받는 사람 언어로
  const _W = weeklyCopy(lang || 'en');
  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>
<body style="margin:0;padding:0;background:#000;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#000;padding:40px 20px;">
<tr><td align="center">
<table width="600" cellpadding="0" cellspacing="0" style="background:#111;border:1px solid #222;">
  <!-- Header -->
  <tr><td style="padding:32px 40px 24px;border-bottom:1px solid #222;">
    <a href="${withMailUtm(FRONTEND_URL)}" style="color:#fff;font-size:28px;font-weight:700;letter-spacing:8px;text-decoration:none;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;">PAP</a>
  </td></tr>
  <!-- Content -->
  <tr><td style="padding:32px 40px;color:#ccc;font-size:14px;line-height:1.7;">
    ${content}
  </td></tr>
  <!-- IG 팔로우 CTA (2026-07 성장 깔때기) — 모든 발신 메일 공통.
       회원 메일은 열람률이 높은 접점이라 팔로워 전환 효율이 좋다. -->
  <tr><td align="center" style="padding:26px 40px;border-top:1px solid #222;">
    <div style="color:#888;font-size:10px;letter-spacing:3px;text-transform:uppercase;margin-bottom:12px;">${escapeHtml(_M.igLabel)}</div>
    <div style="color:#ccc;font-size:13px;line-height:1.7;margin-bottom:16px;">${_igTag}</div>
    <a href="${IG_FOLLOW_MAIL}" style="display:inline-block;background:#fff;color:#000;padding:11px 28px;font-size:11px;font-weight:700;letter-spacing:2px;text-decoration:none;">${escapeHtml(_W.follow)}</a>
  </td></tr>
  <!-- Footer -->
  <tr><td style="padding:24px 40px;border-top:1px solid #222;color:#666;font-size:11px;line-height:1.5;">
    &copy; ${new Date().getFullYear()} PAP Magazine. ${escapeHtml(_M.rights)}<br>
    <a href="${withMailUtm(FRONTEND_URL)}" style="color:#888;text-decoration:none;">www.pap-magazine.com</a>
  </td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

// ── i18n copy for the unified "submission review complete" email ──
// Strings are intentionally outcome-agnostic — the receiver always sees
// the same message regardless of approved / rejected / revision; the
// real decision lives on the site at /submission.html#mySubsSection.
// Keep the keys identical across locales so submissionReviewComplete()
// can swap dictionaries without per-locale special-casing.
const SUBMISSION_REVIEW_I18N = {
  ko: {
    subject: '심사가 완료되었습니다 — "{title}"',
    heading: '서브미션 심사 완료',
    greet: '{name}님, 안녕하세요.',
    greetingFallback: '회원',
    body1: 'PAP 매거진에 제출하신 {title}의 심사가 완료되었습니다.',
    body2: '결과 및 편집팀의 코멘트는 PAP 플랫폼의 <strong style="color:#fff;">내 서브미션</strong>에서 확인하실 수 있습니다.',
    cta: '결과 확인',
    footer: '문의 사항이 있다면 이 메일에 회신해주세요. 편집팀이 도와드립니다.',
    payTitle: '게재료 결제 요청',
    payBody: '이 에디토리얼은 유료 게재 대상으로, 게재를 확정하려면 게재료 {amt} 결제가 필요합니다. 위 내 서브미션에서 결제를 진행해 주세요.',
    apSubject: '축하드립니다 — "{title}" 게재가 승인되었습니다',
    apHeading: '게재가 승인되었습니다',
    apCongrats: '축하드립니다! 보내주신 작품 {title}의 게재가 승인되었습니다.',
    apCongratsPaid: '축하드립니다! 보내주신 작품 {title}의 유료 게재가 승인되었습니다.',
    kitTitle: 'PAP 게재 링크 킷',
    kitBody: '작품이 공개되면 아래 페이지 링크와 "Featured in PAP" 배지를 포트폴리오·웹사이트·인스타그램 바이오에 자유롭게 사용하실 수 있습니다. 링크를 걸어주시면 작품이 검색과 AI 추천에 더 잘 노출됩니다.',
    kitBadgeLabel: '배지 임베드 코드',
    upTitle: '프리미엄 회원이라면 이 다음이 달라집니다',
    upBody: '다음 서브미션부터 프리미엄 회원은 아래 혜택을 받습니다.',
    upB1: '우선 심사 — 2영업일 이내 결과 (일반 최대 7영업일)',
    upB3: 'PAP 인증 크리에이터 프로필 — 배지 · 활동 도시 · 연락 버튼 · 첫 게재부터 공개',
    upB4: '심사 대기 중 제출 수정 · 게재 후 크레딧 수정 (에디토리얼당 3회)', upB5:'연간 프리미엄 전용: 유료 서브미션(€380) 구독 연도당 1회 면제 · 인스타그램 공동작업자 최대 5명 직접 지정 (PAP 회원이면 무료 회원도 가능)',
    upCta: '프리미엄 혜택 보기',
    nextTitle: '다음 촬영을 준비하고 계신가요?',
    nextBody: '다음 화보도 PAP로 보내 주세요. 촬영에 브랜드 의상이 필요하면 PAP 명의의 공식 풀레터로 쇼룸에 대여를 요청할 수 있습니다(프리미엄 회원, 월 1건).',
    nextCtaSubmit: '다음 화보 보내기',
    nextCtaPl: '풀레터 알아보기 →',
  },
  en: {
    subject: 'Your submission review is complete — "{title}"',
    heading: 'Submission Review Complete',
    greet: 'Hi {name},',
    greetingFallback: 'there',
    body1: 'The review of your submission to PAP Magazine, {title}, has been completed.',
    body2: 'Sign in to the PAP platform to read the result and the editorial team’s notes in <strong style="color:#fff;">MY SUBMISSIONS</strong>.',
    cta: 'VIEW RESULT',
    footer: 'Questions? Reply to this email and our editorial team will respond.',
    payTitle: 'Publication Fee — Payment Requested',
    payBody: 'This editorial requires a publication fee of {amt} to confirm publication. Please complete the payment in MY SUBMISSIONS above.',
    apSubject: 'Congratulations — your submission "{title}" has been approved',
    apHeading: 'Your Submission Is Approved',
    apCongrats: 'Congratulations! Your submission {title} has been approved for publication.',
    apCongratsPaid: 'Congratulations! Your submission {title} has been approved for paid publication.',
    kitTitle: 'PAP Publication Link Kit',
    kitBody: 'Once your work is live, feel free to use the page link and the "Featured in PAP" badge on your portfolio, website or Instagram bio. Linking back helps your work surface in search and AI recommendations.',
    kitBadgeLabel: 'Badge embed code',
    upTitle: 'What changes when you are a Premium member',
    upBody: 'From your next submission, Premium members get:',
    upB1: 'Priority review — result within 2 business days (up to 7 for others)',
    upB3: 'PAP Verified creator profile — badge, city, contact button, live from your first editorial',
    upB4: 'Edit while your submission is pending · credit edits after publication (3 per editorial)', upB5:'Yearly Premium only: one paid submission (€380) waived per subscription year · choose up to 5 Instagram collaborators yourself (any PAP member, free members included)',
    upCta: 'SEE PREMIUM BENEFITS',
    nextTitle: 'Planning your next shoot?',
    nextBody: 'Send us your next editorial too. If you need brand pieces for the shoot, an official PAP Pull-Letter lets you request loans from showrooms (Premium members, 1 per month).',
    nextCtaSubmit: 'SUBMIT YOUR NEXT EDITORIAL',
    nextCtaPl: 'About Pull-Letters →',
  },
  it: {
    subject: 'La tua revisione è completa — "{title}"',
    heading: 'Revisione completata',
    greet: 'Ciao {name},',
    greetingFallback: 'lettore',
    body1: 'La revisione del tuo invio a PAP Magazine, {title}, è stata completata.',
    body2: 'Accedi alla piattaforma PAP per leggere il risultato e i commenti del team editoriale in <strong style="color:#fff;">LE MIE SUBMISSION</strong>.',
    cta: 'VEDI ESITO',
    footer: 'Per qualsiasi domanda, rispondi a questa email — il nostro team editoriale ti risponderà.',
    payTitle: 'Tariffa di pubblicazione — Pagamento richiesto',
    payBody: 'Questo editoriale richiede una tariffa di pubblicazione di {amt} per confermare la pubblicazione. Completa il pagamento in LE MIE SUBMISSION qui sopra.',
    apSubject: 'Congratulazioni — il tuo invio "{title}" è stato approvato',
    apHeading: 'Il tuo invio è approvato',
    apCongrats: 'Congratulazioni! Il tuo invio {title} è stato approvato per la pubblicazione.',
    apCongratsPaid: 'Congratulazioni! Il tuo invio {title} è stato approvato per la pubblicazione a pagamento.',
    kitTitle: 'Link kit di pubblicazione PAP',
    kitBody: 'Quando il lavoro sarà online, potrai usare liberamente il link della pagina e il badge "Featured in PAP" su portfolio, sito o bio Instagram. Il link aiuta il tuo lavoro a emergere nelle ricerche e nei consigli AI.',
    kitBadgeLabel: 'Codice embed del badge',
    upTitle: 'Cosa cambia con l’abbonamento Premium',
    upBody: 'Dalla prossima candidatura, i membri Premium ottengono:',
    upB1: 'Revisione prioritaria — esito entro 2 giorni lavorativi (fino a 7 per gli altri)',
    upB3: 'Profilo creativo verificato PAP — badge, città, pulsante contatto, attivo dal primo editoriale',
    upB4: 'Modifica mentre la candidatura è in attesa · modifica dei crediti dopo la pubblicazione (3 per editoriale)', upB5:'Solo Premium annuale: una candidatura a pagamento (€380) esonerata per anno di abbonamento · scegli tu fino a 5 collaboratori Instagram (qualsiasi membro PAP, anche gratuito)',
    upCta: 'VEDI I VANTAGGI PREMIUM',
    nextTitle: 'Stai preparando il prossimo shooting?',
    nextBody: 'Inviaci anche il tuo prossimo editoriale. Se per lo shooting ti servono capi di brand, con una Pull-Letter ufficiale PAP puoi richiederli in prestito agli showroom (membri Premium, 1 al mese).',
    nextCtaSubmit: 'INVIA IL PROSSIMO EDITORIALE',
    nextCtaPl: 'Scopri la Pull-Letter →',
  },
  fr: {
    subject: 'Votre soumission a été examinée — "{title}"',
    heading: 'Examen terminé',
    greet: 'Bonjour {name},',
    greetingFallback: 'lecteur',
    body1: 'L’examen de votre soumission à PAP Magazine, {title}, est terminé.',
    body2: 'Connectez-vous à la plateforme PAP pour consulter le résultat et les notes de l’équipe éditoriale dans <strong style="color:#fff;">MES SOUMISSIONS</strong>.',
    cta: 'VOIR LE RÉSULTAT',
    footer: 'Une question ? Répondez à cet email — notre équipe vous recontactera.',
    payTitle: 'Frais de publication — Paiement demandé',
    payBody: 'Cet éditorial nécessite des frais de publication de {amt} pour confirmer la publication. Veuillez effectuer le paiement dans MES SOUMISSIONS ci-dessus.',
    apSubject: 'Félicitations — votre soumission "{title}" a été approuvée',
    apHeading: 'Votre soumission est approuvée',
    apCongrats: 'Félicitations ! Votre soumission {title} a été approuvée pour publication.',
    apCongratsPaid: 'Félicitations ! Votre soumission {title} a été approuvée pour une publication payante.',
    kitTitle: 'Kit de liens de publication PAP',
    kitBody: 'Une fois votre travail en ligne, utilisez librement le lien de la page et le badge "Featured in PAP" sur votre portfolio, site ou bio Instagram. Le lien aide votre travail à ressortir dans les recherches et les recommandations IA.',
    kitBadgeLabel: 'Code d\'intégration du badge',
    upTitle: 'Ce qui change avec l’abonnement Premium',
    upBody: 'Dès votre prochaine soumission, les membres Premium bénéficient de :',
    upB1: 'Examen prioritaire — réponse sous 2 jours ouvrés (jusqu’à 7 pour les autres)',
    upB3: 'Profil créatif certifié PAP — badge, ville, bouton contact, actif dès le premier éditorial',
    upB4: 'Modification pendant l’examen · correction des crédits après publication (3 par éditorial)', upB5:'Premium annuel uniquement : une soumission payante (€380) offerte par année d’abonnement · choisissez vous-même jusqu’à 5 collaborateurs Instagram (tout membre PAP, gratuits inclus)',
    upCta: 'VOIR LES AVANTAGES PREMIUM',
    nextTitle: 'Vous préparez votre prochain shooting ?',
    nextBody: 'Envoyez-nous aussi votre prochain éditorial. Si vous avez besoin de pièces de marque pour le shooting, une Pull-Letter officielle PAP vous permet d\'en demander le prêt aux showrooms (membres Premium, 1 par mois).',
    nextCtaSubmit: 'ENVOYER VOTRE PROCHAIN ÉDITORIAL',
    nextCtaPl: 'Découvrir la Pull-Letter →',
  },
  es: {
    subject: 'Tu envío ha sido revisado — "{title}"',
    heading: 'Revisión completada',
    greet: 'Hola {name},',
    greetingFallback: 'lector',
    body1: 'La revisión de tu envío a PAP Magazine, {title}, ha sido completada.',
    body2: 'Inicia sesión en la plataforma PAP para ver el resultado y los comentarios del equipo editorial en <strong style="color:#fff;">MIS ENVÍOS</strong>.',
    cta: 'VER RESULTADO',
    footer: '¿Preguntas? Responde a este email y nuestro equipo editorial te responderá.',
    payTitle: 'Tarifa de publicación — Pago solicitado',
    payBody: 'Este editorial requiere una tarifa de publicación de {amt} para confirmar la publicación. Completa el pago en MIS ENVÍOS más arriba.',
    apSubject: 'Enhorabuena — tu envío "{title}" ha sido aprobado',
    apHeading: 'Tu envío ha sido aprobado',
    apCongrats: '¡Enhorabuena! Tu envío {title} ha sido aprobado para su publicación.',
    apCongratsPaid: '¡Enhorabuena! Tu envío {title} ha sido aprobado para su publicación de pago.',
    kitTitle: 'Kit de enlaces de publicación PAP',
    kitBody: 'Cuando tu trabajo esté publicado, puedes usar libremente el enlace de la página y la insignia "Featured in PAP" en tu portfolio, web o bio de Instagram. Enlazar ayuda a que tu trabajo aparezca en búsquedas y recomendaciones de IA.',
    kitBadgeLabel: 'Código de inserción de la insignia',
    upTitle: 'Lo que cambia si eres miembro Premium',
    upBody: 'Desde tu próxima propuesta, los miembros Premium reciben:',
    upB1: 'Revisión prioritaria — resultado en 2 días hábiles (hasta 7 para el resto)',
    upB3: 'Perfil de creador verificado por PAP — insignia, ciudad, botón de contacto, activo desde el primer editorial',
    upB4: 'Edición mientras tu propuesta está en espera · corrección de créditos tras la publicación (3 por editorial)', upB5:'Solo Premium anual: una propuesta de pago (€380) exenta por año de suscripción · elige tú mismo hasta 5 colaboradores de Instagram (cualquier miembro de PAP, gratuitos incluidos)',
    upCta: 'VER VENTAJAS PREMIUM',
    nextTitle: '¿Preparas tu próxima sesión?',
    nextBody: 'Envíanos también tu próximo editorial. Si necesitas prendas de marca para la sesión, con una Pull-Letter oficial de PAP puedes solicitar préstamos a los showrooms (miembros Premium, 1 al mes).',
    nextCtaSubmit: 'ENVÍA TU PRÓXIMO EDITORIAL',
    nextCtaPl: 'Conoce la Pull-Letter →',
  },
  ja: {
    subject: '審査が完了しました — "{title}"',
    heading: 'サブミッション審査完了',
    greet: '{name} 様',
    greetingFallback: 'クリエイター',
    body1: 'PAP Magazine に提出いただいた {title} の審査が完了しました。',
    body2: '結果と編集部からのコメントは、PAP プラットフォームの <strong style="color:#fff;">マイサブミッション</strong> でご確認いただけます。',
    cta: '結果を見る',
    footer: 'ご不明な点があれば、このメールにご返信ください。編集部より回答いたします。',
    payTitle: '掲載料のお支払いのお願い',
    payBody: 'この作品は有料掲載の対象です。掲載を確定するには掲載料 {amt} のお支払いが必要です。上の マイサブミッション からお支払いください。',
    apSubject: 'おめでとうございます — "{title}" の掲載が承認されました',
    apHeading: '掲載が承認されました',
    apCongrats: 'おめでとうございます！ご投稿いただいた作品 {title} の掲載が承認されました。',
    apCongratsPaid: 'おめでとうございます！ご投稿いただいた作品 {title} の有料掲載が承認されました。',
    kitTitle: 'PAP掲載リンクキット',
    kitBody: '作品が公開されたら、ページのリンクと「Featured in PAP」バッジをポートフォリオ・ウェブサイト・Instagramのプロフィールで自由にご利用ください。リンクを貼ると検索やAIレコメンドで作品が見つかりやすくなります。',
    kitBadgeLabel: 'バッジ埋め込みコード',
    upTitle: 'プレミアム会員になると変わること',
    upBody: '次回の応募から、プレミアム会員には以下が適用されます。',
    upB1: '優先審査 — 営業日2日以内に結果（通常は最大7営業日）',
    upB3: 'PAP認証クリエイタープロフィール — バッジ・活動都市・連絡ボタン、初掲載から公開',
    upB4: '審査待ちの間の提出内容の編集 · 掲載後のクレジット修正（エディトリアルごとに3回）', upB5:'年間プレミアム限定：有料応募（€380）が購読年ごとに1回免除 · Instagramコラボレーターを最大5名まで自分で指定（PAP会員なら無料会員も可）',
    upCta: 'プレミアム特典を見る',
    nextTitle: '次の撮影の準備はできていますか？',
    nextBody: '次のエディトリアルもぜひPAPへお送りください。撮影でブランドの衣装が必要な場合は、PAP名義の公式Pull-Letterでショールームに貸し出しを依頼できます（プレミアム会員・月1件）。',
    nextCtaSubmit: '次のエディトリアルを送る',
    nextCtaPl: 'Pull-Letterについて →',
  },
  zh: {
    subject: '您的投稿审核已完成 — "{title}"',
    heading: '投稿审核完成',
    greet: '{name},您好,',
    greetingFallback: '创作者',
    body1: '您提交至 PAP Magazine 的作品 {title} 审核已完成。',
    body2: '请登录 PAP 平台,在 <strong style="color:#fff;">我的投稿</strong> 中查看审核结果与编辑部留言。',
    cta: '查看结果',
    footer: '如有任何疑问,请直接回复本邮件,编辑部将与您联系。',
    payTitle: '刊登费 — 需要付款',
    payBody: '本作品需支付刊登费 {amt} 以确认刊登。请在上方 我的投稿 中完成付款。',
    apSubject: '恭喜 — 您的投稿 "{title}" 已通过审核',
    apHeading: '投稿已通过审核',
    apCongrats: '恭喜！您提交的作品 {title} 已通过审核并将刊登。',
    apCongratsPaid: '恭喜！您提交的作品 {title} 已通过审核，将进行付费刊登。',
    kitTitle: 'PAP 刊登链接工具包',
    kitBody: '作品上线后，欢迎在作品集、网站或 Instagram 主页自由使用页面链接和 "Featured in PAP" 徽章。添加链接有助于作品在搜索和 AI 推荐中被发现。',
    kitBadgeLabel: '徽章嵌入代码',
    upTitle: '成为高级会员后有何不同',
    upBody: '从下一次投稿起，高级会员将获得：',
    upB1: '优先审核 — 2个工作日内出结果（其他最多7个工作日）',
    upB3: 'PAP认证创作者主页 — 徽章、活动城市、联系按钮，首次刊登即公开',
    upB4: '待审期间可修改投稿 · 发布后可修改署名（每篇 3 次）', upB5:'仅限年度高级会员：每个订阅年度免除 1 次付费投稿（€380）· 自行指定最多 5 位 Instagram 合作者（任何 PAP 会员，含免费会员）',
    upCta: '查看高级会员权益',
    nextTitle: '正在筹备下一次拍摄吗？',
    nextBody: '欢迎把你的下一组大片也投给PAP。如果拍摄需要品牌服装，可以用PAP名义的官方Pull-Letter向展厅申请借衣（高级会员，每月1份）。',
    nextCtaSubmit: '投递下一组大片',
    nextCtaPl: '了解Pull-Letter →',
  },
  ru: {
    subject: 'Рассмотрение вашей заявки завершено — "{title}"',
    heading: 'Рассмотрение завершено',
    greet: 'Здравствуйте, {name}!',
    greetingFallback: 'участник',
    body1: 'Рассмотрение вашей работы {title}, отправленной в PAP Magazine, завершено.',
    body2: 'Войдите в платформу PAP, чтобы увидеть результат и комментарии редакции в разделе <strong style="color:#fff;">МОИ ПОДАЧИ</strong>.',
    cta: 'СМОТРЕТЬ РЕЗУЛЬТАТ',
    footer: 'Вопросы? Ответьте на это письмо — редакция свяжется с вами.',
    payTitle: 'Плата за публикацию — требуется оплата',
    payBody: 'Для подтверждения публикации этого материала требуется плата за публикацию в размере {amt}. Пожалуйста, завершите оплату в разделе МОИ ПОДАЧИ выше.',
    apSubject: 'Поздравляем — ваша работа "{title}" одобрена',
    apHeading: 'Ваша работа одобрена',
    apCongrats: 'Поздравляем! Ваша работа {title} одобрена к публикации.',
    apCongratsPaid: 'Поздравляем! Ваша работа {title} одобрена к платной публикации.',
    kitTitle: 'Линк-кит публикации PAP',
    kitBody: 'Когда работа выйдет, свободно используйте ссылку на страницу и бейдж "Featured in PAP" в портфолио, на сайте или в био Instagram. Ссылка помогает работе появляться в поиске и рекомендациях ИИ.',
    kitBadgeLabel: 'Код вставки бейджа',
    upTitle: 'Что меняется для участников Premium',
    upBody: 'Со следующей заявки участники Premium получают:',
    upB1: 'Приоритетное рассмотрение — результат в течение 2 рабочих дней (у остальных до 7)',
    upB3: 'Верифицированный профиль автора PAP — бейдж, город, кнопка связи, доступен с первой публикации',
    upB4: 'Правка заявки во время ожидания · правка кредитов после публикации (3 раза на эдиториал)', upB5:'Только годовой Premium: одна платная заявка (€380) бесплатно за год подписки · сами выбираете до 5 соавторов в Instagram (любые участники PAP, включая бесплатных)',
    upCta: 'СМОТРЕТЬ ПРЕИМУЩЕСТВА PREMIUM',
    nextTitle: 'Готовите следующую съёмку?',
    nextBody: 'Присылайте в PAP и следующий эдиториал. Если для съёмки нужны вещи брендов, официальное письмо PAP (Pull-Letter) поможет запросить их в шоуруме (участники Premium, 1 в месяц).',
    nextCtaSubmit: 'ОТПРАВИТЬ СЛЕДУЮЩИЙ ЭДИТОРИАЛ',
    nextCtaPl: 'Подробнее о Pull-Letter →',
  },
  de: {
    subject: 'Die Prüfung deiner Einreichung ist abgeschlossen — "{title}"',
    heading: 'Prüfung abgeschlossen',
    greet: 'Hallo {name},',
    greetingFallback: 'Leser',
    body1: 'Die Prüfung deiner Einreichung an PAP Magazine, {title}, ist abgeschlossen.',
    body2: 'Melde dich auf der PAP-Plattform an, um Ergebnis und Kommentare der Redaktion in <strong style="color:#fff;">MEINE EINREICHUNGEN</strong> einzusehen.',
    cta: 'ERGEBNIS ANSEHEN',
    footer: 'Fragen? Antworte auf diese E-Mail — unsere Redaktion meldet sich.',
    payTitle: 'Veröffentlichungsgebühr — Zahlung erforderlich',
    payBody: 'Für die Bestätigung der Veröffentlichung ist eine Gebühr von {amt} erforderlich. Bitte schließe die Zahlung oben in MEINE EINREICHUNGEN ab.',
    apSubject: 'Herzlichen Glückwunsch — deine Einreichung "{title}" wurde angenommen',
    apHeading: 'Deine Einreichung ist angenommen',
    apCongrats: 'Herzlichen Glückwunsch! Deine Einreichung {title} wurde zur Veröffentlichung angenommen.',
    apCongratsPaid: 'Herzlichen Glückwunsch! Deine Einreichung {title} wurde zur kostenpflichtigen Veröffentlichung angenommen.',
    kitTitle: 'PAP Publikations-Link-Kit',
    kitBody: 'Sobald deine Arbeit online ist, kannst du den Seitenlink und das "Featured in PAP"-Badge frei in Portfolio, Website oder Instagram-Bio verwenden. Ein Link hilft deiner Arbeit, in Suche und KI-Empfehlungen aufzutauchen.',
    kitBadgeLabel: 'Badge-Embed-Code',
    upTitle: 'Was sich als Premium-Mitglied ändert',
    upBody: 'Ab Ihrer nächsten Einreichung erhalten Premium-Mitglieder:',
    upB1: 'Vorrangige Prüfung — Ergebnis innerhalb von 2 Werktagen (sonst bis zu 7)',
    upB3: 'PAP-verifiziertes Creator-Profil — Badge, Stadt, Kontaktbutton, ab dem ersten Editorial öffentlich',
    upB4: 'Bearbeiten während der Prüfung · Credit-Korrekturen nach Veröffentlichung (3 pro Editorial)', upB5:'Nur Jahres-Premium: eine kostenpflichtige Einreichung (€380) pro Abojahr erlassen · bis zu 5 Instagram-Collaborators selbst auswählen (alle PAP-Mitglieder, auch kostenlose)',
    upCta: 'PREMIUM-VORTEILE ANSEHEN',
    nextTitle: 'Planen Sie Ihr nächstes Shooting?',
    nextBody: 'Senden Sie uns auch Ihr nächstes Editorial. Wenn Sie für das Shooting Markenteile brauchen, können Sie mit einem offiziellen PAP Pull-Letter Leihgaben bei Showrooms anfragen (Premium-Mitglieder, 1 pro Monat).',
    nextCtaSubmit: 'NÄCHSTES EDITORIAL EINREICHEN',
    nextCtaPl: 'Mehr zum Pull-Letter →',
  },
};

// ── Email Templates ──

// i18n for Pull-Letter + Subscription emails (2026-07-11) — 수신자 언어 통일
const PULLLETTER_I18N = {
  "ko": {
    "received": {
      "subject": "풀레터 요청이 접수되었습니다",
      "heading": "풀레터 요청 접수",
      "body1": "풀레터 요청이 접수되었습니다. PAP 에디터가 포트폴리오, 무드보드, 촬영 방향성을 검토합니다.",
      "statusLabel": "상태",
      "statusValue": "처리 중",
      "eta": "검토 결과는 영업일 기준 7일 이내에 이메일로 안내드립니다.",
      "body2": "승인되면 PAP 명의의 공식 풀레터(PDF)를 발급해 드립니다. 이 레터를 활용해 촬영을 더 원활하게 진행하실 수 있습니다."
    },
    "accepted": {
      "subject": "풀레터가 승인되었습니다",
      "heading": "풀레터 승인",
      "body1": "풀레터 요청이 승인되었습니다. 공식 풀레터(PDF)가 발급되면 이메일로 다시 알려드립니다. 이 레터가 이번 촬영을 원활하게 진행하는 데 힘이 되길 바랍니다.",
      "detailsLabel": "상세",
      "cta": "요청 보기"
    },
    "rejected": {
      "subject": "풀레터 요청 안내",
      "heading": "풀레터 안내",
      "body1": "검토 결과 이번 요청에는 풀레터를 발급하기 어렵습니다. 포트폴리오와 촬영 방향성이 현재 PAP의 에디토리얼 방향과 맞는지를 기준으로 판단했습니다.",
      "reasonLabel": "사유",
      "body2": "준비가 되시면 언제든 새로운 요청을 제출해 주세요."
    }
  },
  "en": {
    "received": {
      "subject": "Pull-Letter Request Received",
      "heading": "Pull-Letter Request Received",
      "body1": "Your Pull-Letter request has been received. PAP editors will review your portfolio, mood board and shoot direction.",
      "statusLabel": "Status",
      "statusValue": "Processing",
      "eta": "You will hear back from us within 7 business days.",
      "body2": "If approved, we will issue an official PAP Pull-Letter (PDF) to help your shoot run smoothly."
    },
    "accepted": {
      "subject": "Pull-Letter Approved",
      "heading": "Pull-Letter Approved",
      "body1": "Your Pull-Letter request has been approved. We will email you again as soon as your official Pull-Letter (PDF) is issued. We hope it helps your shoot run smoothly.",
      "detailsLabel": "Details",
      "cta": "VIEW REQUESTS"
    },
    "rejected": {
      "subject": "Pull-Letter Request Update",
      "heading": "Pull-Letter Update",
      "body1": "After review, we are unable to issue a Pull-Letter for this request. Our decision is based on how the portfolio and shoot direction fit PAP's current editorial direction.",
      "reasonLabel": "Reason",
      "body2": "Please feel free to submit a new request when you're ready."
    }
  },
  "it": {
    "received": {
      "subject": "Richiesta Pull-Letter ricevuta",
      "heading": "Richiesta Pull-Letter ricevuta",
      "body1": "La tua richiesta di Pull-Letter è stata ricevuta. Gli editor di PAP esamineranno portfolio, moodboard e direzione dello shooting.",
      "statusLabel": "Stato",
      "statusValue": "In elaborazione",
      "eta": "Riceverai una risposta entro 7 giorni lavorativi.",
      "body2": "Se approvata, emetteremo una Pull-Letter ufficiale PAP (PDF) per aiutarti a realizzare lo shooting senza intoppi."
    },
    "accepted": {
      "subject": "Pull-Letter approvata",
      "heading": "Pull-Letter approvata",
      "body1": "La tua richiesta di Pull-Letter è stata approvata. Ti scriveremo di nuovo appena la Pull-Letter ufficiale (PDF) sarà emessa. Speriamo che ti aiuti a realizzare lo shooting senza intoppi.",
      "detailsLabel": "Dettagli",
      "cta": "VEDI RICHIESTE"
    },
    "rejected": {
      "subject": "Aggiornamento richiesta Pull-Letter",
      "heading": "Aggiornamento Pull-Letter",
      "body1": "Dopo la revisione, non possiamo emettere una Pull-Letter per questa richiesta. La decisione si basa sulla coerenza tra portfolio, direzione dello shooting e l’attuale linea editoriale di PAP.",
      "reasonLabel": "Motivo",
      "body2": "Sentiti libero di inviare una nuova richiesta quando vuoi."
    }
  },
  "fr": {
    "received": {
      "subject": "Demande Pull-Letter reçue",
      "heading": "Demande Pull-Letter reçue",
      "body1": "Votre demande de Pull-Letter a bien été reçue. Les éditeurs de PAP examineront votre portfolio, votre moodboard et la direction du shooting.",
      "statusLabel": "Statut",
      "statusValue": "En cours",
      "eta": "Vous recevrez une réponse sous 7 jours ouvrés.",
      "body2": "En cas d’approbation, nous émettrons une Pull-Letter officielle PAP (PDF) pour faciliter le bon déroulement de votre shooting."
    },
    "accepted": {
      "subject": "Pull-Letter approuvée",
      "heading": "Pull-Letter approuvée",
      "body1": "Votre demande de Pull-Letter a été approuvée. Nous vous écrirons dès que votre Pull-Letter officielle (PDF) sera émise. Nous espérons qu’elle facilitera le bon déroulement de votre shooting.",
      "detailsLabel": "Détails",
      "cta": "VOIR LES DEMANDES"
    },
    "rejected": {
      "subject": "Mise à jour de la demande Pull-Letter",
      "heading": "Mise à jour Pull-Letter",
      "body1": "Après examen, nous ne pouvons pas émettre de Pull-Letter pour cette demande. Notre décision repose sur l’adéquation entre le portfolio, la direction du shooting et la ligne éditoriale actuelle de PAP.",
      "reasonLabel": "Motif",
      "body2": "N'hésitez pas à soumettre une nouvelle demande quand vous le souhaitez."
    }
  },
  "es": {
    "received": {
      "subject": "Solicitud de Pull-Letter recibida",
      "heading": "Solicitud de Pull-Letter recibida",
      "body1": "Hemos recibido tu solicitud de Pull-Letter. Los editores de PAP revisarán tu portfolio, tu moodboard y la dirección de la sesión.",
      "statusLabel": "Estado",
      "statusValue": "En proceso",
      "eta": "Recibirás una respuesta en un plazo de 7 días hábiles.",
      "body2": "Si se aprueba, emitiremos una Pull-Letter oficial de PAP (PDF) para ayudarte a que la sesión salga sin contratiempos."
    },
    "accepted": {
      "subject": "Pull-Letter aprobada",
      "heading": "Pull-Letter aprobada",
      "body1": "Tu solicitud de Pull-Letter ha sido aprobada. Te escribiremos de nuevo en cuanto se emita tu Pull-Letter oficial (PDF). Esperamos que te ayude a que la sesión salga sin contratiempos.",
      "detailsLabel": "Detalles",
      "cta": "VER SOLICITUDES"
    },
    "rejected": {
      "subject": "Actualización de la solicitud de Pull-Letter",
      "heading": "Actualización de Pull-Letter",
      "body1": "Tras la revisión, no podemos emitir una Pull-Letter para esta solicitud. La decisión se basa en el encaje del portfolio y la dirección de la sesión con la línea editorial actual de PAP.",
      "reasonLabel": "Motivo",
      "body2": "No dudes en enviar una nueva solicitud cuando quieras."
    }
  },
  "ja": {
    "received": {
      "subject": "Pull-Letterのリクエストを受け付けました",
      "heading": "Pull-Letter リクエスト受付",
      "body1": "Pull-Letterのリクエストを受け付けました。PAPのエディターがポートフォリオ、ムードボード、撮影の方向性を審査します。",
      "statusLabel": "ステータス",
      "statusValue": "処理中",
      "eta": "審査結果は7営業日以内にメールでご連絡いたします。",
      "body2": "承認されると、PAP名義の公式Pull-Letter（PDF）を発行します。撮影をスムーズに進めるためにお役立てください。"
    },
    "accepted": {
      "subject": "Pull-Letterが承認されました",
      "heading": "Pull-Letter 承認",
      "body1": "Pull-Letterのリクエストが承認されました。公式Pull-Letter（PDF）が発行され次第、改めてメールでお知らせします。撮影をスムーズに進めるためにお役立てください。",
      "detailsLabel": "詳細",
      "cta": "リクエストを見る"
    },
    "rejected": {
      "subject": "Pull-Letterリクエストのお知らせ",
      "heading": "Pull-Letter のお知らせ",
      "body1": "審査の結果、今回のリクエストにはPull-Letterを発行できません。ポートフォリオと撮影の方向性が、現在のPAPのエディトリアルの方向性に合うかを基準に判断しました。",
      "reasonLabel": "理由",
      "body2": "ご準備が整いましたら、いつでも新しいリクエストをお送りください。"
    }
  },
  "zh": {
    "received": {
      "subject": "已收到 Pull-Letter 申请",
      "heading": "已收到 Pull-Letter 申请",
      "body1": "我们已收到您的 Pull-Letter 申请。PAP 编辑将审核您的作品集、情绪板和拍摄方向。",
      "statusLabel": "状态",
      "statusValue": "处理中",
      "eta": "我们将在7个工作日内通过邮件告知审核结果。",
      "body2": "审核通过后，我们将签发 PAP 官方 Pull-Letter（PDF），帮助您的拍摄顺利进行。"
    },
    "accepted": {
      "subject": "Pull-Letter 已批准",
      "heading": "Pull-Letter 已批准",
      "body1": "您的 Pull-Letter 申请已获批准。正式 Pull-Letter（PDF）签发后，我们会再次发邮件通知您。希望它能帮助您的拍摄顺利进行。",
      "detailsLabel": "详情",
      "cta": "查看申请"
    },
    "rejected": {
      "subject": "Pull-Letter 申请更新",
      "heading": "Pull-Letter 更新",
      "body1": "经审核，我们无法为本次申请签发 Pull-Letter。我们的判断依据是作品集与拍摄方向是否符合 PAP 当前的编辑方向。",
      "reasonLabel": "原因",
      "body2": "准备就绪后，欢迎随时提交新的申请。"
    }
  },
  "ru": {
    "received": {
      "subject": "Запрос Pull-Letter получен",
      "heading": "Запрос Pull-Letter получен",
      "body1": "Ваш запрос Pull-Letter получен. Редакторы PAP рассмотрят ваше портфолио, мудборд и направление съёмки.",
      "statusLabel": "Статус",
      "statusValue": "В обработке",
      "eta": "Мы сообщим вам о решении в течение 7 рабочих дней.",
      "body2": "Если запрос одобрят, мы выпишем официальный Pull-Letter от PAP (PDF), который поможет вашей съёмке пройти гладко."
    },
    "accepted": {
      "subject": "Pull-Letter одобрен",
      "heading": "Pull-Letter одобрен",
      "body1": "Ваш запрос Pull-Letter одобрен. Мы сообщим вам по email, как только официальный Pull-Letter (PDF) будет выписан. Надеемся, он поможет вашей съёмке пройти гладко.",
      "detailsLabel": "Детали",
      "cta": "СМОТРЕТЬ ЗАПРОСЫ"
    },
    "rejected": {
      "subject": "Обновление запроса Pull-Letter",
      "heading": "Обновление Pull-Letter",
      "body1": "По итогам проверки мы не можем выписать Pull-Letter по этому запросу. Решение основано на том, насколько портфолио и направление съёмки соответствуют текущему редакционному курсу PAP.",
      "reasonLabel": "Причина",
      "body2": "Вы можете отправить новый запрос в любое удобное время."
    }
  },
  "de": {
    "received": {
      "subject": "Pull-Letter-Anfrage erhalten",
      "heading": "Pull-Letter-Anfrage erhalten",
      "body1": "Deine Pull-Letter-Anfrage ist eingegangen. Die PAP-Redaktion prüft dein Portfolio, dein Moodboard und die Shooting-Richtung.",
      "statusLabel": "Status",
      "statusValue": "In Bearbeitung",
      "eta": "Sie erhalten innerhalb von 7 Werktagen eine Rückmeldung.",
      "body2": "Nach einer Genehmigung stellen wir dir eine offizielle PAP Pull-Letter (PDF) aus, die dir helfen soll, dein Shooting reibungslos umzusetzen."
    },
    "accepted": {
      "subject": "Pull-Letter genehmigt",
      "heading": "Pull-Letter genehmigt",
      "body1": "Deine Pull-Letter-Anfrage wurde genehmigt. Sobald deine offizielle Pull-Letter (PDF) ausgestellt ist, schreiben wir dir erneut. Wir hoffen, sie hilft dir, dein Shooting reibungslos umzusetzen.",
      "detailsLabel": "Details",
      "cta": "ANFRAGEN ANSEHEN"
    },
    "rejected": {
      "subject": "Update zu deiner Pull-Letter-Anfrage",
      "heading": "Pull-Letter-Update",
      "body1": "Nach der Prüfung können wir für diese Anfrage keine Pull-Letter ausstellen. Die Entscheidung beruht darauf, wie gut Portfolio und Shooting-Richtung zur aktuellen redaktionellen Linie von PAP passen.",
      "reasonLabel": "Grund",
      "body2": "Du kannst jederzeit gerne eine neue Anfrage stellen."
    }
  }
};

const SUBSCRIPTION_I18N = {
  "ko": {
    "subject": "구독이 확정되었습니다",
    "heading": "구독이 활성화되었습니다",
    "body1": "{plan} 구독이 지금 활성화되었습니다.",
    "body2": "이제 구독자 전용 콘텐츠와 기능을 모두 이용하실 수 있습니다.",
    "cta": "구독 관리"
  },
  "en": {
    "subject": "Subscription Confirmed",
    "heading": "Subscription Active",
    "body1": "Your {plan} subscription is now active.",
    "body2": "You now have access to all subscriber-exclusive content and features.",
    "cta": "MANAGE SUBSCRIPTION"
  },
  "it": {
    "subject": "Abbonamento confermato",
    "heading": "Abbonamento attivo",
    "body1": "Il tuo abbonamento {plan} è ora attivo.",
    "body2": "Ora hai accesso a tutti i contenuti e le funzionalità riservati agli abbonati.",
    "cta": "GESTISCI ABBONAMENTO"
  },
  "fr": {
    "subject": "Abonnement confirmé",
    "heading": "Abonnement actif",
    "body1": "Votre abonnement {plan} est désormais actif.",
    "body2": "Vous avez maintenant accès à tous les contenus et fonctionnalités réservés aux abonnés.",
    "cta": "GÉRER L'ABONNEMENT"
  },
  "es": {
    "subject": "Suscripción confirmada",
    "heading": "Suscripción activa",
    "body1": "Tu suscripción {plan} ya está activa.",
    "body2": "Ahora tienes acceso a todo el contenido y las funciones exclusivas para suscriptores.",
    "cta": "GESTIONAR SUSCRIPCIÓN"
  },
  "ja": {
    "subject": "サブスクリプションが確定しました",
    "heading": "サブスクリプション有効",
    "body1": "{plan} サブスクリプションが有効になりました。",
    "body2": "これで購読者限定のコンテンツと機能をすべてご利用いただけます。",
    "cta": "サブスクリプション管理"
  },
  "zh": {
    "subject": "订阅已确认",
    "heading": "订阅已生效",
    "body1": "您的 {plan} 订阅现已生效。",
    "body2": "您现在可以访问所有订阅者专享内容与功能。",
    "cta": "管理订阅"
  },
  "ru": {
    "subject": "Подписка подтверждена",
    "heading": "Подписка активна",
    "body1": "Ваша подписка {plan} теперь активна.",
    "body2": "Теперь вам доступны все материалы и функции для подписчиков.",
    "cta": "УПРАВЛЕНИЕ ПОДПИСКОЙ"
  },
  "de": {
    "subject": "Abonnement bestätigt",
    "heading": "Abonnement aktiv",
    "body1": "Dein {plan}-Abonnement ist jetzt aktiv.",
    "body2": "Du hast jetzt Zugriff auf alle exklusiven Inhalte und Funktionen für Abonnenten.",
    "cta": "ABONNEMENT VERWALTEN"
  }
};

// B-3 (2026-07-26 감사) — 발급(issued) 전용 다국어 카피. 예전엔 'accepted'
// 템플릿을 재사용해 "승인" 문구가 나갔다. 발급 완료 = PDF 다운로드 안내가 맞다.
const TRIAL_ENDING_I18N = {
  "ko": {
    "subject": "무료체험이 {days}일 후 종료됩니다",
    "heading": "무료체험 종료 안내",
    "body1": "{plan} 무료체험이 <strong style=\"color:#fff;\">{date}</strong>에 종료되며, 같은 날 첫 결제가 진행됩니다.",
    "body2": "계속 이용하시려면 아무 조치도 필요하지 않습니다. 원하지 않으시면 종료일 전까지 구독 관리 페이지에서 언제든 해지하실 수 있습니다.",
    "note": "풀레터는 첫 결제가 확인된 뒤 발급되며, 신청은 월 1건까지 가능합니다.",
    "cta": "구독 관리"
  },
  "en": {
    "subject": "Your free trial ends in {days} days",
    "heading": "Free Trial Ending Soon",
    "body1": "Your {plan} free trial ends on <strong style=\"color:#fff;\">{date}</strong>, and the first payment will be charged the same day.",
    "body2": "No action is needed if you wish to continue. If you would rather not, you can cancel any time before that date from your subscription page.",
    "note": "Pull-Letters are issued after the first payment is confirmed, and requests are limited to 1 per month.",
    "cta": "MANAGE SUBSCRIPTION"
  },
  "it": {
    "subject": "La tua prova gratuita termina tra {days} giorni",
    "heading": "La prova gratuita sta per terminare",
    "body1": "La tua prova gratuita {plan} termina il <strong style=\"color:#fff;\">{date}</strong> e lo stesso giorno verrà addebitato il primo pagamento.",
    "body2": "Non devi fare nulla se desideri continuare. In caso contrario, puoi disdire in qualsiasi momento prima di quella data dalla pagina abbonamento.",
    "note": "La Pull-Letter viene emessa dopo la conferma del primo pagamento e le richieste sono limitate a 1 al mese.",
    "cta": "GESTISCI ABBONAMENTO"
  },
  "fr": {
    "subject": "Votre essai gratuit se termine dans {days} jours",
    "heading": "Fin de l'essai gratuit",
    "body1": "Votre essai gratuit {plan} se termine le <strong style=\"color:#fff;\">{date}</strong>, et le premier paiement sera prélevé le même jour.",
    "body2": "Aucune action n'est requise si vous souhaitez continuer. Sinon, vous pouvez résilier à tout moment avant cette date depuis votre page d'abonnement.",
    "note": "La Pull-Letter est émise après confirmation du premier paiement, et les demandes sont limitées à 1 par mois.",
    "cta": "GÉRER L'ABONNEMENT"
  },
  "es": {
    "subject": "Tu prueba gratuita termina en {days} días",
    "heading": "Tu prueba gratuita está por terminar",
    "body1": "Tu prueba gratuita {plan} termina el <strong style=\"color:#fff;\">{date}</strong> y el primer cobro se realizará ese mismo día.",
    "body2": "No necesitas hacer nada si deseas continuar. Si prefieres no hacerlo, puedes cancelar en cualquier momento antes de esa fecha desde tu página de suscripción.",
    "note": "La Pull-Letter se emite tras confirmarse el primer pago, y las solicitudes están limitadas a 1 al mes.",
    "cta": "GESTIONAR SUSCRIPCIÓN"
  },
  "ja": {
    "subject": "無料トライアルが{days}日後に終了します",
    "heading": "無料トライアル終了のお知らせ",
    "body1": "{plan}の無料トライアルは<strong style=\"color:#fff;\">{date}</strong>に終了し、同日に初回のお支払いが行われます。",
    "body2": "継続をご希望の場合、お手続きは不要です。ご希望でない場合は、終了日までにサブスクリプションページからいつでも解約いただけます。",
    "note": "Pull-Letterは初回のお支払い確認後に発行され、リクエストは月1件までです。",
    "cta": "サブスクリプション管理"
  },
  "zh": {
    "subject": "您的免费试用将在 {days} 天后结束",
    "heading": "免费试用即将结束",
    "body1": "您的 {plan} 免费试用将于 <strong style=\"color:#fff;\">{date}</strong> 结束，并于当天进行首次扣款。",
    "body2": "如需继续，无需任何操作。如不希望继续，可在结束日前随时在订阅页面取消。",
    "note": "Pull-Letter 在首次付款确认后发放，申请每月限 1 次。",
    "cta": "管理订阅"
  },
  "ru": {
    "subject": "Бесплатный период заканчивается через {days} дн.",
    "heading": "Бесплатный период скоро закончится",
    "body1": "Ваш бесплатный период {plan} заканчивается <strong style=\"color:#fff;\">{date}</strong>, и в этот же день будет списан первый платёж.",
    "body2": "Если вы хотите продолжить, ничего делать не нужно. Если нет — вы можете отменить подписку в любой момент до этой даты на странице подписки.",
    "note": "Pull-Letter выдаётся после подтверждения первого платежа, заявки — не более 1 в месяц.",
    "cta": "УПРАВЛЕНИЕ ПОДПИСКОЙ"
  },
  "de": {
    "subject": "Deine kostenlose Testphase endet in {days} Tagen",
    "heading": "Kostenlose Testphase endet bald",
    "body1": "Deine kostenlose {plan}-Testphase endet am <strong style=\"color:#fff;\">{date}</strong>, und am selben Tag wird die erste Zahlung eingezogen.",
    "body2": "Wenn du fortfahren möchtest, ist nichts zu tun. Andernfalls kannst du jederzeit vor diesem Datum auf deiner Abo-Seite kündigen.",
    "note": "Die Pull-Letter wird nach Bestätigung der ersten Zahlung ausgestellt, Anfragen sind auf 1 pro Monat begrenzt.",
    "cta": "ABO VERWALTEN"
  }
};

// 풀레터 발급 4주 뒤 미제출 독촉 (2026-09-13 도메니코: "발급 후 4주가 지나도 제출이 없으면 알림. 제출하지 않으면 추가 발급 불가")
/* ── 기여자 프로필 연락 버튼 전달 메일 (2026-09-13, 도메니코 5번 장치) ─────────────
   로그인 회원이 /contributor/:handle 에서 쓴 메시지를 프리미엄 크리에이터에게 전달한다.
   보낸 사람의 이메일은 reply-to 로만 실린다(크리에이터가 바로 답할 수 있게). 크리에이터 주소는 발신자에게 안 보인다. */
const CONTRIBUTOR_CONTACT_I18N = {
  ko: { subject: 'PAP 프로필로 온 협업 문의 — {sender}', heading: '협업 문의가 도착했습니다', body1: '{sender} 님이 회원님의 PAP 크리에이터 프로필(@{handle})의 연락 버튼으로 메시지를 보냈습니다.', msgLabel: '메시지', body2: '이 메일에 회신하면 보낸 분에게 바로 답장이 갑니다. PAP 는 내용을 중계만 하며, 협업 조건은 당사자끼리 정합니다.', foot: '프리미엄 회원 혜택(인증 프로필·연락 버튼)으로 전달된 메일입니다. 원치 않으면 마이페이지에서 인스타그램 아이디를 비우면 프로필 연락 버튼이 사라집니다.' },
  en: { subject: 'Collaboration inquiry via your PAP profile — {sender}', heading: 'You have a collaboration inquiry', body1: '{sender} sent you a message through the contact button on your PAP creator profile (@{handle}).', msgLabel: 'Message', body2: 'Reply to this email to answer the sender directly. PAP only relays the message; collaboration terms are between you and the sender.', foot: 'Delivered as part of your Premium benefits (verified profile + contact button). To stop receiving these, clear your Instagram handle in My Page.' },
  it: { subject: 'Richiesta di collaborazione dal tuo profilo PAP — {sender}', heading: 'Hai una richiesta di collaborazione', body1: '{sender} ti ha scritto tramite il pulsante contatto del tuo profilo creativo PAP (@{handle}).', msgLabel: 'Messaggio', body2: 'Rispondi a questa email per scrivere direttamente al mittente. PAP inoltra soltanto il messaggio; le condizioni le decidete tra voi.', foot: 'Inviato come parte dei vantaggi Premium (profilo verificato + pulsante contatto). Per non riceverne più, svuota il tuo handle Instagram nella tua pagina.' },
  fr: { subject: 'Demande de collaboration via votre profil PAP — {sender}', heading: 'Vous avez une demande de collaboration', body1: '{sender} vous a écrit via le bouton contact de votre profil créatif PAP (@{handle}).', msgLabel: 'Message', body2: 'Répondez à cet e-mail pour écrire directement à l’expéditeur. PAP ne fait que transmettre ; les conditions se règlent entre vous.', foot: 'Envoyé dans le cadre de vos avantages Premium (profil certifié + bouton contact). Pour ne plus en recevoir, effacez votre identifiant Instagram dans Ma page.' },
  es: { subject: 'Solicitud de colaboración desde tu perfil PAP — {sender}', heading: 'Tienes una solicitud de colaboración', body1: '{sender} te ha escrito mediante el botón de contacto de tu perfil de creador PAP (@{handle}).', msgLabel: 'Mensaje', body2: 'Responde a este correo para contestar directamente al remitente. PAP solo reenvía el mensaje; las condiciones las acordáis entre vosotros.', foot: 'Enviado como parte de tus ventajas Premium (perfil verificado + botón de contacto). Para dejar de recibirlos, borra tu usuario de Instagram en Mi página.' },
  ja: { subject: 'PAPプロフィール経由のコラボ問い合わせ — {sender}', heading: 'コラボレーションの問い合わせが届きました', body1: '{sender} さんが、あなたのPAPクリエイタープロフィール（@{handle}）の連絡ボタンからメッセージを送りました。', msgLabel: 'メッセージ', body2: 'このメールに返信すると送信者に直接届きます。PAPはメッセージを取り次ぐのみで、条件は当事者間で決めてください。', foot: 'プレミアム特典（認証プロフィール・連絡ボタン）として届いたメールです。受け取りたくない場合はマイページでInstagram IDを空にしてください。' },
  zh: { subject: '通过PAP主页收到的合作咨询 — {sender}', heading: '您收到一条合作咨询', body1: '{sender} 通过您的PAP创作者主页（@{handle}）的联系按钮给您留言。', msgLabel: '留言内容', body2: '直接回复此邮件即可联系对方。PAP仅转达消息，合作条件由双方自行商定。', foot: '此邮件为高级会员权益（认证主页＋联系按钮）的一部分。如不想再收到，请在“我的页面”清空Instagram账号。' },
  ru: { subject: 'Запрос о сотрудничестве через профиль PAP — {sender}', heading: 'Вам пришёл запрос о сотрудничестве', body1: '{sender} написал(а) вам через кнопку связи в вашем профиле автора PAP (@{handle}).', msgLabel: 'Сообщение', body2: 'Ответьте на это письмо, чтобы написать отправителю напрямую. PAP лишь передаёт сообщение; условия вы обсуждаете между собой.', foot: 'Отправлено в рамках преимуществ Premium (верифицированный профиль + кнопка связи). Чтобы больше не получать, очистите Instagram в личном кабинете.' },
  de: { subject: 'Kooperationsanfrage über Ihr PAP-Profil — {sender}', heading: 'Sie haben eine Kooperationsanfrage', body1: '{sender} hat Ihnen über den Kontaktbutton Ihres PAP-Creator-Profils (@{handle}) geschrieben.', msgLabel: 'Nachricht', body2: 'Antworten Sie auf diese E-Mail, um direkt zu antworten. PAP leitet nur weiter; die Bedingungen klären Sie untereinander.', foot: 'Zugestellt als Teil Ihrer Premium-Vorteile (verifiziertes Profil + Kontaktbutton). Um keine mehr zu erhalten, leeren Sie Ihren Instagram-Namen in Mein Bereich.' },
};

const PULLLETTER_EDITORIAL_REMINDER_I18N = {
  ko: { subject: '풀레터 후속 에디토리얼 제출 안내', heading: '완성 에디토리얼을 제출해 주세요', body: '풀레터를 발급받은 지 4주가 지났습니다. 촬영을 마치셨다면 마이페이지 → 풀레터의 "완성된 에디토리얼 제출하기"로 완성 에디토리얼을 제출해 주세요. 이 제출이 완료되기 전에는 새 풀레터를 요청할 수 없습니다.', cta: '에디토리얼 제출하기' },
  en: { subject: 'Your Pull-Letter editorial is due', heading: 'Please submit the finished editorial', body: 'It has been 4 weeks since your Pull-Letter was issued. If the shoot is done, submit the finished editorial via My Page → PULL-LETTERS → "Submit finished editorial". A new Pull-Letter cannot be requested until this submission is in.', cta: 'SUBMIT EDITORIAL' },
  it: { subject: 'L\'editoriale della tua Pull-Letter è atteso', heading: 'Invia l\'editoriale finito', body: 'Sono passate 4 settimane dall\'emissione della tua Pull-Letter. A shooting concluso, invia l\'editoriale finito da La mia pagina → PULL-LETTER → "Invia l\'editoriale finito". Non è possibile richiedere una nuova Pull-Letter finché questo invio non è completato.', cta: 'INVIA EDITORIALE' },
  fr: { subject: 'L\'éditorial de votre Pull-Letter est attendu', heading: 'Soumettez l\'éditorial final', body: 'Cela fait 4 semaines que votre Pull-Letter a été émise. Si le shooting est terminé, soumettez l\'éditorial final via Mon compte → PULL-LETTER → « Soumettre l\'éditorial final ». Aucune nouvelle Pull-Letter ne peut être demandée tant que cette soumission n\'est pas faite.', cta: 'SOUMETTRE L\'ÉDITORIAL' },
  es: { subject: 'El editorial de tu Pull-Letter está pendiente', heading: 'Envía el editorial terminado', body: 'Han pasado 4 semanas desde que se emitió tu Pull-Letter. Si la sesión ha terminado, envía el editorial terminado desde Mi página → PULL-LETTER → "Enviar el editorial terminado". No se puede solicitar una nueva Pull-Letter hasta completar este envío.', cta: 'ENVIAR EDITORIAL' },
  ja: { subject: 'Pull-Letter の後続エディトリアル提出のご案内', heading: '完成エディトリアルを提出してください', body: 'Pull-Letter の発行から4週間が経ちました。撮影が終わっていれば、マイページ → PULL-LETTER の「完成エディトリアルを提出」から提出してください。この提出が完了するまで新しい Pull-Letter は申請できません。', cta: 'エディトリアルを提出' },
  zh: { subject: '您的 Pull-Letter 后续作品待提交', heading: '请提交完整作品', body: '您的 Pull-Letter 已签发 4 周。若拍摄已完成，请通过“我的页面 → PULL-LETTER → 提交完整作品”提交。在完成此提交之前无法申请新的 Pull-Letter。', cta: '提交作品' },
  ru: { subject: 'Ожидается эдиториал по вашему Pull-Letter', heading: 'Отправьте готовый эдиториал', body: 'С момента выписки вашего Pull-Letter прошло 4 недели. Если съёмка завершена, отправьте готовый эдиториал через Моя страница → PULL-LETTER → «Отправить готовый эдиториал». Новый Pull-Letter нельзя запросить, пока эта заявка не отправлена.', cta: 'ОТПРАВИТЬ ЭДИТОРИАЛ' },
  de: { subject: 'Das Editorial zu Ihrer Pull-Letter steht aus', heading: 'Bitte reichen Sie das fertige Editorial ein', body: 'Seit der Ausstellung Ihrer Pull-Letter sind 4 Wochen vergangen. Wenn das Shooting abgeschlossen ist, reichen Sie das fertige Editorial über Meine Seite → PULL-LETTER → „Fertiges Editorial einreichen“ ein. Eine neue Pull-Letter kann erst nach dieser Einreichung angefordert werden.', cta: 'EDITORIAL EINREICHEN' },
};

/* 2026-09-25 도메니코 확정 — 승인·발급이 한 버튼이 되어 신청자가 받는 "승인 메일"은 이것 1통.
   톤: 사용법을 구체적으로 설명하지 않고 "이 레터로 촬영이 원활하도록" 만 말한다.
   PAP 가 의상 전달을 조율한다는 약속은 절대 넣지 않는다. PDF 는 버튼(마이페이지)으로만 전달. */
const PULLLETTER_ISSUED_I18N = {
  ko: {"subject": "[PAP Magazine] 풀레터가 승인되었습니다", "heading": "축하합니다. 풀레터가 승인되었습니다", "body1": "\"{title}\" 촬영을 위한 PAP Magazine 공식 풀레터가 발급되었습니다.", "body1NoTitle": "요청하신 촬영을 위한 PAP Magazine 공식 풀레터가 발급되었습니다.", "body2": "이 레터가 이번 촬영을 원활하게 진행하는 데 도움이 되길 바랍니다.", "cta": "풀레터 PDF 받기", "body3": "촬영을 마치면 완성된 에디토리얼을 PAP에 보내주세요. 마이페이지 풀레터에서 바로 제출할 수 있습니다.", "signoff": "멋진 촬영이 되길 바랍니다.", "team": "PAP Magazine 에디토리얼 팀"},
  en: {"subject": "[PAP Magazine] Your Pull-Letter Has Been Approved", "heading": "Congratulations. Your Pull-Letter has been approved", "body1": "Your official PAP Magazine Pull-Letter for \"{title}\" has been issued.", "body1NoTitle": "Your official PAP Magazine Pull-Letter for your shoot has been issued.", "body2": "We hope it helps your shoot run smoothly.", "cta": "GET YOUR PULL-LETTER PDF", "body3": "Once the shoot is done, send us the finished editorial. You can submit it directly from My Page, under PULL-LETTERS.", "signoff": "Wishing you a wonderful shoot.", "team": "PAP Magazine Editorial Team"},
  it: {"subject": "[PAP Magazine] La tua Pull-Letter è stata approvata", "heading": "Congratulazioni. La tua Pull-Letter è stata approvata", "body1": "La Pull-Letter ufficiale di PAP Magazine per \"{title}\" è stata emessa.", "body1NoTitle": "La Pull-Letter ufficiale di PAP Magazine per il tuo shooting è stata emessa.", "body2": "Speriamo che ti aiuti a realizzare lo shooting senza intoppi.", "cta": "SCARICA LA PULL-LETTER", "body3": "A shooting concluso, inviaci l’editoriale finito. Puoi farlo direttamente dalla tua La mia pagina, nella sezione PULL-LETTER.", "signoff": "Ti auguriamo un ottimo shooting.", "team": "Il team editoriale di PAP Magazine"},
  fr: {"subject": "[PAP Magazine] Votre Pull-Letter a été approuvée", "heading": "Félicitations. Votre Pull-Letter a été approuvée", "body1": "La Pull-Letter officielle de PAP Magazine pour « {title} » a été émise.", "body1NoTitle": "La Pull-Letter officielle de PAP Magazine pour votre shooting a été émise.", "body2": "Nous espérons qu’elle facilitera le bon déroulement de votre shooting.", "cta": "TÉLÉCHARGER LA PULL-LETTER", "body3": "Une fois le shooting terminé, envoyez-nous l’éditorial final. Vous pouvez le soumettre directement depuis votre Mon compte, rubrique PULL-LETTER.", "signoff": "Nous vous souhaitons un très beau shooting.", "team": "L’équipe éditoriale de PAP Magazine"},
  es: {"subject": "[PAP Magazine] Tu Pull-Letter ha sido aprobada", "heading": "Enhorabuena. Tu Pull-Letter ha sido aprobada", "body1": "La Pull-Letter oficial de PAP Magazine para \"{title}\" ha sido emitida.", "body1NoTitle": "La Pull-Letter oficial de PAP Magazine para tu sesión ha sido emitida.", "body2": "Esperamos que te ayude a que la sesión salga sin contratiempos.", "cta": "DESCARGAR LA PULL-LETTER", "body3": "Cuando termines la sesión, envíanos el editorial terminado. Puedes enviarlo directamente desde tu Mi página, en PULL-LETTER.", "signoff": "Te deseamos una sesión estupenda.", "team": "Equipo editorial de PAP Magazine"},
  ja: {"subject": "[PAP Magazine] Pull-Letterが承認されました", "heading": "おめでとうございます。Pull-Letterが承認されました", "body1": "「{title}」の撮影のためのPAP Magazine公式Pull-Letterを発行しました。", "body1NoTitle": "ご依頼の撮影のためのPAP Magazine公式Pull-Letterを発行しました。", "body2": "このレターが、撮影をスムーズに進めるお役に立てば幸いです。", "cta": "Pull-Letter PDFを受け取る", "body3": "撮影が終わりましたら、完成したエディトリアルをPAPにお送りください。マイページのPULL-LETTERから直接提出できます。", "signoff": "素敵な撮影になりますように。", "team": "PAP Magazine エディトリアルチーム"},
  zh: {"subject": "[PAP Magazine] 您的 Pull-Letter 已获批准", "heading": "恭喜，您的 Pull-Letter 已获批准", "body1": "为“{title}”拍摄签发的 PAP Magazine 官方 Pull-Letter 已发出。", "body1NoTitle": "为您的拍摄签发的 PAP Magazine 官方 Pull-Letter 已发出。", "body2": "希望它能帮助您的拍摄顺利进行。", "cta": "获取 Pull-Letter PDF", "body3": "拍摄完成后，请将完整的作品发给 PAP。您可以在“我的页面”的 PULL-LETTER 中直接提交。", "signoff": "祝拍摄顺利精彩。", "team": "PAP Magazine 编辑团队"},
  ru: {"subject": "[PAP Magazine] Ваш Pull-Letter одобрен", "heading": "Поздравляем. Ваш Pull-Letter одобрен", "body1": "Официальный Pull-Letter от PAP Magazine для «{title}» выписан.", "body1NoTitle": "Официальный Pull-Letter от PAP Magazine для вашей съёмки выписан.", "body2": "Надеемся, он поможет вашей съёмке пройти гладко.", "cta": "ПОЛУЧИТЬ PULL-LETTER", "body3": "Когда съёмка завершится, пришлите нам готовый эдиториал. Отправить его можно прямо в Моя страница, в разделе PULL-LETTER.", "signoff": "Желаем прекрасной съёмки.", "team": "Редакция PAP Magazine"},
  de: {"subject": "[PAP Magazine] Ihre Pull-Letter wurde genehmigt", "heading": "Herzlichen Glückwunsch. Ihre Pull-Letter wurde genehmigt", "body1": "Die offizielle Pull-Letter von PAP Magazine für „{title}“ wurde ausgestellt.", "body1NoTitle": "Die offizielle Pull-Letter von PAP Magazine für Ihr Shooting wurde ausgestellt.", "body2": "Wir hoffen, sie hilft Ihnen, Ihr Shooting reibungslos umzusetzen.", "cta": "PULL-LETTER HERUNTERLADEN", "body3": "Wenn das Shooting abgeschlossen ist, senden Sie uns das fertige Editorial. Sie können es direkt in Ihrer Meine Seite unter PULL-LETTER einreichen.", "signoff": "Wir wünschen Ihnen ein wunderbares Shooting.", "team": "Die Redaktion von PAP Magazine"},
};

/* ── 접수 확인·환영 메일 i18n (2026-08-26) ─────────────────────────
   도메니코 지시: "모든 안내가 회원이 선택한 언어로 나가야 한다."
   실측: submissionReceived 는 영어 하드코딩이었고(심지어 어디서도 발송되지
   않았다), welcome 도 영어 고정에 fire-and-forget 이라 서버리스 프리즈로
   실제 발송이 보장되지 않았다. 둘 다 9개 언어 + 호출부 await 로 고친다. */
const SUBMISSION_RECEIVED_I18N = {
  ko: { subject: '서브미션 접수: {title}', heading: '서브미션 접수 완료', body1: '보내주신 에디토리얼 서브미션 {title}이(가) 접수되었습니다.', statusLabel: '상태', statusValue: '심사 중', etaLabel: '예상 회신', etaValue: '최대 7영업일', etaValuePremium: '2영업일 이내 — 프리미엄 우선 심사', body2: '에디토리얼 팀이 꼼꼼히 검토한 뒤 결과를 이메일로 알려드립니다.', cta: '내 서브미션 보기', premKicker: '크리에이티브 팀을 위해', premBody: '다음 촬영에 브랜드 의상 대여가 필요하신가요? 프리미엄 멤버는 PAP 명의의 공식 풀레터를 월 1건 요청할 수 있고, 전체 에디토리얼 아카이브를 열람할 수 있습니다.', premCta: '프리미엄 알아보기 →', collabKicker: '인스타그램 공동작업자', collabBody: '이 에디토리얼의 인스타그램 게시물에는 공동작업자를 태그할 수 있습니다. 직접 지정하는 것은 연간 프리미엄 혜택으로, 인스타그램 아이디를 등록한 PAP 회원 최대 5명(무료 회원 포함)을 고를 수 있습니다. 이번 서브미션에도 적용됩니다 — 심사가 끝나기 전에 연간 프리미엄으로 바꾸시면 마이페이지에서 직접 지정하실 수 있습니다.', collabCta: '연간 프리미엄 알아보기 →' },
  en: { subject: 'Submission Received: {title}', heading: 'Submission Received', body1: 'We’ve received your editorial submission {title}.', statusLabel: 'Status', statusValue: 'Under Review', etaLabel: 'Expected Response', etaValue: 'Up to 7 business days', etaValuePremium: 'Within 2 business days — Premium priority review', body2: 'Our editorial team will review your work carefully. You’ll receive an email once a decision has been made.', cta: 'VIEW MY SUBMISSIONS', premKicker: 'For creative teams', premBody: 'Need garment loans for your next shoot? Premium members can request one official PAP Pull-Letter per month and browse the full editorial archive.', premCta: 'EXPLORE PREMIUM →', collabKicker: 'Instagram collaborators', collabBody: 'The Instagram post for this editorial can tag collaborators. Choosing them yourself is a Yearly Premium benefit — up to 5 PAP members who have registered an Instagram handle, free members included. It still applies to this submission: move to Yearly Premium before the review finishes and you can pick them yourself on My Page.', collabCta: 'EXPLORE YEARLY PREMIUM →' },
  it: { subject: 'Candidatura ricevuta: {title}', heading: 'Candidatura ricevuta', body1: 'Abbiamo ricevuto il tuo editoriale {title}.', statusLabel: 'Stato', statusValue: 'In revisione', etaLabel: 'Risposta prevista', etaValue: 'Fino a 7 giorni lavorativi', etaValuePremium: 'Entro 2 giorni lavorativi — revisione prioritaria Premium', body2: 'Il team editoriale esaminerà il tuo lavoro con attenzione. Riceverai un’email con l’esito.', cta: 'LE MIE CANDIDATURE', premKicker: 'Per i team creativi', premBody: 'Ti servono capi in prestito per il prossimo shooting? I membri Premium possono richiedere una Pull-Letter ufficiale PAP al mese e consultare l’intero archivio editoriale.', premCta: 'SCOPRI PREMIUM →', collabKicker: 'Collaboratori Instagram', collabBody: 'Il post Instagram di questo editoriale può taggare dei collaboratori. Sceglierli è un vantaggio Premium annuale: fino a 5 membri PAP che hanno registrato un handle Instagram, inclusi i membri gratuiti. Vale anche per questa candidatura: passa a Premium annuale prima della fine della revisione e potrai indicarli tu stesso da La mia pagina.', collabCta: 'SCOPRI PREMIUM ANNUALE →' },
  fr: { subject: 'Soumission reçue : {title}', heading: 'Soumission reçue', body1: 'Nous avons bien reçu votre éditorial {title}.', statusLabel: 'Statut', statusValue: 'En cours d’examen', etaLabel: 'Réponse prévue', etaValue: 'Jusqu’à 7 jours ouvrés', etaValuePremium: 'Sous 2 jours ouvrés — examen prioritaire Premium', body2: 'Notre équipe éditoriale examinera votre travail avec soin. Vous recevrez un e-mail dès qu’une décision sera prise.', cta: 'MES SOUMISSIONS', premKicker: 'Pour les équipes créatives', premBody: 'Besoin d’emprunter des vêtements pour votre prochain shooting ? Les membres Premium peuvent demander une Pull-Letter officielle PAP par mois et consulter toutes les archives éditoriales.', premCta: 'DÉCOUVRIR PREMIUM →', collabKicker: 'Collaborateurs Instagram', collabBody: 'La publication Instagram de cet éditorial peut taguer des collaborateurs. Les choisir est un avantage Premium annuel : jusqu’à 5 membres PAP ayant enregistré un identifiant Instagram, membres gratuits inclus. Cela vaut aussi pour cette soumission : passez à Premium annuel avant la fin de l’examen et vous pourrez les désigner vous-même depuis Mon compte.', collabCta: 'DÉCOUVRIR PREMIUM ANNUEL →' },
  es: { subject: 'Propuesta recibida: {title}', heading: 'Propuesta recibida', body1: 'Hemos recibido tu editorial {title}.', statusLabel: 'Estado', statusValue: 'En revisión', etaLabel: 'Respuesta estimada', etaValue: 'Hasta 7 días hábiles', etaValuePremium: 'En 2 días hábiles — revisión prioritaria Premium', body2: 'Nuestro equipo editorial revisará tu trabajo con atención. Recibirás un correo cuando haya una decisión.', cta: 'MIS PROPUESTAS', premKicker: 'Para equipos creativos', premBody: '¿Necesitas préstamo de prendas para tu próxima sesión? Los miembros Premium pueden solicitar una Pull-Letter oficial de PAP al mes y consultar todo el archivo editorial.', premCta: 'DESCUBRE PREMIUM →', collabKicker: 'Colaboradores de Instagram', collabBody: 'La publicación de Instagram de este editorial puede etiquetar colaboradores. Elegirlos es una ventaja de Premium anual: hasta 5 miembros de PAP que hayan registrado su cuenta de Instagram, incluidos los miembros gratuitos. También se aplica a esta propuesta: cambia a Premium anual antes de que termine la revisión y podrás designarlos tú mismo en Mi página.', collabCta: 'DESCUBRIR PREMIUM ANUAL →' },
  ja: { subject: '応募受付: {title}', heading: '応募を受け付けました', body1: 'エディトリアル応募 {title} を受け付けました。', statusLabel: 'ステータス', statusValue: '審査中', etaLabel: '回答目安', etaValue: '最大7営業日', etaValuePremium: '営業日2日以内 — プレミアム優先審査', body2: '編集チームが丁寧に拝見し、結果をメールでお知らせします。', cta: '応募履歴を見る', premKicker: 'クリエイティブチームの皆様へ', premBody: '次の撮影で衣装リースが必要ですか？プレミアム会員は毎月1件、PAP名義の公式Pull-Letterをリクエストでき、全エディトリアルアーカイブを閲覧できます。', premCta: 'プレミアムを見る →', collabKicker: 'Instagram 共同作業者', collabBody: 'このエディトリアルのInstagram投稿には共同作業者をタグ付けできます。ご自身で指定できるのは年間プレミアムの特典で、Instagram IDを登録したPAP会員を最大5名（無料会員を含む）選べます。今回の応募にも適用されます — 審査が終わる前に年間プレミアムへ変更いただければ、マイページでご自身で指定できます。', collabCta: '年間プレミアムを見る →' },
  zh: { subject: '投稿已收到：{title}', heading: '投稿已收到', body1: '我们已收到您的编辑大片投稿 {title}。', statusLabel: '状态', statusValue: '审核中', etaLabel: '预计回复', etaValue: '最多 7 个工作日', etaValuePremium: '2 个工作日内 — 高级会员优先审核', body2: '编辑团队将仔细审阅您的作品，结果将通过邮件通知您。', cta: '查看我的投稿', premKicker: '致创意团队', premBody: '下次拍摄需要借用服装？高级会员每月可申请一份 PAP 官方 Pull-Letter，并可浏览全部编辑档案。', premCta: '了解高级会员 →', collabKicker: 'Instagram 共同作者', collabBody: '这篇编辑大片的 Instagram 帖子可以标注共同作者。自行指定是年度高级会员的权益，最多可选 5 位已登记 Instagram 账号的 PAP 会员（含免费会员）。本次投稿同样适用——在审核结束前改为年度高级会员，即可在我的页面自行指定。', collabCta: '了解年度高级会员 →' },
  ru: { subject: 'Заявка получена: {title}', heading: 'Заявка получена', body1: 'Мы получили ваш редакционный материал {title}.', statusLabel: 'Статус', statusValue: 'На рассмотрении', etaLabel: 'Ответ', etaValue: 'До 7 рабочих дней', etaValuePremium: 'В течение 2 рабочих дней — приоритет Premium', body2: 'Редакция внимательно изучит вашу работу. Решение придёт на почту.', cta: 'МОИ ЗАЯВКИ', premKicker: 'Для креативных команд', premBody: 'Нужна одежда для следующей съёмки? Участники Premium могут раз в месяц запросить официальный Pull-Letter PAP и пользоваться всем архивом.', premCta: 'ПОДРОБНЕЕ О PREMIUM →', collabKicker: 'Соавторы в Instagram', collabBody: 'В публикации этого материала в Instagram можно отметить соавторов. Выбирать их — привилегия годового Premium: до 5 участников PAP, указавших свой Instagram, включая бесплатных участников. Это касается и текущей заявки: перейдите на годовой Premium до окончания рассмотрения, и вы сможете указать их сами на странице «Моя страница».', collabCta: 'УЗНАТЬ О ГОДОВОМ PREMIUM →' },
  de: { subject: 'Einreichung erhalten: {title}', heading: 'Einreichung erhalten', body1: 'Wir haben Ihr Editorial {title} erhalten.', statusLabel: 'Status', statusValue: 'In Prüfung', etaLabel: 'Antwort voraussichtlich', etaValue: 'Bis zu 7 Werktage', etaValuePremium: 'Innerhalb von 2 Werktagen — Premium-Vorrangprüfung', body2: 'Unser Redaktionsteam prüft Ihre Arbeit sorgfältig. Sie erhalten eine E-Mail, sobald eine Entscheidung vorliegt.', cta: 'MEINE EINREICHUNGEN', premKicker: 'Für Kreativteams', premBody: 'Benötigen Sie Leihgaben für Ihr nächstes Shooting? Premium-Mitglieder können monatlich eine offizielle PAP Pull-Letter anfragen und das gesamte Editorial-Archiv einsehen.', premCta: 'PREMIUM ENTDECKEN →', collabKicker: 'Instagram-Mitwirkende', collabBody: 'Im Instagram-Beitrag zu diesem Editorial können Mitwirkende getaggt werden. Sie selbst auszuwählen ist ein Vorteil von Jahres-Premium — bis zu 5 PAP-Mitglieder, die einen Instagram-Namen hinterlegt haben, kostenlose Mitglieder eingeschlossen. Das gilt auch für diese Einreichung: Wechseln Sie vor Abschluss der Prüfung zu Jahres-Premium, dann können Sie sie selbst in Mein Bereich festlegen.', collabCta: 'JAHRES-PREMIUM ENTDECKEN →' },
};

const WELCOME_I18N = {
  ko: { subject: 'PAP Magazine에 오신 것을 환영합니다', heading: '환영합니다, {name}님.', intro: '떠오르는 패션 크리에이티브를 위한 플랫폼, PAP Magazine에 가입해 주셔서 감사합니다.', introList: '지금 바로 할 수 있는 것들:', b1t: '작업 제출하기', b1d: '에디토리얼을 큐레이션 팀에 보내 보세요', b2t: '풀레터 요청', b2d: '디자이너 쇼룸에서 의상을 대여하세요', b3t: '커뮤니티 참여', b3d: '포토그래퍼·스타일리스트·모델과 연결되세요', cta: '서브미션 시작하기' },
  en: { subject: 'Welcome to PAP Magazine', heading: 'Welcome, {name}.', intro: 'Thank you for joining PAP Magazine — a platform for emerging fashion creatives.', introList: 'Here’s what you can do now:', b1t: 'Submit Your Work', b1d: 'Share your editorial with our curation team', b2t: 'Request a Pull-Letter', b2d: 'Borrow garments from designer showrooms', b3t: 'Join the Community', b3d: 'Connect with photographers, stylists, and models', cta: 'START SUBMITTING' },
  it: { subject: 'Benvenuto su PAP Magazine', heading: 'Benvenuto, {name}.', intro: 'Grazie per esserti unito a PAP Magazine, la piattaforma per creativi emergenti della moda.', introList: 'Ecco cosa puoi fare subito:', b1t: 'Invia il tuo lavoro', b1d: 'Condividi il tuo editoriale con il nostro team', b2t: 'Richiedi una Pull-Letter', b2d: 'Prendi in prestito capi dagli showroom', b3t: 'Unisciti alla community', b3d: 'Entra in contatto con fotografi, stylist e modelli', cta: 'INIZIA A INVIARE' },
  fr: { subject: 'Bienvenue sur PAP Magazine', heading: 'Bienvenue, {name}.', intro: 'Merci d’avoir rejoint PAP Magazine, la plateforme des créatifs émergents de la mode.', introList: 'Voici ce que vous pouvez faire dès maintenant :', b1t: 'Soumettre votre travail', b1d: 'Partagez votre éditorial avec notre équipe', b2t: 'Demander une Pull-Letter', b2d: 'Empruntez des vêtements auprès des showrooms', b3t: 'Rejoindre la communauté', b3d: 'Connectez-vous avec photographes, stylistes et modèles', cta: 'COMMENCER' },
  es: { subject: 'Bienvenido a PAP Magazine', heading: 'Bienvenido, {name}.', intro: 'Gracias por unirte a PAP Magazine, la plataforma para creativos emergentes de la moda.', introList: 'Esto es lo que puedes hacer ahora:', b1t: 'Envía tu trabajo', b1d: 'Comparte tu editorial con nuestro equipo', b2t: 'Solicita una Pull-Letter', b2d: 'Pide prendas prestadas a los showrooms', b3t: 'Únete a la comunidad', b3d: 'Conecta con fotógrafos, estilistas y modelos', cta: 'EMPEZAR' },
  ja: { subject: 'PAP Magazineへようこそ', heading: 'ようこそ、{name}さん。', intro: '新進ファッションクリエイターのためのプラットフォーム、PAP Magazineへご登録ありがとうございます。', introList: '今すぐできること:', b1t: '作品を応募', b1d: 'エディトリアルを編集チームへ', b2t: 'Pull-Letterをリクエスト', b2d: 'デザイナーショールームから衣装をリース', b3t: 'コミュニティに参加', b3d: 'フォトグラファーやスタイリストとつながる', cta: '応募を始める' },
  zh: { subject: '欢迎加入 PAP Magazine', heading: '欢迎，{name}。', intro: '感谢加入 PAP Magazine —— 新锐时尚创意人的平台。', introList: '您现在可以：', b1t: '投稿作品', b1d: '向策展团队分享您的编辑大片', b2t: '申请 Pull-Letter', b2d: '从设计师 showroom 借用服装', b3t: '加入社区', b3d: '结识摄影师、造型师与模特', cta: '开始投稿' },
  ru: { subject: 'Добро пожаловать в PAP Magazine', heading: 'Добро пожаловать, {name}.', intro: 'Спасибо, что присоединились к PAP Magazine — платформе для новых имён в моде.', introList: 'Что можно сделать уже сейчас:', b1t: 'Отправить работу', b1d: 'Покажите свой материал нашей редакции', b2t: 'Запросить Pull-Letter', b2d: 'Берите одежду в шоурумах', b3t: 'Присоединиться к сообществу', b3d: 'Общайтесь с фотографами и стилистами', cta: 'НАЧАТЬ' },
  de: { subject: 'Willkommen bei PAP Magazine', heading: 'Willkommen, {name}.', intro: 'Danke, dass Sie PAP Magazine beigetreten sind — der Plattform für aufstrebende Fashion-Kreative.', introList: 'Das können Sie jetzt tun:', b1t: 'Arbeit einreichen', b1d: 'Teilen Sie Ihr Editorial mit unserem Team', b2t: 'Pull-Letter anfragen', b2d: 'Leihen Sie Kleidung aus Designer-Showrooms', b3t: 'Community beitreten', b3d: 'Vernetzen Sie sich mit Fotografen, Stylisten und Models', cta: 'JETZT EINREICHEN' },
};

const PULLLETTER_REVISION_I18N = {
  ko: { subject: '[PAP Magazine] 풀레터 무드보드 수정 요청', heading: '무드보드 수정 요청', body1: '보내주신 풀레터 신청을 검토했습니다. 발급 전에 무드보드에 아래 수정이 필요합니다.', noteLabel: '에디터 피드백', body2: '마이페이지에서 수정한 무드보드를 다시 올려주시면 재검토 후 발급해 드립니다.', cta: '수정본 올리기' },
  en: { subject: '[PAP Magazine] Pull-Letter: revision requested', heading: 'Revision requested', body1: 'We have reviewed your Pull-Letter request. Before we can issue the letter, the mood board needs the following revisions.', noteLabel: 'Editor feedback', body2: 'Please upload your revised mood board from My Page — we will review it again and issue the letter once it is ready.', cta: 'Upload revision' },
  it: { subject: '[PAP Magazine] Pull-Letter: revisione richiesta', heading: 'Revisione richiesta', body1: 'Abbiamo esaminato la tua richiesta di Pull-Letter. Prima dell’emissione, la moodboard richiede le seguenti modifiche.', noteLabel: 'Feedback editoriale', body2: 'Carica la moodboard aggiornata dalla tua La mia pagina: la riesamineremo ed emetteremo la lettera.', cta: 'Carica revisione' },
  fr: { subject: '[PAP Magazine] Pull-Letter : révision demandée', heading: 'Révision demandée', body1: 'Nous avons examiné votre demande de Pull-Letter. Avant émission, le moodboard nécessite les révisions suivantes.', noteLabel: 'Retour de l’éditeur', body2: 'Téléversez votre moodboard révisé depuis Mon compte : nous le réexaminerons et émettrons la lettre.', cta: 'Envoyer la révision' },
  es: { subject: '[PAP Magazine] Pull-Letter: revisión solicitada', heading: 'Revisión solicitada', body1: 'Hemos revisado tu solicitud de Pull-Letter. Antes de emitirla, el moodboard necesita los siguientes cambios.', noteLabel: 'Comentarios del editor', body2: 'Sube el moodboard revisado desde Mi página: lo revisaremos de nuevo y emitiremos la carta.', cta: 'Subir revisión' },
  ja: { subject: '[PAP Magazine] Pull-Letter：ムードボードの修正依頼', heading: '修正のお願い', body1: 'Pull-Letterのリクエストを拝見しました。発行前に、ムードボードに以下の修正が必要です。', noteLabel: 'エディターフィードバック', body2: 'マイページから修正版を再アップロードしてください。再審査のうえ発行します。', cta: '修正版を送る' },
  zh: { subject: '[PAP Magazine] Pull-Letter：需修改情绪板', heading: '需要修改', body1: '我们已审阅您的 Pull-Letter 申请。签发前，情绪板需作以下修改。', noteLabel: '编辑反馈', body2: '请在“我的页面”重新上传修改后的情绪板，复审后即可签发。', cta: '上传修改稿' },
  ru: { subject: '[PAP Magazine] Pull-Letter: нужна доработка', heading: 'Нужна доработка', body1: 'Мы рассмотрели ваш запрос Pull-Letter. Перед выдачей мудборд нужно доработать.', noteLabel: 'Комментарий редактора', body2: 'Загрузите обновлённый мудборд в Моя страница — мы проверим его и выдадим письмо.', cta: 'Загрузить' },
  de: { subject: '[PAP Magazine] Pull-Letter: Überarbeitung erbeten', heading: 'Überarbeitung erbeten', body1: 'Wir haben Ihre Pull-Letter-Anfrage geprüft. Vor der Ausstellung benötigt das Moodboard folgende Überarbeitungen.', noteLabel: 'Feedback der Redaktion', body2: 'Laden Sie das überarbeitete Moodboard in Ihrer Meine Seite hoch — wir prüfen erneut und stellen die Letter aus.', cta: 'Überarbeitung hochladen' },
};


/* ── 아티클 기고 메일 4종 (2026-11-12) ───────────────────────────────────
 * 도메니코 2026-11-11: 아티클 트랙 신설. 접수 · €790 유료 안내 · 승인 · 거절.
 *
 * ■ €790 안내는 **심사 후**에 간다 (도메니코 결정 2026-11-12)
 * 제출 단계에서는 청구가 없다. 관리자가 홍보성으로 판정한 건에만 이 메일이
 * 나간다. 그래서 문구는 "이미 내셔야 합니다" 가 아니라 "이 글은 홍보성으로
 * 분류되었고, 게재를 원하시면 게재료가 적용됩니다" 여야 한다 — 거절하고
 * 철회할 선택지가 제출자에게 있다.
 *
 * ■ 셋 다 소셜 필수 게재를 알린다
 * 도메니코 2026-11-11: "에디토리얼과 아티클 제보 셋다 게재시 소셜미디어에도
 * 필수로 올라감." 승인 메일에 그 사실을 다시 적는다.
 *
 * ■ 영어 틀 문구 금지
 * tests/email-one-language.test.js 가 en 이 아닌 메일에서 'My Page',
 * 'MY SUBMISSIONS' 같은 영어 틀 문구를 잡는다. CTA 는 언어별로 쓴다.
 */
const ARTICLE_RECEIVED_I18N = {
  ko: { subject: '아티클 기고 접수: {title}', heading: '기고가 접수되었습니다', body1: '보내주신 아티클 {title}이(가) 접수되었습니다.', statusLabel: '상태', statusValue: '심사 중', etaLabel: '예상 회신', etaValue: '3일 이내', body2: '에디토리얼 팀이 글을 읽고 결과를 이메일로 알려드립니다. 게재되는 글은 PAP 웹사이트에만 실립니다.', body3: '게재료는 600유로입니다. PayPal에 묶어 둔 금액은 글이 받아들여질 때만 청구되고, 거절이나 수정 요청, 또는 3일 안에 심사하지 못한 경우에는 풀립니다. PayPal 결제 승인을 아직 마치지 않았다면 내 기고에서 마무리해 주세요.', cta: '내 기고 보기' },
  en: { subject: 'Article submission received: {title}', heading: 'Your article has been received', body1: 'We have received your article {title}.', statusLabel: 'Status', statusValue: 'Under review', etaLabel: 'Expected response', etaValue: 'Within 3 days', body2: 'Our editorial team will read your piece and email you the outcome. Accepted articles are published on the PAP website only.', body3: 'The publication fee is 600 euros. The amount held by PayPal is charged only if we accept the piece. It is released if we decline it, ask for changes, or do not review it within 3 days. If you have not completed the PayPal hold yet, finish it from your submissions page.', cta: 'View my submissions' },
  it: { subject: 'Articolo ricevuto: {title}', heading: 'Abbiamo ricevuto il tuo articolo', body1: 'Abbiamo ricevuto il tuo articolo {title}.', statusLabel: 'Stato', statusValue: 'In revisione', etaLabel: 'Risposta prevista', etaValue: 'Entro 3 giorni', body2: 'La redazione leggerà il testo e ti comunicherà l’esito via email. Gli articoli accettati vengono pubblicati solo sul sito PAP.', body3: 'La tariffa di pubblicazione è di 600 euro. L’importo bloccato da PayPal viene addebitato solo se accettiamo il pezzo, e viene sbloccato se lo rifiutiamo, chiediamo modifiche o non lo esaminiamo entro 3 giorni. Se non hai ancora completato il blocco PayPal, fallo dalla pagina dei tuoi invii.', cta: 'I miei invii' },
  fr: { subject: 'Article recu : {title}', heading: 'Nous avons recu votre article', body1: 'Nous avons bien recu votre article {title}.', statusLabel: 'Statut', statusValue: 'En cours d examen', etaLabel: 'Reponse prevue', etaValue: 'Sous 3 jours', body2: 'La rédaction lira votre texte et vous enverra le résultat par e-mail. Les articles acceptés sont publiés uniquement sur le site PAP.', body3: 'Les frais de publication sont de 600 euros. Le montant bloqué par PayPal n’est débité que si nous acceptons le texte. Il est libéré si nous le refusons, demandons des modifications ou ne l’examinons pas sous 3 jours. Si vous n’avez pas encore finalisé le blocage PayPal, faites-le depuis vos soumissions.', cta: 'Mes soumissions' },
  es: { subject: 'Articulo recibido: {title}', heading: 'Hemos recibido tu articulo', body1: 'Hemos recibido tu articulo {title}.', statusLabel: 'Estado', statusValue: 'En revision', etaLabel: 'Respuesta prevista', etaValue: 'En un plazo de 3 días', body2: 'La redacción leerá tu texto y te enviará el resultado por correo. Los artículos aceptados se publican solo en la web de PAP.', body3: 'La tarifa de publicación es de 600 euros. El importe retenido por PayPal solo se cobra si aceptamos el texto, y se libera si lo rechazamos, pedimos cambios o no lo revisamos en 3 días. Si aún no has completado la retención de PayPal, hazlo desde tus envíos.', cta: 'Mis envios' },
  ja: { subject: '記事のご投稿を受け付けました: {title}', heading: 'ご投稿を受け付けました', body1: 'お送りいただいた記事 {title} を受け付けました。', statusLabel: 'ステータス', statusValue: '審査中', etaLabel: '回答目安', etaValue: '3日以内', body2: '編集チームが原稿を読み、結果をメールでお知らせします。採用された記事はPAPウェブサイトのみに掲載されます。', body3: '掲載料は600ユーロです。PayPalで確保した金額は記事が採用された場合のみ請求され、不採用、修正依頼、または3日以内に審査できなかった場合は解除されます。PayPalでの確保がまだの場合は、投稿ページから完了してください。', cta: '投稿の確認' },
  zh: { subject: '已收到您的文章投稿：{title}', heading: '已收到您的投稿', body1: '我们已收到您的文章 {title}。', statusLabel: '状态', statusValue: '审核中', etaLabel: '预计回复', etaValue: '3 天内', body2: '编辑团队会阅读您的文稿并通过邮件告知结果。被接受的文章仅发布在 PAP 网站上。', body3: '刊登费为 600 欧元。PayPal 冻结的金额仅在稿件被接受时扣款；若我们拒稿、要求修改或 3 天内未审核，冻结会被解除。如果您尚未完成 PayPal 冻结，请在投稿页面完成。', cta: '查看我的投稿' },
  ru: { subject: 'Статья получена: {title}', heading: 'Мы получили вашу статью', body1: 'Мы получили вашу статью {title}.', statusLabel: 'Статус', statusValue: 'На рассмотрении', etaLabel: 'Ожидаемый ответ', etaValue: 'В течение 3 дней', body2: 'Редакция прочитает текст и сообщит результат по почте. Принятые статьи публикуются только на сайте PAP.', body3: 'Стоимость публикации 600 евро. Сумма, заблокированная PayPal, списывается только если мы примем текст, и снимается, если мы отклоним его, попросим правки или не рассмотрим за 3 дня. Если вы ещё не завершили блокировку в PayPal, сделайте это на странице ваших статей.', cta: 'Мои заявки' },
  de: { subject: 'Artikel eingegangen: {title}', heading: 'Ihr Artikel ist eingegangen', body1: 'Wir haben Ihren Artikel {title} erhalten.', statusLabel: 'Status', statusValue: 'In Prüfung', etaLabel: 'Erwartete Antwort', etaValue: 'Innerhalb von 3 Tagen', body2: 'Unsere Redaktion liest Ihren Text und teilt Ihnen das Ergebnis per E-Mail mit. Angenommene Artikel erscheinen nur auf der PAP-Website.', body3: 'Die Veröffentlichungsgebühr beträgt 600 Euro. Der von PayPal reservierte Betrag wird nur abgebucht, wenn wir den Text annehmen. Er wird freigegeben, wenn wir ablehnen, Änderungen erbitten oder ihn nicht innerhalb von 3 Tagen prüfen. Falls Sie die PayPal-Reservierung noch nicht abgeschlossen haben, erledigen Sie das auf Ihrer Einreichungsseite.', cta: 'Meine Einreichungen' },
};

const ARTICLE_FEE_I18N = {
  ko: { subject: '아티클 게재료 안내: {title}', heading: '홍보성 글로 분류되었습니다', body1: '보내주신 아티클 {title}을(를) 검토했습니다. 이 글은 특정 브랜드 또는 아티스트를 알리는 것이 목적인 글로 판단되어, 게재료가 적용됩니다.', feeLabel: '게재료', body2: '가르는 기준은 브랜드가 몇 개 나오는지가 아니라 글의 목적입니다. 사회 현상이나 흐름을 다루면서 여러 브랜드가 자연스럽게 언급되는 글은 무료로 게재됩니다. 반면 한 대상을 소개하거나 알리는 것이 글의 목적이면 홍보성 글입니다.', body3: '게재를 원하시면 결제 안내를 따로 보내드립니다. 원하지 않으시면 아무것도 하지 않으셔도 됩니다. 청구되는 금액은 없고, 글은 게재되지 않은 채로 남습니다. 판단에 이견이 있으시면 이 메일에 회신해 주세요.', cta: '내 기고 보기' },
  en: { subject: 'Publication fee for your article: {title}', heading: 'Classified as a promotional piece', body1: 'We have reviewed your article {title}. We read it as a piece whose purpose is to present a specific brand or artist, so a publication fee applies.', feeLabel: 'Publication fee', body2: 'The deciding question is not how many brands appear, but what the piece is for. Writing that examines a phenomenon or a trend, with brands appearing along the way, is published free. Writing whose purpose is to introduce or promote one subject is a promotional piece.', body3: 'If you would like it published, we will send you payment details separately. If not, you need do nothing — nothing is charged, and the piece simply stays unpublished. If you think we have read it wrong, reply to this email.', cta: 'View my submissions' },
  it: { subject: 'Costo di pubblicazione per il tuo articolo: {title}', heading: 'Classificato come contenuto promozionale', body1: 'Abbiamo esaminato il tuo articolo {title}. Lo leggiamo come un testo il cui scopo e presentare un brand o un artista specifico, quindi si applica un costo di pubblicazione.', feeLabel: 'Costo di pubblicazione', body2: 'La domanda decisiva non e quanti brand compaiono, ma a cosa serve il testo. Un testo che analizza un fenomeno o una tendenza, con brand che emergono per strada, viene pubblicato gratis. Un testo il cui scopo e presentare o promuovere un soggetto e promozionale.', body3: 'Se desideri pubblicarlo, ti invieremo le istruzioni di pagamento separatamente. Se no, non devi fare nulla: non viene addebitato niente e il testo resta non pubblicato. Se pensi che l abbiamo letto male, rispondi a questa email.', cta: 'I miei invii' },
  fr: { subject: 'Frais de publication pour votre article : {title}', heading: 'Classe comme contenu promotionnel', body1: 'Nous avons examine votre article {title}. Nous le lisons comme un texte dont l objet est de presenter une marque ou un artiste en particulier ; des frais de publication s appliquent donc.', feeLabel: 'Frais de publication', body2: 'La question decisive n est pas le nombre de marques citees, mais la finalite du texte. Un texte qui examine un phenomene ou une tendance, ou des marques apparaissent en chemin, est publie gratuitement. Un texte dont la finalite est de presenter ou promouvoir un sujet est promotionnel.', body3: 'Si vous souhaitez le publier, nous vous enverrons les modalites de paiement separement. Sinon, vous n avez rien a faire : rien n est facture et le texte reste non publie. Si vous estimez que nous l avons mal lu, repondez a cet e-mail.', cta: 'Mes soumissions' },
  es: { subject: 'Tarifa de publicacion de tu articulo: {title}', heading: 'Clasificado como contenido promocional', body1: 'Hemos revisado tu articulo {title}. Lo leemos como un texto cuyo proposito es presentar una marca o un artista concretos, asi que se aplica una tarifa de publicacion.', feeLabel: 'Tarifa de publicacion', body2: 'La pregunta decisiva no es cuantas marcas aparecen, sino para que sirve el texto. Un texto que examina un fenomeno o una tendencia, con marcas que aparecen por el camino, se publica gratis. Un texto cuyo proposito es presentar o promocionar un sujeto es promocional.', body3: 'Si quieres publicarlo, te enviaremos los datos de pago por separado. Si no, no tienes que hacer nada: no se cobra nada y el texto queda sin publicar. Si crees que lo hemos leido mal, responde a este correo.', cta: 'Mis envios' },
  ja: { subject: '記事の掲載料のご案内: {title}', heading: '宣伝目的の記事と判断されました', body1: 'お送りいただいた記事 {title} を検討しました。特定のブランドまたはアーティストを紹介することが目的の記事と判断されるため、掲載料が適用されます。', feeLabel: '掲載料', body2: '分かれ目はブランドが何社出てくるかではなく、その記事が何のために書かれたかです。社会的な現象や流れを論じるなかで複数のブランドが自然に登場する記事は無料で掲載します。一方、一つの対象を紹介・宣伝することが目的の記事は宣伝目的です。', body3: '掲載をご希望の場合は、お支払いのご案内を別途お送りします。ご希望でなければ何もなさらなくて構いません。請求は発生せず、記事は未掲載のままになります。判断にご意見がある場合はこのメールにご返信ください。', cta: '投稿の確認' },
  zh: { subject: '关于您文章的刊发费用：{title}', heading: '已判定为推广性内容', body1: '我们已审阅您的文章 {title}。我们认为这是一篇以介绍某一特定品牌或艺术家为目的的文稿，因此适用刊发费用。', feeLabel: '刊发费用', body2: '判定的关键不是文中出现了多少品牌，而是这篇文稿为何而写。探讨某种社会现象或趋势、其间自然提及多个品牌的文稿，免费刊发；而以介绍或推广某一对象为目的的文稿，属于推广性内容。', body3: '若您希望刊发，我们会另行发送付款说明。若不希望，您无需做任何事，不会产生任何费用，文稿保持未刊发状态。若您认为我们判断有误，请直接回复此邮件。', cta: '查看我的投稿' },
  ru: { subject: 'Плата за публикацию вашей статьи: {title}', heading: 'Отнесено к рекламным материалам', body1: 'Мы рассмотрели вашу статью {title}. Мы прочитали её как текст, цель которого представить конкретный бренд или артиста, поэтому применяется плата за публикацию.', feeLabel: 'Плата за публикацию', body2: 'Решает не то, сколько брендов упомянуто, а то, зачем написан текст. Текст, который разбирает явление или тенденцию и попутно называет бренды, публикуется бесплатно. Текст, цель которого представить или продвинуть один объект, является рекламным.', body3: 'Если хотите опубликовать, мы отдельно пришлём реквизиты для оплаты. Если нет, делать ничего не нужно: ничего не списывается, текст просто остаётся неопубликованным. Если считаете, что мы поняли текст неверно, ответьте на это письмо.', cta: 'Мои заявки' },
  de: { subject: 'Veröffentlichungsgebühr für Ihren Artikel: {title}', heading: 'Als werblicher Beitrag eingeordnet', body1: 'Wir haben Ihren Artikel {title} geprüft. Wir lesen ihn als Text, dessen Zweck es ist, eine bestimmte Marke oder einen Künstler vorzustellen, daher fällt eine Veröffentlichungsgebühr an.', feeLabel: 'Veröffentlichungsgebühr', body2: 'Entscheidend ist nicht, wie viele Marken vorkommen, sondern wozu der Text da ist. Ein Text, der ein Phänomen oder einen Trend untersucht und dabei Marken nennt, wird kostenlos veröffentlicht. Ein Text, dessen Zweck es ist, ein Subjekt vorzustellen oder zu bewerben, ist werblich.', body3: 'Wenn Sie veröffentlichen möchten, senden wir Ihnen die Zahlungsdaten separat. Wenn nicht, müssen Sie nichts tun — es wird nichts berechnet, und der Text bleibt unveröffentlicht. Wenn Sie meinen, wir hätten ihn falsch gelesen, antworten Sie auf diese E-Mail.', cta: 'Meine Einreichungen' },
};

const ARTICLE_APPROVED_I18N = {
  ko: { body3Live: '기사 링크는 내 기고에서 확인할 수 있습니다.', body2Live: '600유로가 청구되었고, 글은 지금 PAP 웹사이트에 게시되어 있습니다.', subject: '아티클 게재 확정: {title}', heading: '기고가 게재로 확정되었습니다', body1: '보내주신 아티클 {title}이(가) 게재로 확정되었습니다. 축하합니다.', body2: '편집 과정을 거쳐 PAP 웹사이트에 올라갑니다.', body3: '게재 시점은 편집 일정에 따릅니다. 게재되면 회원 페이지에서 기사 링크를 확인하실 수 있습니다.', cta: '내 기고 보기' },
  en: { body3Live: 'You can find the link in your submissions.', body2Live: 'The 600 euro fee has been charged and your article is now live on the PAP website.', subject: 'Your article will be published: {title}', heading: 'Your article has been accepted', body1: 'Your article {title} has been accepted for publication. Congratulations.', body2: 'It goes through our editing process and then onto the PAP website.', body3: 'The publication date follows our editorial schedule. Once it is live, the link appears in your account.', cta: 'View my submissions' },
  it: { body3Live: 'Trovi il link nei tuoi invii.', body2Live: 'La tariffa di 600 euro è stata addebitata e il tuo articolo è ora online sul sito PAP.', subject: 'Il tuo articolo sara pubblicato: {title}', heading: 'Il tuo articolo e stato accettato', body1: 'Il tuo articolo {title} e stato accettato per la pubblicazione. Congratulazioni.', body2: 'Passa per il nostro processo editoriale e poi va sul sito PAP.', body3: 'La data di pubblicazione segue il nostro calendario editoriale. Quando sara online, trovera il link nel tuo account.', cta: 'I miei invii' },
  fr: { body3Live: 'Vous trouverez le lien dans vos soumissions.', body2Live: 'Les frais de 600 euros ont été débités et votre article est désormais en ligne sur le site PAP.', subject: 'Votre article sera publie : {title}', heading: 'Votre article est accepte', body1: 'Votre article {title} est accepte pour publication. Felicitations.', body2: 'Il passe par notre processus éditorial, puis paraît sur le site PAP.', body3: 'La date de parution suit notre calendrier editorial. Des qu il est en ligne, le lien apparait dans votre compte.', cta: 'Mes soumissions' },
  es: { body3Live: 'Encontrarás el enlace en tus envíos.', body2Live: 'Se ha cobrado la tarifa de 600 euros y tu artículo ya está publicado en la web de PAP.', subject: 'Tu articulo se publicara: {title}', heading: 'Tu articulo ha sido aceptado', body1: 'Tu articulo {title} ha sido aceptado para su publicacion. Enhorabuena.', body2: 'Pasa por nuestro proceso editorial y después se publica en la web de PAP.', body3: 'La fecha de publicacion sigue nuestro calendario editorial. Cuando este publicado, el enlace aparecera en tu cuenta.', cta: 'Mis envios' },
  ja: { body3Live: '記事のリンクは投稿ページで確認できます。', body2Live: '600ユーロが請求され、記事は現在PAPウェブサイトに掲載されています。', subject: '記事の掲載が決まりました: {title}', heading: 'ご投稿の掲載が決まりました', body1: 'お送りいただいた記事 {title} の掲載が決まりました。おめでとうございます。', body2: '編集作業を経てPAPウェブサイトに掲載されます。', body3: '掲載時期は編集スケジュールによります。掲載後はアカウントから記事のリンクをご確認いただけます。', cta: '投稿の確認' },
  zh: { body3Live: '您可以在投稿页面找到文章链接。', body2Live: '已扣除 600 欧元刊登费，您的文章现已发布在 PAP 网站上。', subject: '您的文章将刊发：{title}', heading: '您的投稿已被采用', body1: '您的文章 {title} 已被采用刊发。恭喜您。', body2: '经过编辑流程后将发布在 PAP 网站上。', body3: '刊发时间依编辑排期而定。上线后，您可在账户中查看文章链接。', cta: '查看我的投稿' },
  ru: { body3Live: 'Ссылку можно найти на странице ваших статей.', body2Live: 'Оплата 600 евро списана, и ваша статья уже опубликована на сайте PAP.', subject: 'Ваша статья будет опубликована: {title}', heading: 'Ваша статья принята', body1: 'Ваша статья {title} принята к публикации. Поздравляем.', body2: 'Текст пройдёт редактуру и затем появится на сайте PAP.', body3: 'Дата публикации зависит от редакционного плана. Когда статья выйдет, ссылка появится в вашем кабинете.', cta: 'Мои заявки' },
  de: { body3Live: 'Den Link finden Sie in Ihren Einreichungen.', body2Live: 'Die Gebühr von 600 Euro wurde abgebucht und Ihr Artikel ist jetzt auf der PAP-Website online.', subject: 'Ihr Artikel wird veröffentlicht: {title}', heading: 'Ihr Artikel wurde angenommen', body1: 'Ihr Artikel {title} wurde zur Veröffentlichung angenommen. Herzlichen Glückwunsch.', body2: 'Er durchläuft unsere Redaktion und erscheint dann auf der PAP-Website.', body3: 'Der Veröffentlichungstermin richtet sich nach unserem Redaktionsplan. Sobald er online ist, erscheint der Link in Ihrem Konto.', cta: 'Meine Einreichungen' },
};

const ARTICLE_REJECTED_I18N = {
  ko: { subject: '아티클 심사 결과: {title}', heading: '이번에는 게재하지 못했습니다', body1: '보내주신 아티클 {title}을(를) 꼼꼼히 읽었습니다. 아쉽게도 이번에는 게재하지 못하게 되었습니다.', fbLabel: '에디터 피드백', body2: '게재되지 않았으므로 어떤 비용도 청구되지 않습니다. 이번 결과가 글의 가치를 말하는 것은 아닙니다. 매호의 지면과 흐름에 따라 선택이 갈립니다. 다른 글로 다시 보내주시면 반갑게 읽겠습니다.', cta: '다시 기고하기' },
  en: { subject: 'Decision on your article: {title}', heading: 'We are not able to publish this one', body1: 'We read your article {title} carefully. Unfortunately we are not able to publish it this time.', fbLabel: 'Editor feedback', body2: 'Because it was not published, you are charged nothing. A decline is not a verdict on the writing — what fits depends on the issue and what sits around it. We would be glad to read another piece from you.', cta: 'Submit another article' },
  it: { subject: 'Esito del tuo articolo: {title}', heading: 'Questa volta non possiamo pubblicarlo', body1: 'Abbiamo letto con attenzione il tuo articolo {title}. Purtroppo questa volta non possiamo pubblicarlo.', fbLabel: 'Feedback editoriale', body2: 'Poiche non e stato pubblicato, non ti viene addebitato nulla. Un no non e un giudizio sulla scrittura: cio che entra dipende dal numero e da cosa gli sta intorno. Saremo contenti di leggere un altro tuo testo.', cta: 'Invia un altro articolo' },
  fr: { subject: 'Decision sur votre article : {title}', heading: 'Nous ne pouvons pas le publier cette fois', body1: 'Nous avons lu votre article {title} avec attention. Malheureusement, nous ne pouvons pas le publier cette fois.', fbLabel: 'Retour de l editeur', body2: 'Comme il n a pas ete publie, rien ne vous est facture. Un refus n est pas un jugement sur l ecriture : ce qui trouve sa place depend du numero et de ce qui l entoure. Nous serions heureux de lire un autre texte de vous.', cta: 'Proposer un autre article' },
  es: { subject: 'Resolucion sobre tu articulo: {title}', heading: 'Esta vez no podemos publicarlo', body1: 'Hemos leido tu articulo {title} con atencion. Lamentablemente, esta vez no podemos publicarlo.', fbLabel: 'Comentarios del editor', body2: 'Como no se publico, no se te cobra nada. Un no no es un juicio sobre tu escritura: lo que encaja depende del numero y de lo que lo rodea. Nos alegrara leer otro texto tuyo.', cta: 'Enviar otro articulo' },
  ja: { subject: '記事の審査結果: {title}', heading: '今回は掲載に至りませんでした', body1: 'お送りいただいた記事 {title} を丁寧に読みました。残念ながら今回は掲載に至りませんでした。', fbLabel: 'エディターフィードバック', body2: '掲載に至らなかったため、費用は一切かかりません。今回の結果は文章の価値を定めるものではありません。号ごとの構成と流れによって選択が分かれます。別の原稿をお送りいただければ、喜んで読みます。', cta: '別の記事を投稿' },
  zh: { subject: '文章审核结果：{title}', heading: '这次未能刊发', body1: '我们仔细阅读了您的文章 {title}。很遗憾，这次未能刊发。', fbLabel: '编辑反馈', body2: '因未刊发，不会产生任何费用。这次的结果并不代表对文稿价值的评判，能否入选取决于该期的版面与整体编排。期待读到您的其他文稿。', cta: '投稿其他文章' },
  ru: { subject: 'Решение по вашей статье: {title}', heading: 'На этот раз мы не можем её опубликовать', body1: 'Мы внимательно прочитали вашу статью {title}. К сожалению, на этот раз опубликовать её мы не можем.', fbLabel: 'Комментарий редактора', body2: 'Поскольку публикации не было, с вас ничего не взимается. Отказ не приговор тексту: что подойдёт, зависит от выпуска и его окружения. Будем рады прочитать другой ваш материал.', cta: 'Отправить другую статью' },
  de: { subject: 'Entscheidung zu Ihrem Artikel: {title}', heading: 'Diesen Text können wir nicht veröffentlichen', body1: 'Wir haben Ihren Artikel {title} aufmerksam gelesen. Leider können wir ihn diesmal nicht veröffentlichen.', fbLabel: 'Feedback der Redaktion', body2: 'Da er nicht veröffentlicht wurde, entstehen Ihnen keine Kosten. Eine Ablehnung ist kein Urteil über das Schreiben — was passt, hängt von der Ausgabe und ihrem Umfeld ab. Wir lesen gern einen weiteren Text von Ihnen.', cta: 'Weiteren Artikel einsenden' },
};

/* 보완 요청 (2026-12-08) — "고쳐서 다시 내 주세요". 거절이 아니라 게재 쪽 길이라 톤이 다르다. */
const ARTICLE_REVISION_I18N = {
  ko: { subject: '아티클 보완 요청: {title}', heading: '몇 가지만 고치면 게재를 검토할 수 있습니다', body1: '보내주신 아티클 {title}을(를) 읽었습니다. 아래 내용을 보완해 다시 보내 주시면 이어서 심사하겠습니다.', body2: '같은 제출 건을 열어 고친 뒤 다시 제출하시면 됩니다. 새로 쓰실 필요는 없습니다.', cta: '글 고치러 가기' },
  en: { subject: 'Changes requested: {title}', heading: 'A few changes, and we can take another look', body1: 'We read your article {title}. Please revise the points below and send it back, and we will continue the review.', body2: 'Open the same submission, edit it and send it again. There is no need to start a new one.', cta: 'Revise my article' },
  it: { subject: 'Modifiche richieste: {title}', heading: 'Qualche modifica e lo rivediamo', body1: 'Abbiamo letto il tuo articolo {title}. Rivedi i punti qui sotto e rimandacelo: proseguiremo la valutazione.', body2: 'Apri lo stesso invio, modificalo e invialo di nuovo. Non serve crearne uno nuovo.', cta: 'Modifica il mio articolo' },
  fr: { subject: 'Modifications demandées : {title}', heading: 'Quelques modifications, et nous le relisons', body1: 'Nous avons lu votre article {title}. Revoyez les points ci-dessous et renvoyez-le : nous poursuivrons l’examen.', body2: 'Ouvrez la même soumission, modifiez-la et renvoyez-la. Inutile d’en créer une nouvelle.', cta: 'Modifier mon article' },
  es: { subject: 'Cambios solicitados: {title}', heading: 'Unos cambios y lo volvemos a revisar', body1: 'Hemos leído tu artículo {title}. Revisa los puntos de abajo y vuelve a enviarlo: seguiremos con la evaluación.', body2: 'Abre el mismo envío, edítalo y envíalo de nuevo. No hace falta crear uno nuevo.', cta: 'Editar mi artículo' },
  ja: { subject: '記事の修正のお願い: {title}', heading: 'いくつか修正いただければ、引き続き審査します', body1: 'お送りいただいた記事 {title} を読みました。以下の点を修正して再提出いただければ、審査を続けます。', body2: '同じ投稿を開いて修正し、もう一度提出してください。新しく書き直す必要はありません。', cta: '記事を修正する' },
  zh: { subject: '文章修改请求：{title}', heading: '稍作修改后，我们会继续审核', body1: '我们阅读了您的文章 {title}。请根据以下几点修改后重新提交，我们将继续审核。', body2: '打开同一份投稿，修改后再次提交即可，无需重新投稿。', cta: '去修改文章' },
  ru: { subject: 'Нужны правки: {title}', heading: 'Несколько правок, и мы посмотрим снова', body1: 'Мы прочитали вашу статью {title}. Доработайте пункты ниже и отправьте её снова: мы продолжим рассмотрение.', body2: 'Откройте ту же заявку, отредактируйте и отправьте повторно. Создавать новую не нужно.', cta: 'Доработать статью' },
  de: { subject: 'Änderungen erbeten: {title}', heading: 'Ein paar Änderungen, dann sehen wir es uns wieder an', body1: 'Wir haben Ihren Artikel {title} gelesen. Bitte überarbeiten Sie die Punkte unten und senden Sie ihn erneut: Wir setzen die Prüfung fort.', body2: 'Öffnen Sie dieselbe Einreichung, bearbeiten Sie sie und senden Sie sie erneut. Eine neue ist nicht nötig.', cta: 'Artikel überarbeiten' },
};

/* 심사 사유 항목 + 에디터 의견 블록 (보완 요청·거절 메일 공용). 사유 문장은
   api/_lib/articleReviewReasons.js 한 곳에서 회원 언어로 꺼낸다. */
function _articleReviewBlock(reasons, feedback, lang) {
  const RR = require('./articleReviewReasons');
  const items = RR.reasonTexts(reasons, lang);
  const fb = String(feedback || '').trim();
  const lb = RR.labels(lang);
  let html = '';
  if (items.length) {
    html += `<table style="margin:20px 0 0;width:100%;"><tr><td style="padding:12px 16px;background:#1a1a1a;border-left:3px solid #fff;">
      <span style="color:#999;font-size:11px;text-transform:uppercase;letter-spacing:1px;">${escapeHtml(lb.reasons)}</span>
      <ul style="margin:8px 0 0;padding-left:18px;color:#ddd;font-size:14px;line-height:1.8;">${items.map((t) => `<li>${escapeHtml(t)}</li>`).join('')}</ul>
    </td></tr></table>`;
  }
  if (fb) {
    html += `<table style="margin:12px 0 0;width:100%;"><tr><td style="padding:12px 16px;background:#1a1a1a;border-left:3px solid #666;">
      <span style="color:#999;font-size:11px;text-transform:uppercase;letter-spacing:1px;">${escapeHtml(lb.feedback)}</span><br>
      <span style="color:#ddd;font-size:14px;line-height:1.8;">${escapeHtml(fb).replace(/\n/g, '<br>')}</span>
    </td></tr></table>`;
  }
  return html ? html + '<div style="height:12px"></div>' : '';
}

const templates = {
  /* ── 아티클 기고 4종 (2026-11-12) ──────────────────────────────────
     사전은 ARTICLE_*_I18N (위). CTA 링크는 회원 페이지 — 상태와 게재 링크가
     거기 모인다. 거절만 다시 쓰러 가는 폼으로 보낸다. */
  articleSubmissionReceived(user, submission, lang) {
    const L = ARTICLE_RECEIVED_I18N[lang] || ARTICLE_RECEIVED_I18N.en;
    const greet = emailUiStrings(lang).greeting.replace('{name}', (user && user.name) || 'there');
    const t = `<strong style="color:#fff;">"${escapeHtml((submission && submission.title) || '-')}"</strong>`;
    return {
      subject: L.subject.replace('{title}', (submission && submission.title) || '-'),
      html: wrapHtml(`
        <h2 style="color:#fff;font-size:20px;font-weight:600;margin:0 0 16px;">${L.heading}</h2>
        <p>${greet}</p>
        <p>${L.body1.replace('{title}', t)}</p>
        <table style="margin:20px 0;width:100%;">
          <tr><td style="padding:12px 16px;background:#1a1a1a;border-left:3px solid #fff;">
            <span style="color:#999;font-size:11px;text-transform:uppercase;letter-spacing:1px;">${L.statusLabel}</span><br>
            <span style="color:#fff;font-size:14px;font-weight:600;">${L.statusValue}</span>
          </td></tr>
          <tr><td style="padding:12px 16px;background:#1a1a1a;border-left:3px solid #333;">
            <span style="color:#999;font-size:11px;text-transform:uppercase;letter-spacing:1px;">${L.etaLabel}</span><br>
            <span style="color:#fff;font-size:14px;">${L.etaValue}</span>
          </td></tr>
        </table>
        <p>${L.body2}</p>
        <p style="color:#999;font-size:13px;line-height:1.8;">${L.body3}</p>
        <a href="${FRONTEND_URL}/submission/article/status" style="display:inline-block;background:#fff;color:#000;padding:12px 32px;font-size:12px;font-weight:700;letter-spacing:1px;text-decoration:none;margin-top:8px;">${L.cta}</a>
      `, lang),
    };
  },

  articleSubmissionFee(user, submission, lang) {
    const L = ARTICLE_FEE_I18N[lang] || ARTICLE_FEE_I18N.en;
    const greet = emailUiStrings(lang).greeting.replace('{name}', (user && user.name) || 'there');
    const t = `<strong style="color:#fff;">"${escapeHtml((submission && submission.title) || '-')}"</strong>`;
    const cents = Number((submission && submission.feeCents) || 79000);
    const fee = '€' + String(Math.round(cents / 100));
    return {
      subject: L.subject.replace('{title}', (submission && submission.title) || '-'),
      html: wrapHtml(`
        <h2 style="color:#fff;font-size:20px;font-weight:600;margin:0 0 16px;">${L.heading}</h2>
        <p>${greet}</p>
        <p>${L.body1.replace('{title}', t)}</p>
        <table style="margin:20px 0;width:100%;">
          <tr><td style="padding:12px 16px;background:#1a1a1a;border-left:3px solid #891717;">
            <span style="color:#999;font-size:11px;text-transform:uppercase;letter-spacing:1px;">${L.feeLabel}</span><br>
            <span style="color:#fff;font-size:18px;font-weight:700;">${fee}</span>
          </td></tr>
        </table>
        <p>${L.body2}</p>
        <p style="color:#999;font-size:13px;line-height:1.8;">${L.body3}</p>
        <a href="${FRONTEND_URL}/submission/article/status" style="display:inline-block;background:#fff;color:#000;padding:12px 32px;font-size:12px;font-weight:700;letter-spacing:1px;text-decoration:none;margin-top:8px;">${L.cta}</a>
      `, lang),
    };
  },

  articleSubmissionApproved(user, submission, lang) {
    const L = ARTICLE_APPROVED_I18N[lang] || ARTICLE_APPROVED_I18N.en;
    const greet = emailUiStrings(lang).greeting.replace('{name}', (user && user.name) || 'there');
    const t = `<strong style="color:#fff;">"${escapeHtml((submission && submission.title) || '-')}"</strong>`;
    return {
      subject: L.subject.replace('{title}', (submission && submission.title) || '-'),
      html: wrapHtml(`
        <h2 style="color:#fff;font-size:20px;font-weight:600;margin:0 0 16px;">${L.heading}</h2>
        <p>${greet}</p>
        <p>${L.body1.replace('{title}', t)}</p>
        <p>${(submission && submission.live) ? L.body2Live : L.body2}</p>
        <p style="color:#999;font-size:13px;line-height:1.8;">${(submission && submission.live) ? L.body3Live : L.body3}</p>
        <a href="${FRONTEND_URL}/submission/article/status" style="display:inline-block;background:#fff;color:#000;padding:12px 32px;font-size:12px;font-weight:700;letter-spacing:1px;text-decoration:none;margin-top:8px;">${L.cta}</a>
      `, lang),
    };
  },

  articleSubmissionRejected(user, submission, lang) {
    const L = ARTICLE_REJECTED_I18N[lang] || ARTICLE_REJECTED_I18N.en;
    const greet = emailUiStrings(lang).greeting.replace('{name}', (user && user.name) || 'there');
    const t = `<strong style="color:#fff;">"${escapeHtml((submission && submission.title) || '-')}"</strong>`;
    const fb = String((submission && submission.feedback) || '').trim();
    return {
      subject: L.subject.replace('{title}', (submission && submission.title) || '-'),
      html: wrapHtml(`
        <h2 style="color:#fff;font-size:20px;font-weight:600;margin:0 0 16px;">${L.heading}</h2>
        <p>${greet}</p>
        <p>${L.body1.replace('{title}', t)}</p>
        ${_articleReviewBlock(submission && submission.reasons, fb, lang)}
        <p>${L.body2}</p>
        <a href="${FRONTEND_URL}/submission/article" style="display:inline-block;background:#fff;color:#000;padding:12px 32px;font-size:12px;font-weight:700;letter-spacing:1px;text-decoration:none;margin-top:8px;">${L.cta}</a>
      `, lang),
    };
  },

  /* 보완 요청 (2026-12-08). CTA 는 같은 건 수정 폼으로 바로 간다. id 는 UUID 만 통과. */
  articleSubmissionRevision(user, submission, lang) {
    const L = ARTICLE_REVISION_I18N[lang] || ARTICLE_REVISION_I18N.en;
    const greet = emailUiStrings(lang).greeting.replace('{name}', (user && user.name) || 'there');
    const t = `<strong style="color:#fff;">"${escapeHtml((submission && submission.title) || '-')}"</strong>`;
    const sid = String((submission && submission.id) || '');
    const href = /^[0-9a-f-]{36}$/i.test(sid)
      ? `${FRONTEND_URL}/submission/article?edit=${sid}`
      : `${FRONTEND_URL}/submission/article/status`;
    return {
      subject: L.subject.replace('{title}', (submission && submission.title) || '-'),
      html: wrapHtml(`
        <h2 style="color:#fff;font-size:20px;font-weight:600;margin:0 0 16px;">${L.heading}</h2>
        <p>${greet}</p>
        <p>${L.body1.replace('{title}', t)}</p>
        ${_articleReviewBlock(submission && submission.reasons, submission && submission.feedback, lang)}
        <p>${L.body2}</p>
        <a href="${href}" style="display:inline-block;background:#fff;color:#000;padding:12px 32px;font-size:12px;font-weight:700;letter-spacing:1px;text-decoration:none;margin-top:8px;">${L.cta}</a>
      `, lang),
    };
  },
  // 1. Welcome email after signup
  welcome(user, lang) {
    const L = WELCOME_I18N[lang] || WELCOME_I18N.en;
    const heading = L.heading.replace('{name}', (user && user.name) || 'Creative');
    return {
      subject: L.subject,
      html: wrapHtml(`
        <h2 style="color:#fff;font-size:20px;font-weight:600;margin:0 0 16px;">${heading}</h2>
        <p>${L.intro}</p>
        <p>${L.introList}</p>
        <table cellpadding="0" cellspacing="0" style="margin:20px 0;">
          <tr><td style="padding:8px 0;color:#ccc;">
            <strong style="color:#fff;">${L.b1t}</strong><br>
            <span style="color:#999;font-size:13px;">${L.b1d}</span>
          </td></tr>
          <tr><td style="padding:8px 0;color:#ccc;">
            <strong style="color:#fff;">${L.b2t}</strong><br>
            <span style="color:#999;font-size:13px;">${L.b2d}</span>
          </td></tr>
          <tr><td style="padding:8px 0;color:#ccc;">
            <strong style="color:#fff;">${L.b3t}</strong><br>
            <span style="color:#999;font-size:13px;">${L.b3d}</span>
          </td></tr>
        </table>
        <a href="${FRONTEND_URL}/submission.html" style="display:inline-block;background:#fff;color:#000;padding:12px 32px;font-size:12px;font-weight:700;letter-spacing:1px;text-decoration:none;margin-top:8px;">${L.cta}</a>
      `, lang),
    };
  },

  // 2. Submission received confirmation
  // 2026-09-13 — opts.isPremium 이면 예상 회신을 "2영업일 이내(우선 심사)" 로, 아니면 "최대 7영업일".
  submissionReceived(user, submission, lang, opts) {
    const L = SUBMISSION_RECEIVED_I18N[lang] || SUBMISSION_RECEIVED_I18N.en;
    const _eta = (opts && opts.isPremium && L.etaValuePremium) ? L.etaValuePremium : L.etaValue;
    const greet = emailUiStrings(lang).greeting.replace('{name}', (user && user.name) || 'there');
    const titleStrong = `<strong style="color:#fff;">"${(submission && submission.title) || '—'}"</strong>`;
    return {
      subject: L.subject.replace('{title}', (submission && submission.title) || '—'),
      html: wrapHtml(`
        <h2 style="color:#fff;font-size:20px;font-weight:600;margin:0 0 16px;">${L.heading}</h2>
        <p>${greet}</p>
        <p>${L.body1.replace('{title}', titleStrong)}</p>
        <table style="margin:20px 0;width:100%;">
          <tr>
            <td style="padding:12px 16px;background:#1a1a1a;border-left:3px solid #fff;">
              <span style="color:#999;font-size:11px;text-transform:uppercase;letter-spacing:1px;">${L.statusLabel}</span><br>
              <span style="color:#fff;font-size:14px;font-weight:600;">${L.statusValue}</span>
            </td>
          </tr>
          <tr>
            <td style="padding:12px 16px;background:#1a1a1a;border-left:3px solid #333;">
              <span style="color:#999;font-size:11px;text-transform:uppercase;letter-spacing:1px;">${L.etaLabel}</span><br>
              <span style="color:#fff;font-size:14px;">${_eta}</span>
            </td>
          </tr>
        </table>
        <p>${L.body2}</p>
        <a href="${FRONTEND_URL}/submission.html" style="display:inline-block;background:#fff;color:#000;padding:12px 32px;font-size:12px;font-weight:700;letter-spacing:1px;text-decoration:none;margin-top:8px;">${L.cta}</a>
        <div style="margin-top:28px;padding:16px;border:1px solid #3a3223;">
          <span style="color:#c9a86a;font-size:10px;text-transform:uppercase;letter-spacing:2px;">${L.premKicker}</span><br>
          <span style="color:#ccc;font-size:13px;line-height:1.7;">${L.premBody}</span><br>
          <a href="${FRONTEND_URL}/subscribe?utm_source=submission_received_email&utm_medium=email" style="display:inline-block;margin-top:10px;color:#fff;font-size:12px;font-weight:700;letter-spacing:1px;text-decoration:underline;">${L.premCta}</a>
        </div>
        ${(opts && opts.canPickCollaborators === false) ? `
        <div style="margin-top:16px;padding:16px;border:1px solid #2b3340;">
          <span style="color:#8fa6c9;font-size:10px;text-transform:uppercase;letter-spacing:2px;">${L.collabKicker}</span><br>
          <span style="color:#ccc;font-size:13px;line-height:1.7;">${L.collabBody}</span><br>
          <a href="${FRONTEND_URL}/subscribe?utm_source=submission_received_collab&utm_medium=email" style="display:inline-block;margin-top:10px;color:#fff;font-size:12px;font-weight:700;letter-spacing:1px;text-decoration:underline;">${L.collabCta}</a>
        </div>` : ''}
      `, lang),
    };
  },

  // 3. Submission review complete — single neutral notification (QA #165).
  //
  // Previously three separate templates leaked the decision (approved /
  // rejected / revision) in the subject + body. Marketing rewrote this
  // into ONE outcome-agnostic email that drives the submitter back to
  // MY SUBMISSIONS on the live platform. Two upsides:
  //   1) Every review → a guaranteed site visit (browse-while-checking).
  //   2) Rejection feedback stays inside the platform, not in the user's
  //      inbox where it could be screenshotted out of context.
  //
  // Localised per recipient via profile.email_language (consent.js gives
  // us the value; review.js looks it up and passes `lang` in). Falls
  // back to English for any locale we don't have copy for yet.
  // QA #189 — pure notification email.
  // Previous versions embedded the approval payment block (Day/Month +
  // payment links) and a rejection courtesy block directly in the
  // email body. Editorial direction (May 2026): keep the mail purely
  // as a notification — the actual verdict, editor notes, payment
  // options, and resubmit flow all live on the site at
  // /submission.html#mySubsSection. This keeps the email short, the
  // same shape for every status, and avoids leaking sensitive
  // commercial details (payment URLs) into recipients' inboxes.
  //
  // `opts` parameter kept in the signature for backward compat with
  // callers that still pass approvalDay/Month — values are now ignored
  // and the day/month info is surfaced only on MY SUBMISSIONS.
  submissionReviewComplete(user, submission, lang, status, _opts) {
    const L = SUBMISSION_REVIEW_I18N[lang] || SUBMISSION_REVIEW_I18N.en;
    const safeName = user && user.name ? user.name : (L.greetingFallback);
    const safeTitle = submission && submission.title ? submission.title : '—';
    const ctaUrl = `${FRONTEND_URL}/submission.html#mySubsSection`;

    // 유료/브랜디드 승인 시 게재료 결제요청 안내(금액만 표기, 결제 URL 은 넣지 않고
    // MY SUBMISSIONS 로 유도 — 상업 링크를 수신함에 넣지 않는 기존 설계 유지).
    // 금액은 서버 단일 소스(submissionPayment.feeForType)로 산출한 euro-cents 를
    // review.js 가 _opts.feeCents 로 주입한다. 그 외 상태/무료는 블록 미표시.
    const _feeCents = _opts && Number(_opts.feeCents) > 0 ? Number(_opts.feeCents) : 0;
    const _payBlock = (status === 'approved' && _feeCents > 0)
      ? `<div style="margin:20px 0;padding:16px 18px;background:#1a1a1a;border-left:3px solid #c9a86a;">
           <span style="color:#c9a86a;font-size:11px;text-transform:uppercase;letter-spacing:1px;font-weight:700;">${L.payTitle}</span><br>
           <span style="color:#ddd;font-size:14px;line-height:1.6;">${L.payBody.replace('{amt}', `<strong style="color:#fff;">€${Math.round(_feeCents / 100)}</strong>`)}</span>
         </div>`
      : '';

    // 승인(approved)일 때만 축하 톤 — 제목·헤딩·첫 문단을 승인 전용 문구로 교체하고
    // 유료/브랜디드면 "유료 게재가 승인되었습니다" 로 표기. 보완요청(revision)은
    // 결과를 수신함에 드러내지 않는 기존 설계(QA #165)를 유지해 중립 문구를 쓴다.
    //
    // 2026-08-03 — 거절(rejected)도 QA #165 를 그대로 따른다. 도메니코의 거절
    // 안내 편지는 메일이 아니라 MY SUBMISSIONS(admin_notes)에만 노출한다.
    // 즉 이 템플릿은 어떤 상태에서도 심사 사유·거절 문구를 본문에 싣지 않는다.
    const _isApproved = status === 'approved';
    const _titleStrong = `<strong style="color:#fff;">"${safeTitle}"</strong>`;
    const _subject = (_isApproved && L.apSubject ? L.apSubject : L.subject).replace('{title}', safeTitle);
    const _heading = _isApproved && L.apHeading ? L.apHeading : L.heading;
    let _firstPara;
    if (_isApproved && L.apCongrats) {
      const _congrats = (_feeCents > 0 && L.apCongratsPaid) ? L.apCongratsPaid : L.apCongrats;
      _firstPara = _congrats.replace('{title}', _titleStrong);
    } else {
      _firstPara = L.body1.replace('{title}', _titleStrong);
    }

    /* Ⅳ-41 (확장전략55, 2026-08-27 도메니코 확정) — 게재 링크 킷.
       크레딧 받은 크루가 자기 손으로 링크를 퍼뜨리는 자발적 백링크 루프.
       배지(/badge.svg)와 파트너 안내(/partners)는 이미 있었지만 **전달 경로**가
       없었다 — 승인 메일이 그 경로다. slug 가 확정된 경우에만 싣는다. */
    const _slug = _opts && _opts.editorialSlug ? String(_opts.editorialSlug) : '';
    const _kitBlock = (_isApproved && _slug)
      ? (() => {
          const pageUrl = `${FRONTEND_URL}/editorial/${encodeURIComponent(_slug)}`;
          const embed = `&lt;a href="${pageUrl}"&gt;&lt;img src="${FRONTEND_URL}/badge.svg" alt="Featured in PAP Magazine" width="240" height="64"&gt;&lt;/a&gt;`;
          return `<div style="margin:20px 0;padding:16px 18px;background:#141414;border-left:3px solid #891717;">
           <span style="color:#c33b3b;font-size:11px;text-transform:uppercase;letter-spacing:1px;font-weight:700;">${L.kitTitle}</span><br>
           <span style="color:#ccc;font-size:13px;line-height:1.7;">${L.kitBody}</span><br>
           <a href="${pageUrl}" style="color:#fff;font-size:13px;">${pageUrl}</a><br>
           <span style="color:#888;font-size:11px;text-transform:uppercase;letter-spacing:1px;">${L.kitBadgeLabel}</span><br>
           <code style="display:block;margin-top:6px;padding:10px;background:#000;color:#9ad;font-size:11px;word-break:break-all;">${embed}</code>
         </div>`;
        })()
      : '';

    /* 2026-09-24 도메니코 "세 조각 설정해줘" ① — 승인 뒤 '다음 화보' 동선.
       [왜] 첫 제출 60일 이상 지난 크리에이터 51명 중 다시 낸 사람 3명(6%).
       유료 구독이 확실히 이어진 1명은 두 번째 화보를 낸 사람이었다. 승인 메일이
       축하·배지·프리미엄 광고로 끝나고, 다음 촬영으로 이어지는 문장이 없었다.
       미용실의 "다음 예약" 자리다. 승인일 때만, 프리미엄 여부와 무관하게 싣는다.
       풀레터는 서버가 프리미엄 월 1건으로 막으므로(api/pullletters/index.js) 문구도 그대로 적는다.
       utm_campaign=next_shoot 로 이 동선만 따로 잰다. */
    const _nextBlock = (_isApproved && L.nextTitle)
      ? `<div style="margin:24px 0 8px;padding:18px;border:1px solid #2a2a2a;background:#101010;">
           <span style="color:#fff;font-size:11px;text-transform:uppercase;letter-spacing:2px;font-weight:700;">${L.nextTitle}</span><br>
           <span style="color:#ccc;font-size:13px;line-height:1.7;">${L.nextBody}</span><br>
           <a href="${FRONTEND_URL}/submission.html?utm_source=submission_approved_email&utm_medium=email&utm_campaign=next_shoot" style="display:inline-block;background:#fff;color:#000;padding:11px 24px;font-size:12px;font-weight:700;letter-spacing:1px;text-decoration:none;margin-top:14px;">${L.nextCtaSubmit}</a>
           <a href="${FRONTEND_URL}/mypage?utm_source=submission_approved_email&utm_medium=email&utm_campaign=next_shoot#mp-pullletters" style="display:inline-block;margin:14px 0 0 12px;color:#fff;font-size:12px;font-weight:700;letter-spacing:1px;text-decoration:underline;">${L.nextCtaPl}</a>
         </div>`
      : '';

    /* 2026-09-13 도메니코 — 승인 메일에 프리미엄 업셀(8번 장치). 비프리미엄 수신자에게만, 승인일 때만.
       적용된 혜택만 적는다(우선 심사·인증 프로필·연간 €380 면제 + 기존 혜택. 피드+스토리 보장은 2026-09-15 폐지 — 승인작은 전원 웹+모든 소셜에 게재).
       미적용 장치(성과 숫자·재도전권·에디터스 픽)는 쓰지 않는다. 결제 URL 이 아니라 /subscribe 로 보낸다. */
    const _upsellBlock = (_isApproved && !(_opts && _opts.isPremium) && L.upTitle)
      ? `<div style="margin:24px 0;padding:18px;border:1px solid #3a3223;background:#121212;">
           <span style="color:#c9a86a;font-size:10px;text-transform:uppercase;letter-spacing:2px;font-weight:700;">${L.upTitle}</span><br>
           <span style="color:#ccc;font-size:13px;line-height:1.7;">${L.upBody}</span>
           <ul style="margin:10px 0 0;padding-left:18px;color:#ddd;font-size:13px;line-height:1.8;">
             <li>${L.upB1}</li><li>${L.upB3}</li><li>${L.upB4}</li><li>${L.upB5}</li>
           </ul>
           <a href="${FRONTEND_URL}/subscribe?utm_source=submission_approved_email&utm_medium=email&utm_campaign=premium_upsell" style="display:inline-block;background:#c9a86a;color:#000;padding:12px 28px;font-size:12px;font-weight:700;letter-spacing:1px;text-decoration:none;margin-top:14px;">${L.upCta}</a>
         </div>`
      : '';

    return {
      subject: _subject,
      html: wrapHtml(`
        <h2 style="color:#fff;font-size:20px;font-weight:600;margin:0 0 16px;">${_heading}</h2>
        <p>${L.greet.replace('{name}', safeName)}</p>
        <p>${_firstPara}</p>
        <p>${L.body2}</p>
        ${_payBlock}
        ${_kitBlock}
        <a href="${ctaUrl}" style="display:inline-block;background:#fff;color:#000;padding:12px 32px;font-size:12px;font-weight:700;letter-spacing:1px;text-decoration:none;margin-top:8px;">${L.cta}</a>
        ${_nextBlock}
        ${_upsellBlock}
        <p style="font-size:12px;color:#888;margin-top:24px;">${L.footer}</p>
      `, lang),
    };
  },

  // Legacy aliases kept so callers that still hardcode the per-status
  // template names keep working. They all funnel into the single
  // submissionReviewComplete entry point above, passing their status so
  // the approved-only celebratory copy lights up for 'approved' only.
  // 어느 별칭으로 들어와도 거절 문구는 메일에 실리지 않는다(QA #165 유지).
  submissionApproved(user, submission, _note, lang, opts) {
    return templates.submissionReviewComplete(user, submission, lang, 'approved', opts);
  },
  submissionRejected(user, submission, _note, lang, opts) {
    return templates.submissionReviewComplete(user, submission, lang, 'rejected', opts);
  },
  submissionRevision(user, submission, _note, lang, opts) {
    return templates.submissionReviewComplete(user, submission, lang, 'revision', opts);
  },


  // 5. Pull-letter request received
  pullletterReceived(user, lang) {
    const L = (PULLLETTER_I18N[lang] || PULLLETTER_I18N.en).received;
    const greet = emailUiStrings(lang).greeting.replace('{name}', (user && user.name) || 'there');
    return {
      subject: L.subject,
      html: wrapHtml(`
        <h2 style="color:#fff;font-size:20px;font-weight:600;margin:0 0 16px;">${L.heading}</h2>
        <p>${greet}</p>
        <p>${L.body1}</p>
        <table style="margin:20px 0;width:100%;">
          <tr><td style="padding:12px 16px;background:#1a1a1a;border-left:3px solid #fff;">
            <span style="color:#999;font-size:11px;text-transform:uppercase;letter-spacing:1px;">${L.statusLabel}</span><br>
            <span style="color:#fff;font-size:14px;font-weight:600;">${L.statusValue}</span>
          </td></tr>
        </table>
        <p>${L.body2}</p>
        <!-- 2026-08-03 — 풀레터 검토 소요기간(영업일 7일) 명시. 그 전에는 웹·메일
             어디에도 기간 안내가 없어 신청자가 무한정 기다리는 구조였다. -->
        <p style="font-size:13px;color:#999;">${L.eta || ''}</p>
      `, lang),
    };
  },

  // 6. Pull-letter accepted
  pullletterAccepted(user, note, lang) {
    const L = (PULLLETTER_I18N[lang] || PULLLETTER_I18N.en).accepted;
    const greet = emailUiStrings(lang).greeting.replace('{name}', (user && user.name) || 'there');
    return {
      subject: L.subject,
      html: wrapHtml(`
        <h2 style="color:#fff;font-size:20px;font-weight:600;margin:0 0 16px;">${L.heading}</h2>
        <p>${greet}</p>
        <p>${L.body1}</p>
        ${note ? `<div style="margin:20px 0;padding:16px;background:#1a1a1a;border-left:3px solid #4CAF50;"><span style="color:#999;font-size:11px;text-transform:uppercase;letter-spacing:1px;">${L.detailsLabel}</span><br><span style="color:#ccc;font-size:14px;">${note}</span></div>` : ''}
        <a href="${FRONTEND_URL}/mypage#mp-pullletters" style="display:inline-block;background:#fff;color:#000;padding:12px 32px;font-size:12px;font-weight:700;letter-spacing:1px;text-decoration:none;margin-top:8px;">${L.cta}</a>
      `, lang),
    };
  },

  // 7. Pull-letter rejected
  pullletterRejected(user, note, lang) {
    const L = (PULLLETTER_I18N[lang] || PULLLETTER_I18N.en).rejected;
    const greet = emailUiStrings(lang).greeting.replace('{name}', (user && user.name) || 'there');
    return {
      subject: L.subject,
      html: wrapHtml(`
        <h2 style="color:#fff;font-size:20px;font-weight:600;margin:0 0 16px;">${L.heading}</h2>
        <p>${greet}</p>
        <p>${L.body1}</p>
        ${note ? `<div style="margin:20px 0;padding:16px;background:#1a1a1a;border-left:3px solid #888;"><span style="color:#999;font-size:11px;text-transform:uppercase;letter-spacing:1px;">${L.reasonLabel}</span><br><span style="color:#ccc;font-size:14px;">${note}</span></div>` : ''}
        <p>${L.body2}</p>
      `, lang),
    };
  },

  // 7b. Pull-letter issued (PDF ready to download) — B-3
  pullletterIssued(user, note, lang, opts) {
    var L = PULLLETTER_ISSUED_I18N[lang] || PULLLETTER_ISSUED_I18N.en;
    var greet = emailUiStrings(lang).greeting.replace('{name}', (user && user.name) || 'there');
    var detailsLabel = (PULLLETTER_I18N[lang] || PULLLETTER_I18N.en).accepted.detailsLabel;
    var esc = function (v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
    var title = opts && opts.title ? String(opts.title).trim() : '';
    var body1 = title ? L.body1.replace('{title}', '<strong style="color:#fff;">' + esc(title) + '</strong>') : L.body1NoTitle;
    var noteHtml = note ? ('<div style="margin:20px 0;padding:16px;background:#1a1a1a;border-left:3px solid #4CAF50;"><span style="color:#999;font-size:11px;text-transform:uppercase;letter-spacing:1px;">' + detailsLabel + '</span><br><span style="color:#ccc;font-size:14px;">' + note + '</span></div>') : '';
    var html = '<h2 style="color:#fff;font-size:20px;font-weight:600;margin:0 0 16px;">' + L.heading + '</h2>'
      + '<p>' + greet + '</p>'
      + '<p>' + body1 + '</p>'
      + '<p>' + L.body2 + '</p>'
      + noteHtml
      + '<a href="' + FRONTEND_URL + '/mypage#mp-pullletters" style="display:inline-block;background:#fff;color:#000;padding:12px 32px;font-size:12px;font-weight:700;letter-spacing:1px;text-decoration:none;margin:8px 0 20px;">' + L.cta + '</a>'
      + '<p>' + L.body3 + '</p>'
      + teamInviteBlock(opts, lang, esc)
      + '<p style="margin-top:24px;">' + L.signoff + '<br><span style="color:#999;">' + L.team + '</span></p>';
    return { subject: L.subject, html: wrapHtml(html, lang) };
  },

  // 7d-2. 풀레터에 이름이 오른 팀원(PAP 회원)에게 알림 (2026-09-25, pullletterTeamCopy.js 설명 참고)
  pullletterTeamNotice(member, info, lang) {
    var TC = require('./pullletterTeamCopy');
    var L = TC.TEAM_NOTICE[lang] || TC.TEAM_NOTICE.en;
    var R = TC.ROLE[lang] || TC.ROLE.en;
    var esc = function (v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
    var i = info || {};
    var greet = emailUiStrings(lang).greeting.replace('{name}', esc((member && member.name) || R._));
    var title = i.title ? ' "' + esc(String(i.title).trim()) + '"' : '';
    var body1 = L.body1.replace('{requester}', esc(i.requester || '')).replace('{title}', title).replace('{role}', esc(R[i.role] || R._));
    var url = FRONTEND_URL + '/mypage?utm_source=pl_team_notice&utm_medium=email&utm_campaign=' + encodeURIComponent('pl-' + String(i.id || '').slice(0, 8)) + '#mp-pullletters';
    var html = '<h2 style="color:#fff;font-size:20px;font-weight:600;margin:0 0 16px;">' + esc(L.heading) + '</h2>'
      + '<p>' + greet + '</p>'
      + '<p>' + body1 + '</p>'
      + '<p>' + esc(L.body2) + '</p>'
      + '<a href="' + url + '" style="display:inline-block;background:#fff;color:#000;padding:12px 32px;font-size:12px;font-weight:700;letter-spacing:1px;text-decoration:none;margin:8px 0 20px;">' + esc(L.cta) + '</a>'
      + '<p style="color:#777;font-size:12px;">' + esc(L.foot) + '</p>';
    return { subject: L.subject, html: wrapHtml(html, lang) };
  },


  // 7d-3. 화보 공개 순간 크리에이터에게 공유용 링크 (2026-09-25, editorialLive.js)
  editorialLive(user, info, lang) {
    var L = (require('./editorialLiveCopy').LIVE[lang]) || require('./editorialLiveCopy').LIVE.en;
    var esc = function (v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
    var i = info || {};
    var title = String(i.title || '').trim();
    var url = String(i.url || FRONTEND_URL);
    var greet = emailUiStrings(lang).greeting.replace('{name}', esc((user && user.name) || '')).replace(/\s+,/, ',');
    var html = '<h2 style="color:#fff;font-size:20px;font-weight:600;margin:0 0 16px;">' + esc(L.heading) + '</h2>'
      + ((user && user.name) ? '<p>' + greet + '</p>' : '')
      + '<p>' + esc(L.body1.replace('{title}', title)) + '</p>'
      + '<p>' + esc(L.body2) + '</p>'
      + '<a href="' + esc(url) + '" style="display:inline-block;background:#fff;color:#000;padding:12px 32px;font-size:12px;font-weight:700;letter-spacing:1px;text-decoration:none;margin:8px 0 16px;">' + esc(L.cta) + '</a>'
      + '<div style="margin:8px 0 0;padding:14px 16px;background:#1a1a1a;"><span style="color:#999;font-size:11px;letter-spacing:1px;">' + esc(L.linkLabel) + '</span><br>'
      + '<span style="color:#fff;font-size:12px;word-break:break-all;">' + esc(url) + '</span></div>';
    // 2026-10-02 팀에게 보내기 — 크레딧에 걸린 비회원(제출자 1명당 약 7명)이 '내 크레딧 가져가기'로 들어오게. 모두에게.
    if (L.teamLine) html += '<p style="margin:16px 0 0;color:#bbb;font-size:12px;line-height:1.7;">' + esc(L.teamLine) + '</p>';
    // 2026-10-02 무료 회원에게만: 티어시트·고해상도는 스탠다드부터 (가장 자랑스러운 순간에 한 줄). 가격은 EUR_PRICES 와 같아야 한다(테스트).
    if (i.upsellUrl && L.dlHeading) {
      html += '<div style="margin:20px 0 0;padding:16px 18px;border:1px solid rgba(255,255,255,.14);">'
        + '<div style="color:#fff;font-size:14px;font-weight:700;margin:0 0 6px;">' + esc(L.dlHeading) + '</div>'
        + '<p style="margin:0 0 12px;color:#bbb;font-size:12px;line-height:1.7;">' + esc(L.dlBody) + '</p>'
        + '<a href="' + esc(String(i.upsellUrl)) + '" style="display:inline-block;background:#fff;color:#000;padding:10px 24px;font-size:11px;font-weight:700;letter-spacing:1px;text-decoration:none;">' + esc(L.dlCta) + '</a>'
        + '</div>';
    }
    return { subject: L.subject.replace('{title}', title), html: wrapHtml(html, lang) };
  },

  // 7d-4. 월간 2개월째 → 연간 제안 (2026-10-01, yearlyOffer.js). 한 번만.
  yearlyOffer(user, info, lang) {
    var L = (require('./yearlyOfferCopy').OFFER[lang]) || require('./yearlyOfferCopy').OFFER.en;
    var esc = function (v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
    var i = info || {};
    var url = String(i.url || (FRONTEND_URL + '/subscribe?billing=yearly'));
    var date = String(i.date || '');
    var greet = emailUiStrings(lang).greeting.replace('{name}', esc((user && user.name) || '')).replace(/\s+,/, ',');
    var html = '<h2 style="color:#fff;font-size:20px;font-weight:600;margin:0 0 16px;">' + esc(L.heading) + '</h2>'
      + ((user && user.name) ? '<p>' + greet + '</p>' : '')
      + '<p>' + esc(L.body1) + '</p>'
      + '<p>' + esc(L.body2.replace('{date}', date)) + '</p>'
      + '<a href="' + esc(url) + '" style="display:inline-block;background:#fff;color:#000;padding:12px 32px;font-size:12px;font-weight:700;letter-spacing:1px;text-decoration:none;margin:8px 0 20px;">' + esc(L.cta) + '</a>';
    return { subject: L.subject, html: wrapHtml(html, lang) };
  },

  // 7d-5. 캐스팅 콜 7일 선공개 — 연간 프리미엄만 (2026-10-02, castingCall.js). 캐스팅 콜 한 건당 한 번.
  castingCall(user, info, lang) {
    var L = (require('./castingCallCopy').CC[lang]) || require('./castingCallCopy').CC.en;
    var esc = function (v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
    var i = info || {};
    var title = String(i.title || '').trim();
    var body = String(i.body || '').trim();
    var url = String(i.url || (FRONTEND_URL + '/submission'));
    var greet = emailUiStrings(lang).greeting.replace('{name}', esc((user && user.name) || '')).replace(/\s+,/, ',');
    var html = '<h2 style="color:#fff;font-size:20px;font-weight:600;margin:0 0 16px;">' + esc(L.heading) + '</h2>'
      + ((user && user.name) ? '<p>' + greet + '</p>' : '')
      + '<p>' + esc(L.intro.replace('{publicAt}', String(i.publicAt || ''))) + '</p>'
      + '<div style="margin:16px 0;padding:16px 18px;background:#1a1a1a;border-left:3px solid #ffd43b;">'
      + '<div style="color:#fff;font-size:16px;font-weight:700;margin:0 0 8px;">' + esc(title) + '</div>'
      + '<div style="color:#ddd;font-size:13px;line-height:1.7;white-space:pre-line;">' + esc(body) + '</div>'
      + (i.deadline ? '<div style="color:#ffd43b;font-size:12px;margin-top:10px;">' + esc(L.deadline.replace('{deadline}', String(i.deadline))) + '</div>' : '')
      + '</div>'
      + '<a href="' + esc(url) + '" style="display:inline-block;background:#fff;color:#000;padding:12px 32px;font-size:12px;font-weight:700;letter-spacing:1px;text-decoration:none;margin:8px 0 20px;">' + esc(L.cta) + '</a>'
      + '<p style="color:#888;font-size:11px;margin:0;">' + esc(L.why) + '</p>';
    return { subject: L.subject.replace('{title}', title), html: wrapHtml(html, lang) };
  },

  // 7e. 기여자 프로필 연락 버튼 → 크리에이터에게 전달 (2026-09-13)
  contributorContact(creator, sender, handle, message, lang) {
    var L = CONTRIBUTOR_CONTACT_I18N[lang] || CONTRIBUTOR_CONTACT_I18N.en;
    var greet = emailUiStrings(lang).greeting.replace('{name}', (creator && creator.name) || 'there');
    var esc = function (v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
    var senderName = esc((sender && sender.name) || (sender && sender.email) || 'PAP member');
    var html = '<h2 style="color:#fff;font-size:20px;font-weight:600;margin:0 0 16px;">' + L.heading + '</h2>'
      + '<p>' + greet + '</p>'
      + '<p>' + L.body1.replace('{sender}', '<strong style="color:#fff;">' + senderName + '</strong>').replace('{handle}', esc(handle)) + '</p>'
      + '<div style="margin:20px 0;padding:16px;background:#1a1a1a;border-left:3px solid #c9a86a;"><span style="color:#999;font-size:11px;text-transform:uppercase;letter-spacing:1px;">' + L.msgLabel + '</span><br><span style="color:#eee;font-size:14px;line-height:1.7;white-space:pre-line;">' + esc(message) + '</span></div>'
      + '<p>' + L.body2 + '</p>'
      + '<p style="font-size:12px;color:#888;margin-top:24px;">' + L.foot + '</p>';
    return { subject: L.subject.replace('{sender}', (sender && sender.name) || (sender && sender.email) || 'PAP member'), html: wrapHtml(html, lang), replyTo: (sender && sender.email) || undefined };
  },

  // 7d. 풀레터 발급 4주 뒤 미제출 독촉 (2026-09-13)
  pullletterEditorialReminder(user, lang) {
    var L = PULLLETTER_EDITORIAL_REMINDER_I18N[lang] || PULLLETTER_EDITORIAL_REMINDER_I18N.en;
    var greet = emailUiStrings(lang).greeting.replace('{name}', (user && user.name) || 'there');
    var html = '<h2 style="color:#fff;font-size:20px;font-weight:600;margin:0 0 16px;">' + L.heading + '</h2>'
      + '<p>' + greet + '</p>'
      + '<p>' + L.body + '</p>'
      + '<a href="' + FRONTEND_URL + '/mypage#mp-pullletters" style="display:inline-block;background:#fff;color:#000;padding:12px 32px;font-size:12px;font-weight:700;letter-spacing:1px;text-decoration:none;margin-top:8px;">' + L.cta + '</a>';
    return { subject: L.subject, html: wrapHtml(html, lang) };
  },

  // 7c. Pull-letter revision requested (2026-08-25 도메니코 — 무드보드 피드백 왕복)
  pullletterRevision(user, note, lang) {
    var L = PULLLETTER_REVISION_I18N[lang] || PULLLETTER_REVISION_I18N.en;
    var greet = emailUiStrings(lang).greeting.replace('{name}', (user && user.name) || 'there');
    var noteHtml = note ? ('<div style="margin:20px 0;padding:16px;background:#1a1a1a;border-left:3px solid #E6B800;"><span style="color:#999;font-size:11px;text-transform:uppercase;letter-spacing:1px;">' + L.noteLabel + '</span><br><span style="color:#ccc;font-size:14px;white-space:pre-line;">' + note + '</span></div>') : '';
    var html = '<h2 style="color:#fff;font-size:20px;font-weight:600;margin:0 0 16px;">' + L.heading + '</h2>'
      + '<p>' + greet + '</p>'
      + '<p>' + L.body1 + '</p>'
      + noteHtml
      + '<p>' + L.body2 + '</p>'
      + '<a href="' + FRONTEND_URL + '/mypage#mp-pullletters" style="display:inline-block;background:#fff;color:#000;padding:12px 32px;font-size:12px;font-weight:700;letter-spacing:1px;text-decoration:none;margin-top:8px;">' + L.cta + '</a>';
    return { subject: L.subject, html: wrapHtml(html, lang) };
  },

  // 8. Subscription confirmation
  /* 2026-11-09 — 관리자가 회원 **한 사람**에게 직접 보내는 메일 (문의 응대·사과·안내).
   *
   * 왜 생겼나: 결제 중복 건으로 회원에게 사과 메일을 보내야 했는데 관리자 화면에
   * 그 수단이 아예 없었다. 도메니코가 Gmail 을 따로 열어 손으로 보내야 했고,
   * 그래서 **발송 기록도 남지 않았다.** 다음에 같은 회원이 문의하면 뭘 보냈는지
   * 아무도 모른다.
   *
   * 본문은 평문으로 받아 **이스케이프한다.** 관리자가 HTML 을 쓸 일은 없고,
   * 어디선가 복사해 붙인 텍스트에 꺾쇠가 섞여 메일 틀이 깨지거나 링크가 주입되는
   * 쪽이 훨씬 흔하고 위험하다. 줄바꿈만 <br> 로 살린다.
   * 받는 사람 언어로 메일 틀(머리말·꼬리말)이 맞춰진다 — 본문은 관리자가 쓴 그대로.
   */
  adminMessage(user, msg, lang) {
    const subject = String((msg && msg.subject) || '').trim() || 'PAP Magazine';
    const name = (user && (user.name || user.display_name)) || '';
    const bodyHtml = escapeHtml(String((msg && msg.body) || ''))
      .replace(/\r\n/g, '\n')
      .replace(/\n/g, '<br>');
    const greeting = name
      ? `<p style="color:#fff;font-size:15px;margin:0 0 18px;">${escapeHtml(name)},</p>`
      : '';
    return {
      subject,
      html: wrapHtml(
        `${greeting}<div style="color:#ccc;font-size:14px;line-height:1.8;">${bodyHtml}</div>`,
        lang
      ),
    };
  },

  subscriptionConfirmed(user, plan, lang) {
    const planLabels = {
      standard_monthly: 'Standard (Monthly)',
      standard_yearly: 'Standard (Yearly)',
      premium_monthly: 'Premium (Monthly)',
      premium_yearly: 'Premium (Yearly)',
    };
    const L = SUBSCRIPTION_I18N[lang] || SUBSCRIPTION_I18N.en;
    const greet = emailUiStrings(lang).greeting.replace('{name}', (user && user.name) || 'there');
    const planHtml = `<strong style="color:#fff;">${planLabels[plan] || plan}</strong>`;
    return {
      subject: L.subject,
      html: wrapHtml(`
        <h2 style="color:#fff;font-size:20px;font-weight:600;margin:0 0 16px;">${L.heading}</h2>
        <p>${greet}</p>
        <p>${L.body1.replace('{plan}', planHtml)}</p>
        <p>${L.body2}</p>
        <a href="${FRONTEND_URL}/subscribe" style="display:inline-block;background:#fff;color:#000;padding:12px 32px;font-size:12px;font-weight:700;letter-spacing:1px;text-decoration:none;margin-top:8px;">${L.cta}</a>
      `, lang),
    };
  },

  // 2026-08-03 시윤 4단계 — 무료체험 종료 3일 전 안내 메일.
  // 목적: 회원이 "모르는 사이에 결제됐다"고 느끼지 않게 하는 것 + 풀레터
  // 발급 조건(첫 결제 후)과 월 1건 상한을 결제 전에 한 번 더 알리는 것.
  // 호출: api/cron/trial-ending-reminder.js
  trialEndingSoon(user, opts) {
    const o = opts || {};
    const lang = (o.lang) || (user && user.language) || 'en';
    const L = TRIAL_ENDING_I18N[lang] || TRIAL_ENDING_I18N.en;
    const planLabels = {
      standard_monthly: 'Standard (Monthly)',
      standard_yearly: 'Standard (Yearly)',
      premium_monthly: 'Premium (Monthly)',
      premium_yearly: 'Premium (Yearly)',
    };
    const greet = emailUiStrings(lang).greeting.replace('{name}', (user && user.name) || 'there');
    const planLabel = planLabels[o.plan] || o.plan || 'PAP';
    const days = String(o.days == null ? 3 : o.days);
    const date = o.chargeDateKst || '-';
    return {
      subject: L.subject.replace('{days}', days),
      html: wrapHtml(`
        <h2 style="color:#fff;font-size:20px;font-weight:600;margin:0 0 16px;">${L.heading}</h2>
        <p>${greet}</p>
        <p>${L.body1.replace('{plan}', planLabel).replace('{date}', date)}</p>
        <p>${L.body2}</p>
        <p style="color:rgba(255,255,255,.55);font-size:13px;">${L.note}</p>
        <a href="${FRONTEND_URL}/subscribe" style="display:inline-block;background:#fff;color:#000;padding:12px 32px;font-size:12px;font-weight:700;letter-spacing:1px;text-decoration:none;margin-top:8px;">${L.cta}</a>
      `, lang),
    };
  },

  // ── Marketing newsletter templates ────────────────────────────────
  // Used by /api/cron/send-due-campaigns. Each takes the campaign row
  // (with payload), the recipient profile, and an unsubscribe token so
  // every email body carries a working one-click opt-out link.
  // Marketing wrapper (different from wrapHtml): light "footer" with
  // sender info + unsubscribe link as required by 정보통신망법 §50.

  weeklyEditorial: (campaign, user, unsubToken) => {
    const lang = (user && user.language) || 'en';
    const L = emailUiStrings(lang);
    const eds = (campaign.payload && campaign.payload.editorials) || [];
    const cards = eds.map(ed => `
      <tr><td style="padding-bottom:24px;">
        <a href="${withMailUtm(`${FRONTEND_URL}/editorial/${encodeURIComponent(ed.slug || ed.id)}`)}" style="text-decoration:none;color:inherit;display:block;">
          <img src="${ed.image}" alt="${escapeHtml(ed.title)}" width="520" style="display:block;width:100%;max-width:520px;height:auto;border:0;">
          <div style="padding:14px 4px 0;">
            <div style="font-size:10px;font-weight:700;letter-spacing:2px;color:#888;text-transform:uppercase;">${escapeHtml(ed.tagline || 'EDITORIAL')}</div>
            <div style="font-size:18px;font-weight:700;color:#fff;margin-top:6px;letter-spacing:.5px;">${escapeHtml(ed.title)}</div>
            ${ed.credit ? `<div style="font-size:11px;color:#777;margin-top:6px;">${escapeHtml(ed.credit)}</div>` : ''}
          </div>
        </a>
      </td></tr>
    `).join('');

    const greeting = user && user.display_name ? user.display_name : (user && user.email ? user.email.split('@')[0] : 'PAP Reader');
    return {
      subject: campaign.subject,
      html: wrapMarketing({
        preheader: campaign.preheader || L.editorialPreheader,
        body: `
          <div style="font-size:11px;color:#888;letter-spacing:2px;text-transform:uppercase;margin-bottom:4px;">${escapeHtml(mailChrome(lang).weekEditorials)}</div>
          <h1 style="font-size:26px;color:#fff;margin:0 0 8px;letter-spacing:.5px;line-height:1.25;">${escapeHtml(campaign.hero_headline || L.editorialTitle)}</h1>
          <p style="color:#999;font-size:13px;line-height:1.7;margin:0 0 24px;">${escapeHtml(campaign.hero_body || '')}</p>
          <div style="font-size:12px;color:#aaa;margin-bottom:24px;">${L.greeting.replace('{name}', `<strong style="color:#fff;">${escapeHtml(greeting)}</strong>`)}</div>
          <table width="100%" cellpadding="0" cellspacing="0">${cards}</table>
          <!-- 2026-09-03 — 웹을 큰 흰 버튼에서 텍스트 링크로 낮췄다.
               도메니코: "모든 사이트에서의 주 도달은 웹사이트가 아닌
               인스타그램이고 서브 도달은 웹사이트입니다."
               이 메일의 껍데기(wrapMarketing)에는 이미 IG 팔로우 흰 버튼이
               본문 바로 아래 붙는다. 본문에도 같은 크기의 흰 버튼이 있으면
               둘이 맞먹어 우선순위가 안 보인다. **버튼은 IG 하나만** 남기고
               웹은 링크로 둔다 — 지우지는 않는다(유료 사다리·헌법 8항). -->
          <a href="${withMailUtm(FRONTEND_URL + '/')}" style="display:inline-block;color:#aaa;font-size:11px;font-weight:600;letter-spacing:2px;text-decoration:underline;margin-top:8px;">${escapeHtml(mailChrome(lang).viewMore)}</a>
        `,
        unsubUrl: `${FRONTEND_URL}/api/auth/unsubscribe?token=${unsubToken}`,
        lang,
      }),
    };
  },

  // ── Weekly news (이주의 뉴스) ──────────────────────────────────
  // Uses the PAP Daily Briefing visual identity (brown header, numbered
  // circular badges, ART · FASHION · BEAUTY · CULTURE divider, dark
  // footer) so the weekly digest reads like an extension of the same
  // editorial product. Per editorial direction, the per-item SOURCE —
  // DATE line is NOT rendered (we don't want to advertise where the
  // raw news came from in a marketing email). The mandatory
  // unsubscribe link still lives in the footer below.
  //
  // i18n: when campaign.payload.i18n is present (AI-generated weekly
  // campaigns produce all 9 site locales), pick the recipient's
  // language → fall back to 'en' → fall back to the flat payload
  // shape (manual single-language campaigns). The pickI18n() helper
  // makes the fallback chain explicit.
  weeklyNews: (campaign, user, unsubToken) => {
    const lang = (user && user.language) || 'en';
    // 2026-09-25 — 비회원 구독자(/newsletter): 수신거부는 자기 토큰, 언어 바·알림 설정(회원 전용)은 뺀다.
    const isSignup = !!(user && user.kind === 'signup');
    const NL = nlCopy(lang);
    const unsubHref = isSignup
      ? `${FRONTEND_URL}/api/newsletter/unsubscribe?token=${unsubToken}`
      : `${FRONTEND_URL}/api/auth/unsubscribe?token=${unsubToken}`;
    // Fixed chrome strings (legal footer, unsubscribe, selector label)
    // follow the SAME locale as the article content, so the whole email
    // reads in one language end-to-end.
    const L = emailUiStrings(lang);
    // In-email language selector: one link per site locale, hitting
    // /api/email/language which flips profiles.email_language via the
    // same per-recipient token as the unsubscribe link (not consumed).
    // The recipient's current language renders bold + underlined.
    const langBar = SUPPORTED_LANGS.map(l => l === lang
      ? `<span style="color:#1a1a1a;font-weight:700;text-decoration:underline;white-space:nowrap;">${LANG_LABELS[l]}</span>`
      : `<a href="${FRONTEND_URL}/api/email/language?token=${unsubToken}&amp;lang=${l}" style="color:#999;text-decoration:none;white-space:nowrap;">${LANG_LABELS[l]}</a>`
    ).join(' &nbsp;·&nbsp; ');
    const view = pickI18nForWeekly(campaign, lang);
    const items = view.newsItems;
    /* 2026-09-25 — 언어 하나로 (도메니코 "언어는 하나로 통일되어야해").
     * 틀 문구·날짜·제목을 받는 사람 언어로. 날짜는 발송일(KST) 기준으로 코드가 만든다
     * (전에는 Claude 가 제목에 영문 날짜를 짐작해 넣었다: 9/21 발송분 제목이 "SEP 17"). */
    const W = weeklyCopy(lang);
    const issueDay = (() => {
      const at = campaign.scheduled_at ? Date.parse(campaign.scheduled_at) : NaN;
      if (Number.isFinite(at)) return new Date(at + 9 * 3600 * 1000);   // KST 달력 날짜
      const hd = campaign.payload && campaign.payload.headerDate;
      const p = hd ? Date.parse(hd + ' UTC') : NaN;
      return Number.isFinite(p) ? new Date(p) : new Date(Date.now() + 9 * 3600 * 1000);
    })();
    const headerDate = localDate(issueDay, lang);
    const issueLabel = W.issueLabel;
    const subject = W.subjectPrefix + ' — ' + localDate(issueDay, lang, { month: 'long', day: 'numeric' });
    const preheader = view.preheader || campaign.preheader || W.subjectPrefix;

    const cards = items.map((n, i) => `
      <tr><td style="padding:24px 28px 0;">
        <div style="display:inline-block;background:#6b1a1a;color:#ffffff;font-size:11px;font-weight:700;width:22px;height:22px;line-height:22px;text-align:center;border-radius:50%;margin-bottom:8px;">${String(i+1).padStart(2,'0')}</div>
        <div style="font-size:17px;font-weight:700;color:#1a1a1a;line-height:1.4;margin-bottom:6px;">${escapeHtml(n.title || '')}</div>
        ${n.summary ? `<div style="font-size:13.5px;color:#444;line-height:1.7;margin-bottom:4px;">${escapeHtml(n.summary)}</div>` : ''}
      </td></tr>
    `).join('');

    /* 2026-09-25 — THIS WEEK ON PAP (도메니코 "화보·기사 5개 + 외부 트렌드 뉴스 10개").
     * 뉴스 카드는 출처·링크가 없어 누를 곳이 없었다(PAP 클릭 주 1~4). PAP 화보·기사를 맨 위에:
     * 첫 장은 크게, 나머지는 두 칸씩. 링크는 전부 PAP + utm_campaign=회차명(회차별 성과 측정).
     * 이미지는 /api/img 프록시(1080px JPEG)로 — 원본이 수 MB 라 메일이 무거워진다. */
    const papItems = Array.isArray(campaign.payload && campaign.payload.papItems) ? campaign.payload.papItems.slice(0, 5) : [];
    const papHref = (u) => withMailUtm(u) + '&utm_campaign=' + encodeURIComponent(campaign.name || 'news-weekly');
    const papTitle = (p) => (p && p.titles && (p.titles[lang] || p.titles.en || p.titles._)) || '';
    const papImg = (u) => FRONTEND_URL + '/api/img?u=' + encodeURIComponent(u || '');
    const papKind = (p) => (p.kind === 'editorial' ? W.editorial : W.article);
    const papCell = (p, w) => `
        <a href="${papHref(p.url)}" style="text-decoration:none;color:#1a1a1a;display:block;">
          <img src="${papImg(p.image)}" width="${w}" style="display:block;width:100%;max-width:${w}px;height:auto;border:0;" alt="${escapeHtml(papTitle(p))}">
          <div style="font-size:9px;font-weight:700;color:#999;letter-spacing:2px;margin-top:10px;">${papKind(p)}</div>
          <div style="font-size:${w > 300 ? 19 : 14}px;font-weight:700;line-height:1.35;margin-top:4px;color:#1a1a1a;">${escapeHtml(papTitle(p))}</div>
        </a>`;
    const papRest = papItems.slice(1);
    const papRows = [];
    for (let i = 0; i < papRest.length; i += 2) {
      const a = papRest[i], b = papRest[i + 1];
      papRows.push(`<tr><td style="padding:18px 28px 0;"><table width="100%" cellpadding="0" cellspacing="0"><tr>
        <td width="50%" valign="top" style="padding-right:8px;">${papCell(a, 264)}</td>
        <td width="50%" valign="top" style="padding-left:8px;">${b ? papCell(b, 264) : ''}</td>
      </tr></table></td></tr>`);
    }
    const papBlock = papItems.length ? `
    <tr><td style="padding:6px 28px 0;font-size:10px;font-weight:700;color:#6b1a1a;letter-spacing:3px;">${escapeHtml(W.thisWeek)}</td></tr>
    <tr><td style="padding:12px 28px 0;">${papCell(papItems[0], 544)}</td></tr>
    ${papRows.join('')}
    <tr><td style="padding:26px 28px 0;"><hr style="border:none;border-top:1px solid #eee;"></td></tr>
    <tr><td style="padding:18px 28px 0;font-size:10px;font-weight:700;color:#6b1a1a;letter-spacing:3px;">${escapeHtml(W.trend)}</td></tr>` : '';

    // PAP Daily Briefing HTML — preserved byte-for-byte except for:
    //   1) date string says <issueLabel> — <headerDate>
    //   2) per-item SOURCE — DATE line removed
    //   3) added an unsubscribe row above the dark footer (legal requirement)
    const html = `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(W.subjectPrefix)}</title></head>
<body style="margin:0;padding:0;background:#f5f0eb;">
  <div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;">${escapeHtml(preheader)}</div>
  <table width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;font-family:'Inter',Helvetica,Arial,sans-serif;background:#ffffff;">
    <tr><td align="center" style="background-color:#6b1a1a;padding:28px 20px"><img src="https://lh3.googleusercontent.com/d/1IAVkzs1uAj10kM0P3h64ItZvB924WkET" width="50" style="display:block;" alt="PAP"></td></tr>
    <tr><td align="center" style="background-color:#f5f0eb;padding:14px 20px;font-size:10px;font-weight:600;color:#6b1a1a;letter-spacing:4px;">${escapeHtml(W.tagline)}</td></tr>
    <tr><td align="center" style="background-color:#f5f0eb;padding:0 20px 18px;font-size:13px;color:#999;">${escapeHtml(issueLabel)} &mdash; ${escapeHtml(headerDate)}</td></tr>
    ${papBlock}
    ${cards}
    <!-- 2026-08-08 — 도달점 CTA. 이 다이제스트에는 그동안 PAP 로 가는 링크가
         하나도 없었다(뉴스 카드는 텍스트, 링크는 수신거부·언어선택뿐).
         '재방문 엔진'이 아무 데도 안 보내고 있었던 것 — 성장 헌법 1·3조 위반.
         웹은 utm=newsletter, IG 는 ig-out?src=newsletter 로 둘 다 계측된다.

         2026-09-03 — 순서와 비중을 뒤집었다. 도메니코: "모든 사이트에서의
         주 도달은 웹사이트가 아닌 인스타그램이고 서브 도달은 웹사이트입니다."
         전에는 웹이 큰 버튼이고 IG 가 작은 밑줄 링크였다. 이제 IG 가 버튼,
         웹이 보조 링크다. **웹을 지우지는 않았다** — 유료 구독 사다리가 웹에
         있고 성장 헌법 8항이 한쪽 방향 제거를 금한다. 스레드·X·유튜브와 같은
         원칙이다: "우선시"는 "독점"이 아니다. -->
    <tr><td align="center" style="padding:28px 28px 4px;">
      <a href="${IG_FOLLOW_MAIL}" style="display:inline-block;background:#6b1a1a;color:#ffffff;padding:13px 32px;font-size:11px;font-weight:700;letter-spacing:2px;text-decoration:none;">${escapeHtml(W.follow)}</a>
    </td></tr>
    <tr><td align="center" style="padding:6px 28px 2px;font-size:11px;">
      <a href="${withMailUtm(FRONTEND_URL + '/')}" style="color:#6b1a1a;text-decoration:underline;font-weight:600;letter-spacing:1px;">${escapeHtml(W.viewSite)}</a>
    </td></tr>
    <tr><td style="padding:18px 28px 0;"><hr style="border:none;border-top:1px solid #eee;"></td></tr>
    <!-- Language selector: lets the recipient re-pick their newsletter
         locale without logging in. Current locale is bold/underlined. -->
    ${isSignup ? '' : `<tr><td align="center" style="padding:16px 28px 0;font-size:11px;color:#999;line-height:2;">
      <div style="font-size:9px;letter-spacing:2px;color:#bbb;text-transform:uppercase;margin-bottom:4px;">${escapeHtml(L.languageLabel)}</div>
      ${langBar}
    </td></tr>`}
    <!-- Legal: unsubscribe + sender info, required for marketing email.
         Localized to the recipient's locale (emailLocale.js). -->
    <tr><td style="padding:18px 28px 0;font-size:11px;color:#888;line-height:1.6;">
      ${isSignup ? escapeHtml(NL.footerNotice) : L.consentNotice.replace(/<strong>/g, '<strong style="color:#555;">')}
      &nbsp;·&nbsp;
      <a href="${unsubHref}" style="color:#6b1a1a;text-decoration:underline;">${escapeHtml(isSignup ? NL.unsubscribe : L.unsubscribe)}</a>
      ${isSignup ? '' : `&nbsp;·&nbsp;
      <a href="${FRONTEND_URL}/mypage#mp-preferences" style="color:#6b1a1a;text-decoration:underline;">${escapeHtml(L.managePrefs)}</a>`}
    </td></tr>
    <tr><td align="center" style="background-color:#1a1a1a;padding:28px 20px;margin-top:18px;">
      <div style="font-size:11px;font-weight:700;color:#ffffff;letter-spacing:4px;">P A P &nbsp; M A G A Z I N E</div>
      <div style="font-size:11px;color:#888;margin-top:6px;">pap-magazine.com | @pap_magazine</div>
    </td></tr>
  </table>
</body>
</html>`;
    return { subject, html };
  },
  // ── 비회원 뉴스레터: 확인 메일 · 환영 메일 (2026-09-25, 도메니코 "회원가입 없이 이메일만으로 받는 가입창") ──
  // 이중 확인: 확인 메일의 버튼을 눌러야 발송 대상이 된다(이탈리아 Garante 2025-06 결정 기준).
  // 확인 메일은 신청에 따른 거래성 안내라 광고 문구·IG 버튼을 넣지 않는다. 문구는 newsletterCopy.js (9개 언어).
  newsletterConfirm: ({ lang, confirmUrl }) => {
    const C = nlCopy(lang);
    return {
      subject: C.confirmSubject,
      html: nlShell(`
        <div style="font-size:22px;font-weight:700;color:#1a1a1a;line-height:1.35;margin:0 0 12px;">${escapeHtml(C.confirmHeadline)}</div>
        <div style="font-size:14px;color:#444;line-height:1.8;margin:0 0 26px;">${escapeHtml(C.confirmBody)}</div>
        <a href="${confirmUrl}" style="display:inline-block;background:#6b1a1a;color:#ffffff;padding:14px 34px;font-size:12px;font-weight:700;letter-spacing:2px;text-decoration:none;">${escapeHtml(C.confirmCta)}</a>
      `, ''),
    };
  },
  newsletterWelcome: ({ lang, unsubUrl }) => {
    const C = nlCopy(lang);
    const edUrl = withMailUtm(FRONTEND_URL + '/') + '&utm_campaign=newsletter_welcome';   // 홈 첫 줄이 최신 화보
    return {
      subject: C.welcomeSubject,
      html: nlShell(`
        <div style="font-size:22px;font-weight:700;color:#1a1a1a;line-height:1.35;margin:0 0 12px;">${escapeHtml(C.welcomeHeadline)}</div>
        <div style="font-size:14px;color:#444;line-height:1.8;margin:0 0 26px;">${escapeHtml(C.welcomeBody)}</div>
        <a href="${edUrl}" style="display:inline-block;background:#6b1a1a;color:#ffffff;padding:14px 34px;font-size:12px;font-weight:700;letter-spacing:2px;text-decoration:none;">${escapeHtml(C.welcomeCta)}</a>
        <div style="margin-top:22px;"><a href="${IG_FOLLOW_MAIL}" style="color:#6b1a1a;font-size:11px;font-weight:700;letter-spacing:2px;text-decoration:underline;">${escapeHtml(weeklyCopy(lang).follow)}</a></div>
      `, `<a href="${unsubUrl}" style="color:#6b1a1a;text-decoration:underline;">${escapeHtml(C.unsubscribe)}</a>`),
    };
  },
  // ── creator-report-card / creator-monthly (2026-09-24, 도메니코 "세 조각 설정해줘" ②·③) ──
  // 문구는 api/_lib/creatorMailCopy.js (9개 언어), 숫자 규칙은 api/_lib/creatorReport.js.
  // 디자인은 creatorPullletter 와 같은 웹사이트 문법(흰 카드 · 검정 헤더 · #891717).
  // 성적표는 게재된 본인 작품에 대한 안내(거래 부수 정보)라 수신거부 링크 대신 회신 안내를 둔다.
  // 월간 소식은 캠페인이라 weeklyNews 와 같은 수신거부·설정 링크를 단다.
  creatorReportCard: (data, lang) => {
    const { REPORT, LOCALE_TAG } = require('./creatorMailCopy');
    const R = require('./creatorReport');
    const C = REPORT[lang] || REPORT.en;
    const d = data || {};
    const title = String(d.title || '');
    const name = d.name ? String(d.name) : C.greetFallback;
    const MONT = "'Montserrat','Inter',Helvetica,Arial,sans-serif";
    const utm = 'utm_source=creator_report_card&utm_medium=email&utm_campaign=next_shoot';
    const dateStr = d.date ? new Date(String(d.date).slice(0, 10) + 'T00:00:00Z').toLocaleDateString(LOCALE_TAG[lang] || 'en-GB', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' }) : '';
    const ig = d.ig || null;
    const rows = [];
    if (ig && ig.reach > 0) {
      rows.push([C.reach, ig.reach], [C.likes, ig.likes], [C.saved, ig.saved], [C.shares, ig.shares]);
    }
    if (Number(d.web) > 0) rows.push([C.web, Number(d.web)]);
    const statRows = rows.map(([k, v], i) => `
        <tr><td style="padding:12px 0;border-top:1px solid #e5e5e5;font-size:13px;color:#555;">${escapeHtml(k)}</td>
            <td align="right" style="padding:12px 0;border-top:1px solid #e5e5e5;font-family:${MONT};font-size:${i === 0 ? 22 : 16}px;font-weight:800;color:${i === 0 ? '#891717' : '#111'};">${R.fmtNum(v)}</td></tr>`).join('');
    const pageUrl = d.slug ? `${FRONTEND_URL}/editorial/${encodeURIComponent(d.slug)}?utm_source=creator_report_card&utm_medium=email` : '';
    // 2026-12-11 팀 성적표 — 화보 한 편에 크레딧 평균 9.1명인데 메일은 제출자 한 명에게만 간다.
    // 주소는 크론이 만들어 넘긴다(_lib/teamReport). 없으면 이 칸을 통째로 뺀다.
    const teamUrl = (d.teamUrl && C.team && C.teamCta) ? String(d.teamUrl) : '';
    const subject = R.fill(C.subject, { title, days: d.days || '' });
    const html = `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>PAP</title>
<link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@700;800&family=Inter:wght@400;600;700&display=swap" rel="stylesheet"></head>
<body style="margin:0;padding:0;background:#f5f5f5;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f5;"><tr><td align="center" style="padding:0 0 32px;">
  <table width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;font-family:'Inter',-apple-system,Helvetica,Arial,sans-serif;background:#ffffff;">
    <tr><td align="center" style="background-color:#000000;padding:26px 20px;"><img src="${FRONTEND_URL}/pap-logo.png" width="72" style="display:block;" alt="PAP MAGAZINE"></td></tr>
    <tr><td align="center" style="padding:40px 32px 0;font-family:${MONT};font-size:10px;font-weight:800;color:#891717;letter-spacing:4px;text-transform:uppercase;">EDITORIAL REPORT</td></tr>
    <tr><td align="center" style="padding:12px 32px 0;font-family:${MONT};font-size:22px;font-weight:800;color:#111;line-height:1.4;letter-spacing:1px;text-transform:uppercase;">${escapeHtml(C.heading)}</td></tr>
    <tr><td style="padding:28px 40px 0;font-size:14px;color:#555;line-height:1.85;">${escapeHtml(R.fill(C.greet, { name }))}<br>${escapeHtml(R.fill(C.intro, { title: '"' + title + '"' }))}</td></tr>
    <tr><td style="padding:18px 40px 0;"><table width="100%" cellpadding="0" cellspacing="0">${statRows}</table></td></tr>
    <tr><td style="padding:10px 40px 0;font-size:11px;color:#999;line-height:1.6;">${escapeHtml(R.fill(C.asOf, { date: dateStr }))}</td></tr>
    ${pageUrl ? `<tr><td style="padding:14px 40px 0;"><a href="${pageUrl}" style="color:#111;font-size:13px;font-weight:700;">${escapeHtml(C.view)}</a></td></tr>` : ''}
    ${teamUrl ? `<tr><td style="padding:26px 40px 0;"><table width="100%" cellpadding="0" cellspacing="0"><tr><td style="background:#f5f5f5;padding:18px 20px;font-size:13px;color:#555;line-height:1.75;">${escapeHtml(C.team)}<br><a href="${escapeHtml(teamUrl)}" style="color:#891717;font-size:13px;font-weight:700;">${escapeHtml(C.teamCta)}</a></td></tr></table></td></tr>` : ''}
    <tr><td style="padding:28px 40px 0;font-size:14px;color:#555;line-height:1.85;border-top:0;">${escapeHtml(C.next)}</td></tr>
    <tr><td align="center" style="padding:24px 40px 0;">
      <a href="${FRONTEND_URL}/submission.html?${utm}" style="display:inline-block;background:#000000;color:#ffffff;padding:14px 36px;font-family:${MONT};font-size:11px;font-weight:800;letter-spacing:2.5px;text-transform:uppercase;text-decoration:none;">${escapeHtml(C.cta)}</a>
    </td></tr>
    <tr><td align="center" style="padding:14px 40px 0;"><a href="${FRONTEND_URL}/mypage?${utm}&utm_content=pullletter#mp-pullletters" style="color:#891717;font-size:12px;font-weight:700;">${escapeHtml(C.plCta)}</a></td></tr>
    <tr><td style="padding:30px 40px 30px;font-size:11px;color:#999;line-height:1.6;">${escapeHtml(C.footer)}</td></tr>
    <tr><td align="center" style="background-color:#1a1a1a;padding:24px 20px;"><div style="font-size:11px;font-weight:700;color:#ffffff;letter-spacing:4px;">P A P &nbsp; M A G A Z I N E</div></td></tr>
  </table>
  </td></tr></table>
</body>
</html>`;
    return { subject, html };
  },

  creatorMonthly: (campaign, user, unsubToken) => {
    const { MONTHLY, LOCALE_TAG } = require('./creatorMailCopy');
    const R = require('./creatorReport');
    const lang = (user && user.language) || 'en';
    const C = MONTHLY[lang] || MONTHLY.en;
    const U = emailUiStrings(lang);
    const p = (campaign && campaign.payload) || {};
    const month = R.monthLabel(p.month, LOCALE_TAG[lang]);
    const totals = p.totals || { n: 0, reach: 0 };
    const items = Array.isArray(p.items) ? p.items : [];
    const MONT = "'Montserrat','Inter',Helvetica,Arial,sans-serif";
    const utm = 'utm_source=creator_monthly&utm_medium=email&utm_campaign=' + encodeURIComponent('creator-monthly-' + (p.month || ''));
    // 제목·프리헤더는 수신자 언어. 관리자가 payload.i18n[lang] 로 덮을 수 있다 (weeklyNews 관례).
    const ov = (p.i18n || {})[lang] || {};
    const subject = ov.subject || R.fill(C.subject, { month });
    const preheader = ov.preheader || R.fill(C.preheader, { month });
    const statsText = totals.n > 0
      ? R.fill(C.stats, { month, n: totals.n, reach: R.fmtNum(totals.reach) })
      : R.fill(C.statsEmpty, { month });
    // 이달의 테마 (2026-09-24 도메니코 "키워드 기반 후보 중 내가 고른다"):
    //   · 고른 후보(payload.theme, 9개 언어)가 있으면 수신자 언어로 싣는다.
    //   · 한국어 수신자는 편집기 '헤드라인·본문' 칸(도메니코가 다듬은 글)이 우선.
    //   · 후보 없이 칸만 채웠으면 그 글을 모든 수신자에게 그대로 싣는다(종전 동작).
    //   · 둘 다 없으면 테마 블록을 싣지 않는다.
    const _chosen = p.theme && p.theme.i18n ? (p.theme.i18n[lang] || p.theme.i18n.en || null) : null;
    const _heroHead = String((campaign && campaign.hero_headline) || '').trim();
    const _heroBody = String((campaign && campaign.hero_body) || '').trim();
    const _useHero = (_heroHead || _heroBody) && (!_chosen || lang === 'ko');
    const themeHead = _useHero ? _heroHead : String((_chosen && _chosen.title) || '').trim();
    const themeBody = _useHero ? _heroBody : String((_chosen && _chosen.body) || '').trim();
    const themeBlock = (themeHead || themeBody) ? `
    <tr><td style="padding:30px 40px 0;"><div style="padding:18px 20px;background:#000;color:#fff;">
      <div style="font-family:${MONT};font-size:10px;font-weight:800;letter-spacing:3px;color:#c9a86a;text-transform:uppercase;">${escapeHtml(C.theme)}</div>
      ${themeHead ? `<div style="font-family:${MONT};font-size:17px;font-weight:800;margin-top:8px;line-height:1.4;">${escapeHtml(themeHead)}</div>` : ''}
      ${themeBody ? `<div style="font-size:13px;color:#ccc;margin-top:8px;line-height:1.7;white-space:pre-line;">${escapeHtml(themeBody)}</div>` : ''}
    </div></td></tr>` : '';
    const cards = items.map((it) => {
      const t = (lang !== 'ko' && it.title_en) ? it.title_en : it.title;
      const url = `${FRONTEND_URL}/editorial/${encodeURIComponent(it.slug)}?${utm}`;
      return `
        <tr><td style="padding:14px 0 0;"><a href="${url}" style="text-decoration:none;color:#111;">
          <table width="100%" cellpadding="0" cellspacing="0"><tr>
            <td width="96" valign="top"><img src="${escapeHtml(it.image)}" width="96" style="display:block;width:96px;height:120px;object-fit:cover;" alt=""></td>
            <td valign="top" style="padding-left:16px;">
              <div style="font-size:14px;font-weight:700;color:#111;line-height:1.5;">${escapeHtml(t)}</div>
              ${it.reach > 0 ? `<div style="margin-top:6px;font-family:${MONT};font-size:11px;font-weight:800;color:#891717;letter-spacing:1px;">${escapeHtml(C.reachLabel)} ${R.fmtNum(it.reach)}</div>` : ''}
            </td></tr></table></a></td></tr>`;
    }).join('');
    const langBar = SUPPORTED_LANGS.map((l) => l === lang
      ? `<span style="color:#111;font-weight:700;text-decoration:underline;white-space:nowrap;">${LANG_LABELS[l]}</span>`
      : `<a href="${FRONTEND_URL}/api/email/language?token=${unsubToken}&amp;lang=${l}" style="color:#999;text-decoration:none;white-space:nowrap;">${LANG_LABELS[l]}</a>`
    ).join(' &nbsp;·&nbsp; ');
    const html = `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(subject)}</title>
<link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@700;800&family=Inter:wght@400;600;700&display=swap" rel="stylesheet"></head>
<body style="margin:0;padding:0;background:#f5f5f5;">
  <div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;">${escapeHtml(preheader)}</div>
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f5;"><tr><td align="center" style="padding:0 0 32px;">
  <table width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;font-family:'Inter',-apple-system,Helvetica,Arial,sans-serif;background:#ffffff;">
    <tr><td align="center" style="background-color:#000000;padding:26px 20px;"><a href="${FRONTEND_URL}/?${utm}" style="text-decoration:none;"><img src="${FRONTEND_URL}/pap-logo.png" width="72" style="display:block;" alt="PAP MAGAZINE"></a></td></tr>
    <tr><td align="center" style="padding:40px 32px 0;font-family:${MONT};font-size:10px;font-weight:800;color:#891717;letter-spacing:4px;text-transform:uppercase;">${escapeHtml(C.kicker)}</td></tr>
    <tr><td align="center" style="padding:12px 32px 0;font-family:${MONT};font-size:22px;font-weight:800;color:#111;line-height:1.4;letter-spacing:1px;text-transform:uppercase;">${escapeHtml(R.fill(C.headline, { month }))}</td></tr>
    <tr><td style="padding:26px 40px 0;font-size:14px;color:#555;line-height:1.85;">${escapeHtml(statsText)}</td></tr>
    ${themeBlock}
    ${cards ? `<tr><td style="padding:30px 40px 0;"><div style="font-family:${MONT};font-size:10px;font-weight:800;color:#999;letter-spacing:3px;text-transform:uppercase;border-top:1px solid #e5e5e5;padding-top:20px;">${escapeHtml(C.featured)}</div><table width="100%" cellpadding="0" cellspacing="0">${cards}</table></td></tr>` : ''}
    <tr><td style="padding:32px 40px 0;"><div style="border-top:1px solid #e5e5e5;padding-top:22px;font-family:${MONT};font-size:15px;font-weight:800;color:#111;">${escapeHtml(C.nextTitle)}</div>
      <div style="font-size:14px;color:#555;line-height:1.85;margin-top:8px;">${escapeHtml(C.nextBody)}</div></td></tr>
    <tr><td align="center" style="padding:24px 40px 0;">
      <a href="${FRONTEND_URL}/submission.html?${utm}" style="display:inline-block;background:#000000;color:#ffffff;padding:14px 36px;font-family:${MONT};font-size:11px;font-weight:800;letter-spacing:2.5px;text-transform:uppercase;text-decoration:none;">${escapeHtml(C.cta)}</a>
    </td></tr>
    <tr><td align="center" style="padding:14px 40px 0;"><a href="${FRONTEND_URL}/mypage?${utm}&utm_content=pullletter#mp-pullletters" style="color:#891717;font-size:12px;font-weight:700;">${escapeHtml(C.plCta)}</a></td></tr>
    <tr><td align="center" style="padding:30px 28px 0;font-size:11px;color:#999;line-height:1.9;">${langBar}</td></tr>
    <tr><td style="padding:18px 28px 0;font-size:11px;color:#888;line-height:1.6;">
      ${U.consentNotice.replace(/<strong>/g, '<strong style="color:#555;">')}
      &nbsp;·&nbsp;
      <a href="${FRONTEND_URL}/api/auth/unsubscribe?token=${unsubToken}" style="color:#6b1a1a;text-decoration:underline;">${escapeHtml(U.unsubscribe)}</a>
      &nbsp;·&nbsp;
      <a href="${FRONTEND_URL}/mypage#mp-preferences" style="color:#6b1a1a;text-decoration:underline;">${escapeHtml(U.managePrefs)}</a>
    </td></tr>
    <tr><td align="center" style="background-color:#1a1a1a;padding:28px 20px;">
      <div style="font-size:11px;font-weight:700;color:#ffffff;letter-spacing:4px;">P A P &nbsp; M A G A Z I N E</div>
      <div style="font-size:11px;color:#888;margin-top:6px;">pap-magazine.com | @pap_magazine</div>
    </td></tr>
  </table>
  </td></tr></table>
</body>
</html>`;
    return { subject, html };
  },

  // ── creator-pullletter — 풀레터 소개 캠페인 (2026-08-26) ─────────
  // 유료 구독자 늘리기 1탄-②: 이미 서브미션을 제출한 무료 크리에이터
  // (payload.audience='submitters_free', 발송기 측에서 세그먼트)에게
  // 풀레터 제도를 소개한다. 약속은 subscribe 페이지와 동일한 실제
  // 혜택만: Pull-Letter 요청 월 1건 + 전체 에디토리얼 아카이브.
  //
  // 디자인은 웹사이트(pap-styles.css)를 그대로 따른다 (2026-08-26 지시):
  //   · 검정 헤더 + 흰 로고(pap-logo.png), 페이지 배경 #f5f5f5(--bg)
  //   · 브랜드 레드 #891717(--pap-red), 그레이 #e5e5e5/#999/#555
  //   · 헤딩 Montserrat 800 대문자 자간, 본문 Inter (메일 클라이언트가
  //     웹폰트를 막으면 Helvetica 볼드로 폴백해도 같은 인상 유지)
  //   · 혜택 박스는 subscribe 페이지의 검정 플랜카드 + 흰 CTA 문법
  // 수신거부·언어선택·법적 고지는 weeklyNews 와 동일 규격.
  creatorPullletter: (campaign, user, unsubToken) => {
    const lang = (user && user.language) || 'en';
    const L = emailUiStrings(lang);
    const langBar = SUPPORTED_LANGS.map(l => l === lang
      ? `<span style="color:#111;font-weight:700;text-decoration:underline;white-space:nowrap;">${LANG_LABELS[l]}</span>`
      : `<a href="${FRONTEND_URL}/api/email/language?token=${unsubToken}&amp;lang=${l}" style="color:#999;text-decoration:none;white-space:nowrap;">${LANG_LABELS[l]}</a>`
    ).join(' &nbsp;·&nbsp; ');

    /* 2026-09-25 — 9개 언어 (도메니코 "각자의 언어로"). 전에는 ko·en 뿐이라 나머지 7개 언어 수신자가
     * 메일 전체를 영어로 받았다. 한국어는 사이트 표기대로 "풀레터", 소제목도 한국어. 제품 이름 Pull Letter 는
     * 사이트 메뉴(PULL-LETTER)처럼 다른 언어에서는 라틴 글자 그대로 둔다. */
    const COPY = {
      ko: {
        subject: 'PAP 공식 풀레터, 크리에이터를 위한 샘플 대여 공문',
        preheader: '제출해 주신 작업 잘 봤습니다. PAP 공식 풀레터 제도를 소개합니다.',
        kicker: '크리에이티브 팀을 위해',
        headline: 'PAP 공식 풀레터를 소개합니다',
        p1: 'PAP 매거진에 작업을 제출해 주신 크리에이터분께 안내드립니다. 풀레터는 매거진 명의의 공식 공문으로, 브랜드·쇼룸 샘플 대여는 물론 로케이션 섭외 등 촬영과 관련한 협조를 요청하는 자리에서 PAP와 촬영을 진행한다는 사실을 공식적으로 증명하는 문서입니다.',
        p2: '발급은 심사제입니다. 제출하신 무드보드의 방향과 포토그래퍼의 포트폴리오가 PAP의 에디토리얼 미감과 맞는지 에디토리얼 팀이 검토하며, 승인된 요청에 한해 포토그래퍼·스타일리스트 이름과 발급일이 명시된 PDF 공문이 발급됩니다.',
        stepsTitle: '진행 방식',
        steps: ['마이페이지에서 무드보드와 팀 정보 제출', '에디토리얼 팀 심사 · 피드백 (무드보드와 포트폴리오가 PAP의 방향과 맞아야 승인됩니다)', '승인 시 PDF 공문 발급 (발급일로부터 2개월 유효)'],
        cta: '풀레터 요청하기',
        footnote: '풀레터 요청은 프리미엄 멤버십에 포함되어 있으며 월 1건 요청할 수 있습니다.',
        footnoteLink: '멤버십 안내',
      },
      en: {
        subject: 'The Official PAP Pull Letter for Creative Teams',
        preheader: 'You have submitted work to PAP. Introducing the official PAP Pull Letter.',
        kicker: 'FOR CREATIVE TEAMS',
        headline: 'The Official PAP Pull Letter',
        p1: 'You are receiving this because you have submitted work to PAP Magazine. A Pull Letter is an official letter issued in the magazine’s name: formal proof that you are shooting with PAP, used when pulling samples from brands and showrooms, negotiating locations, and requesting production support of any kind.',
        p2: 'Issuance is selective. The editorial team reviews whether your moodboard and the photographer’s portfolio align with PAP’s editorial aesthetic; only approved requests receive a PDF letter carrying the photographer and stylist names and the date of issue.',
        stepsTitle: 'HOW IT WORKS',
        steps: ['Submit your moodboard and team details from My Page', 'Editorial review and feedback (the moodboard and portfolio must align with PAP’s direction)', 'If approved, a PDF letter is issued, valid for two months from the date of issue'],
        cta: 'Request a Pull Letter',
        footnote: 'Pull Letter requests are part of the Premium membership, with one request per month.',
        footnoteLink: 'About membership',
      },
      it: {
        subject: 'La Pull Letter ufficiale di PAP per i team creativi',
        preheader: 'Hai inviato un lavoro a PAP. Ti presentiamo la Pull Letter ufficiale di PAP.',
        kicker: 'PER I TEAM CREATIVI',
        headline: 'La Pull Letter ufficiale di PAP',
        p1: 'Ricevi questa email perché hai inviato un lavoro a PAP Magazine. La Pull Letter è una lettera ufficiale emessa a nome della rivista: la prova formale che stai scattando con PAP, da presentare quando chiedi campioni a brand e showroom, cerchi location e richiedi qualsiasi supporto alla produzione.',
        p2: 'Il rilascio è selettivo. Il team editoriale valuta se il tuo moodboard e il portfolio del fotografo sono in linea con l’estetica editoriale di PAP; solo le richieste approvate ricevono una lettera in PDF con i nomi di fotografo e stylist e la data di emissione.',
        stepsTitle: 'COME FUNZIONA',
        steps: ['Invia moodboard e dati del team da La mia pagina', 'Revisione e feedback del team editoriale (moodboard e portfolio devono essere in linea con la direzione di PAP)', 'Se approvata, ricevi la lettera in PDF, valida due mesi dalla data di emissione'],
        cta: 'Richiedi una Pull Letter',
        footnote: 'Le richieste di Pull Letter sono incluse nella membership Premium, una al mese.',
        footnoteLink: 'Scopri la membership',
      },
      fr: {
        subject: 'La Pull Letter officielle de PAP pour les équipes créatives',
        preheader: 'Vous avez soumis un travail à PAP. Découvrez la Pull Letter officielle de PAP.',
        kicker: 'POUR LES ÉQUIPES CRÉATIVES',
        headline: 'La Pull Letter officielle de PAP',
        p1: 'Vous recevez cet e-mail parce que vous avez soumis un travail à PAP Magazine. La Pull Letter est une lettre officielle émise au nom du magazine : la preuve formelle que vous shootez avec PAP, à présenter pour emprunter des pièces auprès des marques et des showrooms, obtenir des lieux de prise de vue et demander tout soutien à la production.',
        p2: 'La délivrance est sélective. L’équipe éditoriale vérifie que votre moodboard et le portfolio du photographe correspondent à l’esthétique éditoriale de PAP ; seules les demandes approuvées reçoivent une lettre PDF mentionnant les noms du photographe et du styliste ainsi que la date d’émission.',
        stepsTitle: 'COMMENT ÇA MARCHE',
        steps: ['Envoyez votre moodboard et les informations de l’équipe depuis Mon compte', 'Examen et retour de l’équipe éditoriale (le moodboard et le portfolio doivent correspondre à la direction de PAP)', 'Si la demande est approuvée, une lettre PDF est émise, valable deux mois à compter de sa date d’émission'],
        cta: 'Demander une Pull Letter',
        footnote: 'Les demandes de Pull Letter sont incluses dans l’abonnement Premium, à raison d’une par mois.',
        footnoteLink: 'Découvrir l’abonnement',
      },
      es: {
        subject: 'La Pull Letter oficial de PAP para equipos creativos',
        preheader: 'Has enviado tu trabajo a PAP. Te presentamos la Pull Letter oficial de PAP.',
        kicker: 'PARA EQUIPOS CREATIVOS',
        headline: 'La Pull Letter oficial de PAP',
        p1: 'Recibes este correo porque has enviado tu trabajo a PAP Magazine. La Pull Letter es una carta oficial emitida en nombre de la revista: la prueba formal de que estás haciendo una sesión con PAP, útil para pedir muestras a marcas y showrooms, conseguir localizaciones y solicitar cualquier apoyo a la producción.',
        p2: 'La emisión es selectiva. El equipo editorial revisa si tu moodboard y el portafolio del fotógrafo encajan con la estética editorial de PAP; solo las solicitudes aprobadas reciben una carta en PDF con los nombres del fotógrafo y del estilista y la fecha de emisión.',
        stepsTitle: 'CÓMO FUNCIONA',
        steps: ['Envía tu moodboard y los datos del equipo desde Mi página', 'Revisión y comentarios del equipo editorial (el moodboard y el portafolio deben encajar con la dirección de PAP)', 'Si se aprueba, se emite una carta en PDF, válida durante dos meses desde la fecha de emisión'],
        cta: 'Solicitar una Pull Letter',
        footnote: 'Las solicitudes de Pull Letter están incluidas en la membresía Premium, con una solicitud al mes.',
        footnoteLink: 'Ver la membresía',
      },
      ja: {
        subject: 'クリエイティブチームのための PAP 公式 Pull Letter',
        preheader: 'PAP に作品をご提出いただいた方へ。PAP 公式 Pull Letter のご案内です。',
        kicker: 'クリエイティブチームへ',
        headline: 'PAP 公式 Pull Letter のご案内',
        p1: 'PAPマガジンに作品をご提出いただいたクリエイターの皆さまへお送りしています。Pull Letter は誌名で発行する公式レターで、ブランドやショールームからのサンプル貸し出し、ロケーションの交渉など、撮影に関わる協力を依頼する場面で、PAP との撮影であることを正式に証明する書類です。',
        p2: '発行は審査制です。ご提出のムードボードとフォトグラファーのポートフォリオが PAP のエディトリアルの美意識に合うかを編集部が確認し、承認されたリクエストにのみ、フォトグラファーとスタイリストの名前、発行日を記載した PDF レターを発行します。',
        stepsTitle: 'ご利用の流れ',
        steps: ['マイページからムードボードとチーム情報を提出', '編集部による審査とフィードバック(ムードボードとポートフォリオが PAP の方向性に合うことが承認の条件です)', '承認されると PDF レターを発行(発行日から2か月間有効)'],
        cta: 'Pull Letter を申請する',
        footnote: 'Pull Letter の申請はプレミアムメンバーシップに含まれ、月1件まで申請できます。',
        footnoteLink: 'メンバーシップについて',
      },
      zh: {
        subject: 'PAP 官方 Pull Letter:为创意团队准备的借样公函',
        preheader: '感谢你向 PAP 投稿。向你介绍 PAP 官方 Pull Letter。',
        kicker: '致创意团队',
        headline: 'PAP 官方 Pull Letter 介绍',
        p1: '你收到这封邮件,是因为你曾向 PAP 杂志投稿。Pull Letter 是以杂志名义出具的官方公函,在向品牌和陈列室借样、洽谈拍摄场地以及申请各类制作协助时,可正式证明你正在与 PAP 合作拍摄。',
        p2: '公函实行审核制。编辑团队会评估你的情绪板与摄影师作品集是否契合 PAP 的编辑美学,只有通过审核的申请才会获得注明摄影师、造型师姓名及签发日期的 PDF 公函。',
        stepsTitle: '申请流程',
        steps: ['在“我的页面”提交情绪板和团队信息', '编辑团队审核并反馈(情绪板与作品集需契合 PAP 的方向才能通过)', '通过后签发 PDF 公函(自签发之日起两个月内有效)'],
        cta: '申请 Pull Letter',
        footnote: 'Pull Letter 申请包含在高级会员权益中,每月可申请 1 次。',
        footnoteLink: '了解会员',
      },
      ru: {
        subject: 'Официальный Pull Letter от PAP для креативных команд',
        preheader: 'Вы отправляли работу в PAP. Рассказываем об официальном Pull Letter от PAP.',
        kicker: 'ДЛЯ КРЕАТИВНЫХ КОМАНД',
        headline: 'Официальный Pull Letter от PAP',
        p1: 'Вы получили это письмо, потому что отправляли свою работу в PAP Magazine. Pull Letter является официальным письмом от имени журнала и формально подтверждает, что вы снимаете для PAP. Оно помогает брать образцы у брендов и шоурумов, договариваться о локациях и запрашивать любую помощь в продакшене.',
        p2: 'Выдача проходит через отбор. Редакция оценивает, соответствуют ли ваш мудборд и портфолио фотографа эстетике PAP; только одобренные запросы получают письмо в PDF с именами фотографа и стилиста и датой выдачи.',
        stepsTitle: 'КАК ЭТО РАБОТАЕТ',
        steps: ['Отправьте мудборд и данные команды в разделе «Моя страница»', 'Проверка и отзыв редакции (мудборд и портфолио должны соответствовать направлению PAP)', 'После одобрения выдаётся письмо в PDF, действительное два месяца с даты выдачи'],
        cta: 'Запросить Pull Letter',
        footnote: 'Запросы Pull Letter входят в премиум-подписку: один запрос в месяц.',
        footnoteLink: 'О подписке',
      },
      de: {
        subject: 'Der offizielle PAP Pull Letter für Kreativteams',
        preheader: 'Du hast eine Arbeit bei PAP eingereicht. Wir stellen dir den offiziellen PAP Pull Letter vor.',
        kicker: 'FÜR KREATIVTEAMS',
        headline: 'Der offizielle PAP Pull Letter',
        p1: 'Du erhältst diese E-Mail, weil du eine Arbeit bei PAP Magazine eingereicht hast. Der Pull Letter ist ein offizielles Schreiben im Namen des Magazins und belegt formell, dass du mit PAP shootest. Du nutzt ihn, um Samples bei Marken und Showrooms anzufragen, Locations zu verhandeln und jede Art von Produktionsunterstützung zu erbitten.',
        p2: 'Die Ausstellung ist selektiv. Die Redaktion prüft, ob dein Moodboard und das Portfolio des Fotografen zur redaktionellen Ästhetik von PAP passen; nur genehmigte Anfragen erhalten ein PDF-Schreiben mit den Namen von Fotograf und Stylist sowie dem Ausstellungsdatum.',
        stepsTitle: 'SO FUNKTIONIERT ES',
        steps: ['Moodboard und Teamangaben unter „Meine Seite“ einreichen', 'Prüfung und Feedback der Redaktion (Moodboard und Portfolio müssen zur Richtung von PAP passen)', 'Nach Genehmigung wird ein PDF-Schreiben ausgestellt, zwei Monate ab Ausstellungsdatum gültig'],
        cta: 'Pull Letter anfragen',
        footnote: 'Pull-Letter-Anfragen sind in der Premium-Mitgliedschaft enthalten, eine Anfrage pro Monat.',
        footnoteLink: 'Zur Mitgliedschaft',
      },
    };
    const C = COPY[lang] || COPY.en;
    // 제목·프리헤더는 수신자 언어를 따른다. DB의 campaign.subject 는
    // NOT NULL 제약용 관리 라벨일 뿐 — 그걸 그대로 쓰면 영어 수신자도
    // 한국어 제목을 받는다. 언어별 오버라이드가 필요하면
    // payload.i18n[lang].subject 로 넣는다 (weeklyNews 관례와 동일).
    const ov = ((campaign && campaign.payload && campaign.payload.i18n) || {})[lang] || {};
    const subject = ov.subject || C.subject;
    const preheader = ov.preheader || C.preheader;
    // 주 CTA는 '판매 페이지'가 아니라 실제로 풀레터를 신청하는 곳
    // (마이페이지 풀레터 섹션)으로 보낸다 — 2026-08-26 도메니코 지시:
    // 가입 유도가 적나라하게 드러나지 않게. 무료 회원은 신청 과정에서
    // 프리미엄 요건(서버측 게이트)을 자연스럽게 만난다. 멤버십 링크는
    // 하단 각주로만 두되, 낚시가 되지 않도록 각주에 요건을 명시한다.
    const ctaUrl = `${FRONTEND_URL}/mypage?utm_source=creator_pullletter_campaign&utm_medium=email#mp-pullletters`;
    const membershipUrl = `${FRONTEND_URL}/subscribe?utm_source=creator_pullletter_campaign&utm_medium=email`;
    const MONT = "'Montserrat','Inter',Helvetica,Arial,sans-serif";

    const html = `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(C.headline)}</title>
<link href="https://fonts.googleapis.com/css2?family=Montserrat:wght@700;800&family=Inter:wght@400;600;700&display=swap" rel="stylesheet"></head>
<body style="margin:0;padding:0;background:#f5f5f5;">
  <div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;">${escapeHtml(preheader)}</div>
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f5;"><tr><td align="center" style="padding:0 0 32px;">
  <table width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;font-family:'Inter',-apple-system,Helvetica,Arial,sans-serif;background:#ffffff;">
    <tr><td align="center" style="background-color:#000000;padding:26px 20px;"><a href="${FRONTEND_URL}/?utm_source=creator_pullletter_campaign&utm_medium=email" style="text-decoration:none;"><img src="${FRONTEND_URL}/pap-logo.png" width="72" style="display:block;" alt="PAP MAGAZINE"></a></td></tr>
    <tr><td align="center" style="padding:44px 32px 0;font-family:${MONT};font-size:10px;font-weight:800;color:#891717;letter-spacing:4px;text-transform:uppercase;">${escapeHtml(C.kicker)}</td></tr>
    <tr><td align="center" style="padding:14px 32px 0;font-family:${MONT};font-size:22px;font-weight:800;color:#111;line-height:1.4;letter-spacing:1px;text-transform:uppercase;">${escapeHtml(C.headline)}</td></tr>
    <tr><td align="center" style="padding:18px 32px 0;"><div style="width:36px;height:2px;background:#891717;font-size:0;line-height:0;">&nbsp;</div></td></tr>
    <tr><td style="padding:26px 40px 0;font-size:14px;color:#555;line-height:1.85;">${escapeHtml(C.p1)}</td></tr>
    <tr><td style="padding:14px 40px 0;font-size:14px;color:#555;line-height:1.85;">${escapeHtml(C.p2)}</td></tr>
    <tr><td style="padding:30px 40px 0;">
      <table width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #e5e5e5;">
        <tr><td colspan="2" style="padding:20px 0 4px;font-family:${MONT};font-size:10px;font-weight:800;color:#999;letter-spacing:3px;text-transform:uppercase;">${escapeHtml(C.stepsTitle)}</td></tr>
        ${C.steps.map((st, i) => `
        <tr><td width="30" valign="top" style="padding:10px 0 0;font-family:${MONT};font-weight:800;color:#891717;font-size:12px;letter-spacing:1px;line-height:1.9;">0${i + 1}</td><td valign="top" style="padding:10px 0 0;font-size:13.5px;color:#555;line-height:1.7;">${escapeHtml(st)}</td></tr>`).join('')}
      </table>
    </td></tr>
    <tr><td align="center" style="padding:30px 40px 0;">
      <a href="${ctaUrl}" style="display:inline-block;background:#000000;color:#ffffff;padding:14px 40px;font-family:${MONT};font-size:11px;font-weight:800;letter-spacing:2.5px;text-transform:uppercase;text-decoration:none;border:1.5px solid #000000;">${escapeHtml(C.cta)}</a>
    </td></tr>
    <tr><td align="center" style="padding:16px 40px 0;font-size:11.5px;color:#999;line-height:1.7;">${escapeHtml(C.footnote)} <a href="${membershipUrl}" style="color:#999;text-decoration:underline;">${escapeHtml(C.footnoteLink)}</a></td></tr>
    <tr><td style="padding:32px 40px 0;"><hr style="border:none;border-top:1px solid #e5e5e5;"></td></tr>
    <tr><td align="center" style="padding:18px 32px 0;font-size:11px;color:#999;line-height:2;">
      <div style="font-family:${MONT};font-size:9px;font-weight:700;letter-spacing:2px;color:#999;text-transform:uppercase;margin-bottom:4px;">${escapeHtml(L.languageLabel)}</div>
      ${langBar}
    </td></tr>
    <tr><td style="padding:18px 40px 28px;font-size:11px;color:#777;line-height:1.6;">
      ${L.consentNotice.replace(/<strong>/g, '<strong style="color:#555;">')}
      &nbsp;·&nbsp;
      <a href="${FRONTEND_URL}/api/auth/unsubscribe?token=${unsubToken}" style="color:#891717;text-decoration:underline;">${escapeHtml(L.unsubscribe)}</a>
      &nbsp;·&nbsp;
      <a href="${FRONTEND_URL}/mypage#mp-preferences" style="color:#891717;text-decoration:underline;">${escapeHtml(L.managePrefs)}</a>
    </td></tr>
    <tr><td align="center" style="background-color:#000000;padding:30px 20px;">
      <div style="font-family:${MONT};font-size:11px;font-weight:800;color:#ffffff;letter-spacing:5px;">P A P &nbsp; M A G A Z I N E</div>
      <div style="font-size:10px;color:#999;margin-top:8px;letter-spacing:1px;">${escapeHtml(weeklyCopy(lang).tagline)}</div>
      <div style="font-size:11px;color:#777;margin-top:8px;">pap-magazine.com | @pap_magazine</div>
    </td></tr>
  </table>
  </td></tr></table>
</body>
</html>`;
    return { subject, html };
  },
};

// ── i18n picker for weeklyNews ────────────────────────────────────
// Resolves the "what content should THIS recipient see" question with
// a four-step fallback chain:
//   1) campaign.payload.i18n[lang]  — exact-match locale
//   2) campaign.payload.i18n.en     — English fallback (the canonical
//      default for any locale not in our supported set)
//   3) campaign.payload.{subject, newsItems, ...} — flat payload from
//      manually-created single-language campaigns
//   4) campaign.{subject, preheader, ...} — last-resort top-level fields
//
// Anything missing falls through to the next step, so a half-translated
// campaign still renders SOMETHING readable rather than crashing.
function pickI18nForWeekly(campaign, lang) {
  const payload = campaign.payload || {};
  const i18n = payload.i18n;
  const flatItems = Array.isArray(payload.newsItems) ? payload.newsItems : [];
  if (i18n && typeof i18n === 'object') {
    const pref = i18n[lang] || i18n.en || {};
    return {
      subject:       pref.subject       || campaign.subject || '',
      preheader:     pref.preheader     || campaign.preheader || '',
      hero_headline: pref.hero_headline || campaign.hero_headline || '',
      hero_body:     pref.hero_body     || campaign.hero_body || '',
      newsItems:     Array.isArray(pref.newsItems) ? pref.newsItems
                    : (Array.isArray(i18n.en && i18n.en.newsItems) ? i18n.en.newsItems
                    : flatItems),
    };
  }
  // Legacy single-language campaign (admin typed in one locale via the UI)
  return {
    subject: campaign.subject || '',
    preheader: campaign.preheader || '',
    hero_headline: campaign.hero_headline || '',
    hero_body: campaign.hero_body || '',
    newsItems: flatItems,
  };
}

// ── Marketing wrapper ─────────────────────────────────────────────
// Distinct from wrapHtml(): adds preheader text (preview snippet in
// Gmail/Outlook inbox), an unsubscribe link in the footer, and the
// sender-info block required by 정보통신망법 §50.
/* 비회원 뉴스레터 메일 껍데기 (2026-09-25) — 주간 뉴스와 같은 브라운 헤더. */
function nlShell(inner, footer) {
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>PAP</title></head>
<body style="margin:0;padding:0;background:#f5f0eb;">
  <table width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;font-family:'Inter',Helvetica,Arial,sans-serif;background:#ffffff;">
    <tr><td align="center" style="background-color:#6b1a1a;padding:28px 20px"><img src="https://lh3.googleusercontent.com/d/1IAVkzs1uAj10kM0P3h64ItZvB924WkET" width="50" style="display:block;" alt="PAP"></td></tr>
    <tr><td style="padding:40px 32px 36px;">${inner}</td></tr>
    ${footer ? `<tr><td style="padding:0 32px 24px;font-size:11px;color:#888;line-height:1.6;">${footer}</td></tr>` : ''}
    <tr><td align="center" style="background-color:#1a1a1a;padding:24px 20px;">
      <div style="font-size:11px;font-weight:700;color:#ffffff;letter-spacing:4px;">P A P &nbsp; M A G A Z I N E</div>
      <div style="font-size:11px;color:#888;margin-top:6px;">pap-magazine.com | @pap_magazine</div>
    </td></tr>
  </table>
</body></html>`;
}

function escapeHtml(s) {
  if (s == null) return '';
  return String(s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function wrapMarketing({ preheader, body, unsubUrl, lang }) {
  // Footer chrome follows the recipient's locale so the email reads in
  // ONE language end-to-end (article content + legal strings alike).
  const L = emailUiStrings(lang || 'en');
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width">
  <title>PAP Magazine</title>
</head>
<body style="margin:0;padding:0;background:#000;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;">
  <!-- preheader (hidden but used as inbox preview) -->
  <div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;">${escapeHtml(preheader || '')}</div>
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#000;padding:40px 16px;">
    <tr><td align="center">
      <table width="600" cellpadding="0" cellspacing="0" style="background:#0a0a0a;border:1px solid #1a1a1a;max-width:600px;">
        <tr><td style="padding:28px 36px 20px;border-bottom:1px solid #1a1a1a;">
          <a href="${FRONTEND_URL}" style="color:#fff;font-size:24px;font-weight:700;letter-spacing:8px;text-decoration:none;">PAP</a>
        </td></tr>
        <tr><td style="padding:32px 36px;color:#ccc;font-size:14px;line-height:1.7;">${body}</td></tr>
        <tr><td style="padding:28px 36px;border-top:1px solid #1a1a1a;color:#666;font-size:11px;line-height:1.6;">
          <p style="margin:0 0 14px;color:#888;">
            ${L.consentNotice.replace(/<strong>/g, '<strong style="color:#aaa;">')}
          </p>
          <p style="margin:0 0 14px;">
            <a href="${unsubUrl}" style="color:#bbb;text-decoration:underline;">${escapeHtml(L.unsubscribe)}</a>
            &nbsp;·&nbsp;
            <a href="${FRONTEND_URL}/mypage#mp-preferences" style="color:#bbb;text-decoration:underline;">${escapeHtml(L.managePrefs)}</a>
          </p>
          <p style="margin:0;color:#555;font-size:10px;line-height:1.5;">
            PAP Magazine · contact@pap-magazine.com · ${FRONTEND_URL}<br>
            &copy; ${new Date().getFullYear()} PAP Magazine. ${escapeHtml(mailChrome(lang || 'en').rights)}
          </p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

// ── Send function ──
async function sendEmail(to, template, opts) {
  // Skip if SMTP is not configured
  if (!process.env.SMTP_USER || !process.env.SMTP_PASS) {
    /* 2026-08-07 — 사유를 명시한다. 예전엔 { skipped:true } 만 돌려줘서
       호출부가 email_log 에 error='unknown' 으로 적었다. 그러면 나중에
       "왜 안 갔지" 를 로그만 보고는 절대 알 수 없다. */
    console.error('[EMAIL] SMTP 미설정 — 발송 건너뜀:', to);
    return { skipped: true, error: 'SMTP 미설정 (SMTP_USER/SMTP_PASS)' };
  }

  /* 2026-09-25 — 발송 금지 목록 (SES 반송·스팸 신고). 영구 반송 주소엔 아무것도,
   * 스팸 신고 주소엔 홍보·소식을 보내지 않는다. 인증번호·결제 확인은 호출부가
   * { transactional: true } 를 넘기면 신고 주소에도 간다. 조회 실패는 막지 않는다. */
  try {
    const why = await require('./emailSuppression').suppressionFor(to, { transactional: !!(opts && opts.transactional) });
    if (why) {
      console.warn('[EMAIL] 발송 금지 주소 — 건너뜀:', why, to);
      return { skipped: true, suppressed: why, error: 'suppressed: ' + why };
    }
  } catch (supErr) {
    console.error('[EMAIL] 금지 목록 확인 실패 — 보낸다:', (supErr && supErr.message) || supErr);
  }

  try {
    const info = await getTransporter().sendMail(Object.assign({
      from: FROM,
      to,
      subject: template.subject,
      html: template.html,
    }, template.replyTo ? { replyTo: template.replyTo } : {}));   // 2026-09-13 연락 전달 메일은 보낸 회원에게 답장이 가게
    console.log('[EMAIL] Sent:', template.subject, 'to:', to, 'id:', info.messageId);
    return { sent: true, messageId: info.messageId };
  } catch (error) {
    console.error('[EMAIL] Failed:', error.message);
    // Don't throw — email failure shouldn't break the API
    return { sent: false, error: error.message };
  }
}

module.exports = { sendEmail, templates, DEFAULT_REJECTION_NOTE, REJECTION_LETTER_BODY, transportOptions };
