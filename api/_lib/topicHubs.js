/**
 * PAP Magazine. 주제 묶음 페이지의 허용 목록과 공용 부품 (2026-12-08)
 *
 * 무엇인가
 *   /topic/:slug 는 이미 발행한 기사를 인물·브랜드·디자이너·행사·장소·주제별로 모은 목록이다.
 *   글을 새로 지어내지 않는다. 제목, 날짜, 편수는 전부 DB 에서 온다.
 *
 * 왜 허용 목록인가
 *   도메니코가 12/08 에 "AI용 페이지 대량생산"을 시켰고, 그건 하지 않았다(구글의 대량 생성 콘텐츠
 *   남용, 7/17 원칙 "꼼수 금지"). 대신 실제 기사 목록을 묶는 이 페이지를 제안했고 승인받았다.
 *   기사 태그는 만 종류가 넘고 대부분 "layering", "memory" 같은 꾸밈말이다. 태그마다 페이지를
 *   찍으면 그게 바로 얇은 페이지 대량생산이다. 그래서 사람이 찾을 만한 이름만 손으로 골랐다.
 *   새 태그는 자동으로 페이지가 되지 않는다. 늘릴 때는 이 목록에 줄을 더한다.
 *
 * 규칙
 *   - 한 줄: [slug, 종류, 영어 이름, 한국어 이름, 태그 변형...]. 변형은 소문자, 공백 한 칸.
 *   - 변형은 실제 기사 태그에서 확인한 것만 넣는다(12/08 실측). 뜻이 넓은 태그는 넣지 않는다.
 *     예: 'milan fashion' 은 패션위크가 아닌 밀라노 행사 기사에도 달려 있어 뺐다. '아미' 는 팬덤 이름과 겹쳐 뺐다.
 *   - 한국어 이름은 PAP 기사 제목이 실제로 쓰는 표기를 따른다(12/08 제목과 대조: 레이 카와쿠보,
 *     피에르파올로 피촐리, 엔시티 위시, 아미 파리). 제목에 한글 표기가 없는 SKYLRK, AVAVAV 는 영어 그대로.
 *   - 같은 변형이 두 묶음에 들어가면 안 된다(tests/topic-hubs.test.js 가 잡는다).
 *   - 기사 5편 미만인 묶음은 목록·사이트맵·링크에 싣지 않고 noindex 로 낸다.
 *   - 태그 다듬기(소문자, 공백)는 DB 함수(마이그레이션 195)가 한다. 여기 normTag 는 기사 화면의
 *     태그 칩을 링크로 바꿀 때만 쓰는 같은 규칙의 짧은 사본이다.
 */
'use strict';

const MIN_ARTICLES = 5;

