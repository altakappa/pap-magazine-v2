/**
 * 아티클 기고 심사 사유 항목 (2026-12-08 도메니코 "수정 피드백이나 거절 항목이 필요해")
 *
 * 관리자가 보완 요청·거절 때 체크하는 정해진 사유. 코드만 DB(article_submissions.review_reasons)에
 * 남기고, 글은 받는 사람의 언어로 여기서 꺼낸다 — 관리자가 한국어로 고르고 홍콩 회원은
 * 중국어로 읽는다. 자유 의견(feedback)은 이와 별개로 그대로 둔다.
 *
 * 사전은 이 파일 한 곳. 관리자 화면(pap-admin.js)은 한국어 라벨만 따로 들고 있고,
 * tests/article-review-reasons.test.js 가 코드 목록이 어긋나지 않게 지킨다.
 */
'use strict';

const LANGS = ['ko', 'en', 'it', 'fr', 'es', 'ja', 'zh', 'ru', 'de'];

/* 순서 = 화면·메일에 나오는 순서 */
const REASONS = {
  off_topic: {
    ko: 'PAP가 다루는 주제(패션·뷰티·트렌드·라이프스타일·IT·스포츠)와 거리가 있습니다.',
    en: 'The topic is outside what PAP covers (fashion, beauty, trends, lifestyle, tech, sport).',
    it: 'Il tema è fuori da ciò che PAP tratta (moda, beauty, tendenze, lifestyle, tecnologia, sport).',
    fr: 'Le sujet sort du champ de PAP (mode, beauté, tendances, lifestyle, tech, sport).',
    es: 'El tema queda fuera de lo que cubre PAP (moda, belleza, tendencias, estilo de vida, tecnología, deporte).',
    ja: 'PAPが扱うテーマ（ファッション・ビューティー・トレンド・ライフスタイル・テック・スポーツ）から外れています。',
    zh: '主题不在 PAP 的报道范围内（时尚、美妆、趋势、生活方式、科技、体育）。',
    ru: 'Тема выходит за рамки PAP (мода, красота, тренды, лайфстайл, технологии, спорт).',
    de: 'Das Thema liegt außerhalb dessen, was PAP abdeckt (Mode, Beauty, Trends, Lifestyle, Technik, Sport).',
  },
  no_angle: {
    ko: '정보를 나열한 글에 가깝습니다. 글쓴이의 관점이나 새로운 시각이 더 필요합니다.',
    en: 'It reads as a summary of information. It needs a clearer point of view or a fresh angle.',
    it: 'Sembra un riassunto di informazioni. Serve un punto di vista più chiaro o uno sguardo nuovo.',
    fr: 'Le texte ressemble à un résumé d’informations. Il lui faut un point de vue plus net ou un angle neuf.',
    es: 'Se lee como un resumen de información. Necesita un punto de vista más claro o un enfoque nuevo.',
    ja: '情報の羅列に近い内容です。書き手の視点や新しい切り口がもっと必要です。',
    zh: '读起来更像信息汇总，需要更鲜明的观点或新的切入角度。',
    ru: 'Текст похож на пересказ информации. Нужна более ясная позиция или свежий взгляд.',
    de: 'Der Text wirkt wie eine Zusammenfassung. Er braucht eine klarere Haltung oder einen neuen Blickwinkel.',
  },
  structure: {
    ko: '구성이 흩어져 있습니다. 도입부터 마무리까지 흐름을 정리해 주세요.',
    en: 'The structure is loose. Please tighten the flow from the opening to the conclusion.',
    it: 'La struttura è dispersiva. Rendi più compatto il percorso dall’apertura alla conclusione.',
    fr: 'La structure est lâche. Resserrez le fil, de l’introduction à la conclusion.',
    es: 'La estructura está dispersa. Ordena el hilo desde el inicio hasta la conclusión.',
    ja: '構成がまとまっていません。導入から結びまでの流れを整理してください。',
    zh: '结构较松散，请理顺从开头到结尾的脉络。',
    ru: 'Структура рыхлая. Выстройте ход мысли от начала до вывода.',
    de: 'Der Aufbau ist locker. Bitte straffen Sie den Bogen vom Einstieg bis zum Schluss.',
  },
  language: {
    ko: '문장, 맞춤법, 문법을 꼼꼼히 다듬어야 합니다.',
    en: 'The writing needs a careful edit for grammar, spelling and style.',
    it: 'Il testo va rivisto con cura: grammatica, ortografia e stile.',
    fr: 'Le texte demande une relecture attentive : grammaire, orthographe et style.',
    es: 'El texto necesita una revisión cuidadosa de gramática, ortografía y estilo.',
    ja: '文章・表記・文法を丁寧に見直す必要があります。',
    zh: '文字需要仔细修改语法、拼写和文风。',
    ru: 'Текст нужно тщательно вычитать: грамматика, орфография, стиль.',
    de: 'Der Text braucht ein sorgfältiges Lektorat (Grammatik, Rechtschreibung, Stil).',
  },
  sources: {
    ko: '사실 확인이 필요한 내용에 출처가 부족합니다. 참고 출처를 적어 주세요.',
    en: 'Some factual claims need sources. Please list them in the sources field.',
    it: 'Alcune affermazioni richiedono fonti. Indicale nel campo fonti.',
    fr: 'Certaines affirmations demandent des sources. Indiquez-les dans le champ prévu.',
    es: 'Algunas afirmaciones necesitan fuentes. Indícalas en el campo de fuentes.',
    ja: '事実確認が必要な記述に出典が足りません。参考出典欄に記入してください。',
    zh: '部分事实性内容缺少出处，请在参考来源栏中注明。',
    ru: 'Для некоторых фактов нужны источники. Укажите их в поле источников.',
    de: 'Einige Tatsachenbehauptungen brauchen Quellen. Bitte im Quellenfeld angeben.',
  },
  promotional: {
    ko: '특정 브랜드나 인물을 홍보하는 성격이 강합니다.',
    en: 'It reads as promotion for a specific brand or person.',
    it: 'Si legge come una promozione di un marchio o di una persona.',
    fr: 'Le texte ressemble à la promotion d’une marque ou d’une personne.',
    es: 'Se lee como promoción de una marca o persona concreta.',
    ja: '特定のブランドや人物の宣伝色が強い内容です。',
    zh: '读起来像是在推广特定品牌或人物。',
    ru: 'Текст выглядит как реклама конкретного бренда или человека.',
    de: 'Der Text wirkt wie Werbung für eine bestimmte Marke oder Person.',
  },
  images: {
    ko: '이미지 화질이 낮거나, 사용 권한 확인이 필요합니다.',
    en: 'The images are low resolution, or we need confirmation that you have the right to use them.',
    it: 'Le immagini sono a bassa risoluzione, oppure serve conferma che tu abbia i diritti per usarle.',
    fr: 'Les images sont en basse résolution, ou nous devons confirmer que vous avez le droit de les utiliser.',
    es: 'Las imágenes tienen baja resolución, o necesitamos confirmar que tienes derecho a usarlas.',
    ja: '画像の解像度が低いか、使用権の確認が必要です。',
    zh: '图片清晰度不足，或需要确认您拥有使用权。',
    ru: 'Изображения низкого качества, или нужно подтверждение прав на их использование.',
    de: 'Die Bilder sind zu niedrig aufgelöst, oder wir brauchen eine Bestätigung Ihrer Nutzungsrechte.',
  },
  title: {
    ko: '제목이나 부제가 글의 내용을 잘 담지 못합니다.',
    en: 'The title or subtitle does not capture the piece well.',
    it: 'Il titolo o il sottotitolo non rendono bene il testo.',
    fr: 'Le titre ou le sous-titre ne rend pas bien compte du texte.',
    es: 'El título o el subtítulo no reflejan bien el texto.',
    ja: 'タイトルやサブタイトルが内容をうまく表していません。',
    zh: '标题或副标题未能准确概括文章内容。',
    ru: 'Заголовок или подзаголовок плохо передают суть текста.',
    de: 'Titel oder Untertitel treffen den Text nicht gut.',
  },
  published_elsewhere: {
    ko: '이미 다른 곳에 실린 글이거나, 기존 글과 너무 비슷합니다.',
    en: 'It has already been published elsewhere, or it is too close to existing content.',
    it: 'È già stato pubblicato altrove, oppure è troppo simile a contenuti esistenti.',
    fr: 'Il a déjà été publié ailleurs, ou il est trop proche de contenus existants.',
    es: 'Ya se publicó en otro lugar, o es demasiado parecido a contenidos existentes.',
    ja: 'すでに他所で公開された記事か、既存の内容に近すぎます。',
    zh: '文章已在其他平台发表，或与现有内容过于相似。',
    ru: 'Текст уже опубликован в другом месте или слишком похож на существующие материалы.',
    de: 'Der Text wurde bereits anderswo veröffentlicht oder ähnelt bestehenden Inhalten zu stark.',
  },
};