const RAW = [
  // 인물·그룹
  ['blackpink', 'person', 'BLACKPINK', '블랙핑크', 'blackpink', '블랙핑크'],
  ['jennie', 'person', 'Jennie', '제니', 'jennie', '제니'],
  ['lisa', 'person', 'Lisa', '리사', 'lisa', '리사'],
  ['rose', 'person', 'Rosé', '로제', 'rosé', '로제'],
  ['jisoo', 'person', 'Jisoo', '지수', 'jisoo', '지수'],
  ['bts', 'person', 'BTS', '방탄소년단', 'bts', '방탄소년단'],
  ['jungkook', 'person', 'Jungkook', '정국', 'jungkook', '정국'],
  ['ateez', 'person', 'ATEEZ', '에이티즈', 'ateez'],
  ['seonghwa', 'person', 'Seonghwa', '성화', 'seonghwa'],
  ['stray-kids', 'person', 'Stray Kids', '스트레이 키즈', 'stray kids', 'straykids', '스트레이키즈'],
  ['felix', 'person', 'Felix', '필릭스', 'felix'],
  ['aespa', 'person', 'aespa', '에스파', 'aespa'],
  ['karina', 'person', 'Karina', '카리나', 'karina', '카리나'],
  ['ningning', 'person', 'Ningning', '닝닝', 'ningning'],
  ['g-dragon', 'person', 'G-Dragon', '지드래곤', 'g-dragon', 'gdragon', '지드래곤'],
  ['bigbang', 'person', 'BIGBANG', '빅뱅', 'bigbang', '빅뱅'],
  ['taeyang', 'person', 'Taeyang', '태양', 'taeyang'],
  ['ive', 'person', 'IVE', '아이브', 'ive', '아이브'],
  ['twice', 'person', 'TWICE', '트와이스', 'twice'],
  ['riize', 'person', 'RIIZE', '라이즈', 'riize'],
  ['nct', 'person', 'NCT', 'NCT', 'nct'],
  ['nct-wish', 'person', 'NCT WISH', '엔시티 위시', 'nct wish'],
  ['meovv', 'person', 'MEOVV', '미야오', 'meovv'],
  ['seventeen', 'person', 'SEVENTEEN', '세븐틴', 'seventeen', '세븐틴'],
  ['cortis', 'person', 'CORTIS', '코르티스', 'cortis'],
  ['byeon-woo-seok', 'person', 'Byeon Woo-seok', '변우석', 'byeon woo-seok', 'byeon woo seok', 'byeonwooseok', '변우석'],
  ['justin-bieber', 'person', 'Justin Bieber', '저스틴 비버', 'justin bieber'],
  ['hailey-bieber', 'person', 'Hailey Bieber', '헤일리 비버', 'hailey bieber'],
  ['jay-park', 'person', 'Jay Park', '박재범', 'jay park'],
  ['lngshot', 'person', 'LNGSHOT', '롱샷', 'lngshot', '롱샷'],
  ['yeonjun', 'person', 'Yeonjun', '연준', 'yeonjun'],
  ['txt', 'person', 'TOMORROW X TOGETHER', '투모로우바이투게더', 'txt', 'tomorrow x together'],
  ['kiiikiii', 'person', 'KiiiKiii', '키키', 'kiiikiii'],
  ['idid', 'person', 'IDID', '아이딧', 'idid'],
  ['enhypen', 'person', 'ENHYPEN', '엔하이픈', 'enhypen', '엔하이픈'],
  ['monsta-x', 'person', 'MONSTA X', '몬스타엑스', 'monsta x'],
  ['i-dle', 'person', 'i-dle', '아이들', 'gidle', 'i-dle', '아이들'],
  ['the-boyz', 'person', 'THE BOYZ', '더보이즈', 'the boyz', 'theboyz', '더보이즈'],
  ['illit', 'person', 'ILLIT', '아일릿', 'illit', '아일릿'],
  ['exo', 'person', 'EXO', '엑소', 'exo'],
  ['kiss-of-life', 'person', 'KISS OF LIFE', '키스오브라이프', 'kiss of life', 'kissoflife', '키스오브라이프'],
  // 디자이너
  ['anthony-vaccarello', 'designer', 'Anthony Vaccarello', '안토니 바카렐로', 'anthony vaccarello'],
  ['jonathan-anderson', 'designer', 'Jonathan Anderson', '조나단 앤더슨', 'jonathan anderson'],
  ['rei-kawakubo', 'designer', 'Rei Kawakubo', '레이 카와쿠보', 'rei kawakubo'],
  ['glenn-martens', 'designer', 'Glenn Martens', '글렌 마틴스', 'glenn martens', '글렌 마틴스'],
  ['pierpaolo-piccioli', 'designer', 'Pierpaolo Piccioli', '피에르파올로 피촐리', 'pierpaolo piccioli'],
  ['demna', 'designer', 'Demna', '뎀나', 'demna'],
  ['yohji-yamamoto', 'designer', 'Yohji Yamamoto', '요지 야마모토', 'yohji yamamoto', '요지 야마모토'],
  ['junya-watanabe', 'designer', 'Junya Watanabe', '준야 와타나베', 'junya watanabe'],
  // 브랜드
  ['prada', 'brand', 'Prada', '프라다', 'prada', '프라다'],
  ['chanel', 'brand', 'Chanel', '샤넬', 'chanel'],
  ['balenciaga', 'brand', 'Balenciaga', '발렌시아가', 'balenciaga', '발렌시아가'],
  ['dior', 'brand', 'Dior', '디올', 'dior', '디올'],
  ['saint-laurent', 'brand', 'Saint Laurent', '생 로랑', 'saint laurent'],
  ['songzio', 'brand', 'SONGZIO', '송지오', 'songzio', '송지오'],
  ['louis-vuitton', 'brand', 'Louis Vuitton', '루이 비통', 'louis vuitton', 'louisvuitton', '루이비통', '루이 비통'],
  ['loewe', 'brand', 'Loewe', '로에베', 'loewe', '로에베'],
  ['diesel', 'brand', 'Diesel', '디젤', 'diesel', '디젤'],
  ['bottega-veneta', 'brand', 'Bottega Veneta', '보테가 베네타', 'bottega veneta', 'bottegaveneta', '보테가베네타', '보테가 베네타'],
  ['gucci', 'brand', 'Gucci', '구찌', 'gucci', '구찌'],
  ['comme-des-garcons', 'brand', 'Comme des Garçons', '꼼데가르송', 'comme des garcons', 'comme des garçons', 'commedesgarcons', '꼼데가르송'],
  ['nike', 'brand', 'Nike', '나이키', 'nike', '나이키'],
  ['rick-owens', 'brand', 'Rick Owens', '릭 오웬스', 'rick owens', 'rickowens', '릭 오웬스', '릭오웬스'],
  ['adererror', 'brand', 'ADER ERROR', '아더에러', 'adererror', 'ader error', '아더에러'],
  ['miu-miu', 'brand', 'Miu Miu', '미우미우', 'miu miu', '미우미우'],
  ['acne-studios', 'brand', 'Acne Studios', '아크네 스튜디오', 'acne studios', '아크네 스튜디오', '아크네스튜디오'],
  ['gentle-monster', 'brand', 'Gentle Monster', '젠틀몬스터', 'gentle monster', '젠틀몬스터'],
  ['maison-margiela', 'brand', 'Maison Margiela', '메종 마르지엘라', 'maison margiela', 'maisonmargiela'],
  ['musinsa', 'brand', 'Musinsa', '무신사', 'musinsa', '무신사'],
  ['celine', 'brand', 'Celine', '셀린느', 'celine', '셀린느'],
  ['calvin-klein', 'brand', 'Calvin Klein', '캘빈클라인', 'calvin klein', 'calvinklein', '캘빈클라인'],
  ['puma', 'brand', 'Puma', '푸마', 'puma', '푸마'],
  ['adidas', 'brand', 'adidas', '아디다스', 'adidas', 'adidas originals', '아디다스'],
  ['kimhekim', 'brand', 'KIMHEKIM', '김해김', 'kimhekim', '김해김'],
  ['valentino', 'brand', 'Valentino', '발렌티노', 'valentino'],
  ['jacquemus', 'brand', 'Jacquemus', '자크뮈스', 'jacquemus', '자크뮈스'],
  ['skylrk', 'brand', 'SKYLRK', 'SKYLRK', 'skylrk'],
  ['peaceminusone', 'brand', 'PEACEMINUSONE', '피스마이너스원', 'peaceminusone'],
  ['damiani', 'brand', 'Damiani', '다미아니', 'damiani', '다미아니'],
  ['christian-louboutin', 'brand', 'Christian Louboutin', '크리스찬 루부탱', 'christian louboutin'],
  ['fendi', 'brand', 'Fendi', '펜디', 'fendi', '펜디'],
  ['timberland', 'brand', 'Timberland', '팀버랜드', 'timberland', '팀버랜드'],
  ['hermes', 'brand', 'Hermès', '에르메스', 'hermes', 'hermès'],
  ['lacoste', 'brand', 'Lacoste', '라코스테', 'lacoste', '라코스테'],
  ['dolce-gabbana', 'brand', 'Dolce&Gabbana', '돌체앤가바나', 'dolce&gabbana', 'dolce gabbana', 'dolcegabbana', '돌체앤가바나'],
  ['discovery-expedition', 'brand', 'Discovery Expedition', '디스커버리 익스페디션', 'discovery expedition'],
  ['tods', 'brand', "Tod's", '토즈', 'tods', '토즈'],
  ['ami-paris', 'brand', 'Ami Paris', '아미 파리', 'ami paris'],
  ['ugg', 'brand', 'UGG', '어그', 'ugg', '어그'],
  ['umbro', 'brand', 'Umbro', '엄브로', 'umbro', '엄브로'],
  ['moncler', 'brand', 'Moncler', '몽클레르', 'moncler', '몽클레르'],
  ['avavav', 'brand', 'AVAVAV', 'AVAVAV', 'avavav'],
  ['isabel-marant', 'brand', 'Isabel Marant', '이자벨 마랑', 'isabel marant', '이자벨마랑'],
  // 행사·시즌
  ['paris-fashion-week', 'event', 'Paris Fashion Week', '파리 패션위크', 'paris fashion week', 'pfw', 'parisfashionweek', '파리 패션 위크', '파리패션위크', '파리 패션위크'],
  ['milan-fashion-week', 'event', 'Milan Fashion Week', '밀라노 패션위크', 'milan fashion week', 'mfw', '밀란 패션 위크', 'milanfashionweek', '밀란패션위크', '밀라노패션위크'],
  ['seoul-fashion-week', 'event', 'Seoul Fashion Week', '서울 패션위크', 'seoul fashion week', 'seoulfashionweek', '서울패션위크'],
  ['new-york-fashion-week', 'event', 'New York Fashion Week', '뉴욕 패션위크', 'new york fashion week'],
  ['london-fashion-week', 'event', 'London Fashion Week', '런던 패션위크', 'london fashion week'],
  ['ss27', 'event', 'Spring/Summer 2027', '2027 봄·여름', 'ss27', 'spring summer 2027'],
  ['fw26', 'event', 'Fall/Winter 2026', '2026 가을·겨울', 'fw26', 'fall winter 2026', '26fw', 'fall 2026'],
  ['ss26', 'event', 'Spring/Summer 2026', '2026 봄·여름', 'ss26', 'spring summer 2026', '26ss'],
  ['fw25', 'event', 'Fall/Winter 2025', '2025 가을·겨울', 'fw25'],
  ['ss25', 'event', 'Spring/Summer 2025', '2025 봄·여름', 'ss25', 'spring summer 2025'],
  ['fw24', 'event', 'Fall/Winter 2024', '2024 가을·겨울', 'fw24', '24fw'],
  ['ss24', 'event', 'Spring/Summer 2024', '2024 봄·여름', 'ss24', 'spring summer 2024'],
  ['waterbomb', 'event', 'Waterbomb', '워터밤', 'waterbomb', 'waterbomb seoul'],
  ['central-saint-martins', 'event', 'Central Saint Martins', '센트럴 세인트 마틴', 'central saint martins', 'csm'],
  // 장소
  ['seongsu', 'place', 'Seongsu', '성수', 'seongsu', '성수'],
  ['cheongdam', 'place', 'Cheongdam', '청담', 'cheongdam'],
  ['hannam', 'place', 'Hannam', '한남', 'hannam', '한남'],
  // 주제 (찾는 사람이 분명한 것만)
  ['brand-ambassador', 'topic', 'Brand ambassadors', '브랜드 앰버서더', 'brand ambassador', 'ambassador', 'global ambassador', 'brand ambassadors', 'brandambassador', '브랜드앰버서더'],
  ['airport-fashion', 'topic', 'Airport fashion', '공항 패션', 'airport fashion', 'airportfashion', '공항패션'],
  ['pop-up', 'topic', 'Pop-up stores', '팝업 스토어', 'pop-up', 'popup', 'pop-up store', 'popup store', '팝업스토어', '팝업 스토어'],
  ['k-pop', 'topic', 'K-pop', 'K팝', 'k-pop', 'kpop'],
  ['k-pop-fashion', 'topic', 'K-pop fashion', 'K팝 패션', 'k-pop fashion', 'kpop fashion'],
  ['korean-fashion', 'topic', 'Korean fashion', '한국 패션', 'korean fashion', 'k-fashion', 'seoul fashion'],
  ['emerging-designer', 'topic', 'Emerging designers', '신진 디자이너', 'emerging designer', 'emerging designers'],
  ['graduate-collection', 'topic', 'Graduate collections', '졸업 컬렉션', 'graduate collection'],
  ['sustainable-fashion', 'topic', 'Sustainable fashion', '지속가능 패션', 'sustainable fashion', 'sustainability', 'sustainable design', 'eco fashion', 'slow fashion', 'circular fashion'],
  ['upcycling', 'topic', 'Upcycling', '업사이클링', 'upcycling', 'upcycled fashion'],
  ['streetwear', 'topic', 'Streetwear', '스트리트웨어', 'streetwear'],
  ['menswear', 'topic', 'Menswear', '남성복', 'menswear'],
  ['wearable-art', 'topic', 'Wearable art', '웨어러블 아트', 'wearable art'],
  ['3d-printing', 'topic', '3D printing in fashion', '3D 프린팅 패션', '3d printing'],
  ['nail-art', 'topic', 'Nail art', '네일 아트', 'nail art'],
  ['fragrance', 'topic', 'Fragrance', '향수', 'fragrance', 'perfume', '향수'],
  ['eyewear', 'topic', 'Eyewear', '아이웨어', 'eyewear', 'sunglasses'],
  ['sneakers', 'topic', 'Sneakers', '스니커즈', 'sneakers', '스니커즈'],
  ['k-beauty', 'topic', 'K-beauty', 'K뷰티', 'k-beauty', 'korean beauty', 'kbeauty']
];