const CODES = Object.keys(REASONS);

const LABELS = {
  ko: { reasons: '확인이 필요한 항목', feedback: '에디터 의견' },
  en: { reasons: 'What to look at', feedback: 'Editor feedback' },
  it: { reasons: 'Punti da rivedere', feedback: 'Feedback editoriale' },
  fr: { reasons: 'Points à revoir', feedback: 'Retour de l’éditeur' },
  es: { reasons: 'Puntos a revisar', feedback: 'Comentarios del editor' },
  ja: { reasons: '確認が必要な項目', feedback: 'エディターのコメント' },
  zh: { reasons: '需要注意的地方', feedback: '编辑反馈' },
  ru: { reasons: 'На что обратить внимание', feedback: 'Комментарий редактора' },
  de: { reasons: 'Worauf es ankommt', feedback: 'Feedback der Redaktion' },
};

function _lang(l) { return LANGS.indexOf(l) !== -1 ? l : 'en'; }

/** 알 수 없는 코드·중복을 걸러 정해진 순서로. 배열이 아니면 빈 배열. */
function normalizeReasons(v) {
  const set = new Set(Array.isArray(v) ? v.map((x) => String(x || '').trim()) : []);
  return CODES.filter((c) => set.has(c));
}

/** 코드 목록 → 그 언어 문장 목록 (모르는 코드는 버린다) */
function reasonTexts(codes, lang) {
  const l = _lang(lang);
  return normalizeReasons(codes).map((c) => REASONS[c][l] || REASONS[c].en);
}

function labels(lang) { return LABELS[_lang(lang)]; }

module.exports = { LANGS, REASONS, CODES, LABELS, normalizeReasons, reasonTexts, labels };