const HUBS = RAW.map((r) => ({ slug: r[0], type: r[1], en: r[2], ko: r[3], tags: r.slice(4) }));
const BY_SLUG = new Map(HUBS.map((h) => [h.slug, h]));
const VARIANT_MAP = {};
HUBS.forEach((h) => h.tags.forEach((t) => { VARIANT_MAP[t] = h.slug; }));

const TYPE_LABEL = {
  person: { ko: '인물·그룹', en: 'People and groups' },
  designer: { ko: '디자이너', en: 'Designers' },
  brand: { ko: '브랜드', en: 'Brands' },
  event: { ko: '패션위크·시즌·행사', en: 'Fashion weeks, seasons and events' },
  place: { ko: '장소', en: 'Places' },
  topic: { ko: '주제', en: 'Topics' }
};
const TYPE_ORDER = ['person', 'brand', 'designer', 'event', 'place', 'topic'];

function normTag(t) { return String(t == null ? '' : t).toLowerCase().trim().replace(/\s+/g, ' '); }
function getHub(slug) { return BY_SLUG.get(String(slug || '').toLowerCase()) || null; }

/* 묶음별 편수. 인스턴스 메모리에 6시간 둔다. 실패하면 빈 표(링크도 목록도 안 낸다). */
const STATS_TTL_MS = 6 * 60 * 60 * 1000;
let _stats = { at: 0, map: null, pending: null };
async function loadStats(supabaseAdmin, now) {
  const t = now || Date.now();
  if (_stats.map && t - _stats.at < STATS_TTL_MS) return _stats.map;
  if (_stats.pending) return _stats.pending;
  _stats.pending = (async () => {
    try {
      const { data, error } = await supabaseAdmin.rpc('topic_hub_stats', { p_map: VARIANT_MAP });
      if (error) throw error;
      const map = new Map();
      (data || []).forEach((r) => { map.set(r.slug, { n: Number(r.n) || 0, first: r.first_date || '', last: r.last_date || '' }); });
      _stats = { at: Date.now(), map, pending: null };
      return map;
    } catch (e) {
      _stats.pending = null;
      console.warn('[topic-hubs] stats 실패', e && e.message);
      return _stats.map || new Map();
    }
  })();
  return _stats.pending;
}

/* 기사 화면의 태그 칩용: { 다듬은 태그: slug } 중 5편 이상인 것만. 느리면 기다리지 않는다. */
async function linkMap(supabaseAdmin, waitMs) {
  const wait = typeof waitMs === 'number' ? waitMs : 700;
  let stats;
  try {
    stats = await Promise.race([
      loadStats(supabaseAdmin),
      new Promise((resolve) => setTimeout(() => resolve(null), wait))
    ]);
  } catch (e) { stats = null; }
  if (!stats || !stats.size) return null;
  const out = {};
  Object.keys(VARIANT_MAP).forEach((v) => {
    const s = stats.get(VARIANT_MAP[v]);
    if (s && s.n >= MIN_ARTICLES) out[v] = VARIANT_MAP[v];
  });
  return out;
}

module.exports = { HUBS, VARIANT_MAP, TYPE_LABEL, TYPE_ORDER, MIN_ARTICLES, normTag, getHub, loadStats, linkMap };
