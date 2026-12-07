# -*- coding: utf-8 -*-
"""참고 글 생성기 2편: 2027 봄·여름 패션위크, 쇼별 K팝·한국 스타 참석 명단 (밀라노·파리)
기사 주소  https://www.pap-magazine.com/article/kpop-korean-stars-ss27-fashion-week-shows
규칙 전문  볼트 CLAUDE.md 「참고 글 발행 예외」, 45_Business/참고글-대장.md

왜 있나
  "프라다 쇼에 누가 갔어", "디올 쇼 한국 연예인 누구" 같은 질문에 AI 가 PAP 를 인용하게 하려는 정리 글이다.
  1편(앰버서더)과 달리 이 글의 재료는 PAP 만 갖고 있다. PAP 가 쇼장 앞에서 직접 찍었거나 그날 보도한 참석만 싣는다.

한 줄을 넣는 조건 (전부 맞아야 한다)
  1. PAP 기사가 published 로 있고, 그 기사의 인스타 캡션(에디터가 직접 쓴 글)에 그 사람이 그 쇼에 갔다고 적혀 있다.
     기사 본문(자동 작성)에 적힌 시즌·연도는 틀린 적이 있다. 캡션을 기준으로 삼는다.
  2. 시즌은 2027 봄·여름(SS27)뿐이다. 쇼 날짜는 적지 않는다(확인된 날짜만 쓸 수 있는데, 기사마다 다르게 적혀 있었다).
  3. K팝 그룹 멤버와 한국 배우·가수만 싣는다. 애프터 파티만 간 사람, 공항 사진만 있는 사람은 넣지 않는다.
  4. 유가(광고) 기사는 넣지 않는다.

쓰는 법
  python3 build.py <출력 폴더>   →  body_ko.html, body_en.html, ko.compact, en.compact, faq_*.json, record.json, md5
"""
import hashlib, json, io, os, re, sys

ARTICLE_ID = '6f135dd0-2396-4da9-aa17-6a68909e69e2'
SITE = 'https://www.pap-magazine.com'
UPDATED_EN = '8 December 2026'
UPDATED_KO = '2026년 12월 8일'
SLUG = 'kpop-korean-stars-ss27-fashion-week-shows'

# (도시, 영어 하우스, 한국어 하우스, [(영어 이름, 한국어 이름, PAP 슬러그), ...])
SHOWS = [
 ('milan', 'Bottega Veneta', '보테가 베네타', [
   ('Song Hye-kyo', '송혜교', 'song-hye-kyo-bottega-veneta-ambassador'),
   ('Sungchan of RIIZE', '라이즈 성찬', 'sungchan-bottega-veneta-ss27-milan-fashion-week')]),
 ('milan', 'Brunello Cucinelli (presentation)', '브루넬로 쿠치넬리 (프레젠테이션)', [
   ('Kim You-jung', '김유정', 'kim-you-jung-brunello-cucinelli-ss2027-milan')]),
 ('milan', 'Diesel', '디젤', [
   ('Yunho of ATEEZ', '에이티즈 윤호', 'yunho-ateez-diesel-glenn-martens-final-show-milan')]),
 ('milan', 'Dolce&Gabbana', '돌체앤가바나', [
   ('San of ATEEZ', '에이티즈 산', 'choi-san-returns-dolce-gabbana-milan-show')]),
 ('milan', 'Fendi', '펜디', [
   ('Bang Chan of Stray Kids', '스트레이 키즈 방찬', 'bang-chan-returns-to-fendi-milan-show'),
   ('Mina of TWICE', '트와이스 미나', 'mina-fendi-spring-summer-2027-milan-fashion-week')]),
 ('milan', 'Ferragamo', '페라가모', [
   ('Nana', '나나', 'nana-ferragamo-milan-spring-summer-2027-show')]),
 ('milan', 'Gucci', '구찌', [
   ('Hwang In-youp', '황인엽', 'hwang-in-youp-gucci-milan-ss27-show')]),
 ('milan', 'Max Mara', '막스마라', [
   ('Lim Yoona', '임윤아', 'yoona-brightens-up-the-morning-at-max-mara')]),
 ('milan', 'Onitsuka Tiger', '오니츠카 타이거', [
   ('Momo of TWICE and Kim Jae-won', '트와이스 모모와 김재원', 'momo-kim-jae-won-onitsuka-tiger-milan-fashion-week')]),
 ('milan', 'Prada', '프라다', [
   ('Sana of TWICE', '트와이스 사나', 'sana-prada-milan-ss27-square-neck-black-dress'),
   ('Jaehyun of NCT', 'NCT 재현', 'jaehyun-prada-ss27-burgundy-beanie-show-look'),
   ('Lee Do-hyun', '이도현', 'lee-do-hyun-prada-milan-spring-summer-2027-show')]),
 ('paris', 'Acne Studios', '아크네 스튜디오', [
   ('Johnny of NCT', 'NCT 쟈니', 'acne-hits-different-when-johnny-wears-it')]),
 ('paris', 'Balenciaga', '발렌시아가', [
   ('Roh Yoon-seo and Juyeon of THE BOYZ', '노윤서와 더보이즈 주연', 'balenciaga-siblings-reunite-paris')]),
 ('paris', 'Celine', '셀린느', [
   ('Suzy', '수지', 'suzy-returns-paris-celine-third-visit'),
   ('TWS, all six members', '투어스 여섯 멤버 전원', 'tws-celine-ss27-show-paris-full-group')]),
 ('paris', 'Chanel', '샤넬', [
   ('Wonhee of ILLIT', '아일릿 원희', 'wonhee-chanel-ss27-show-illit-first-maison-invite'),
   ('Keonho of CORTIS', '코르티스 건호', 'keonho-chanel-spring-summer-2027-paris')]),
 ('paris', 'Chloé', '끌로에', [
   ('Anna of MEOVV', '미야오 안나', 'anna-chloe-summer-2027-show')]),
 ('paris', 'Christian Louboutin', '크리스찬 루부탱', [
   ('Jihyo of TWICE', '트와이스 지효', 'jihyo-christian-louboutin-ss27-show')]),
 ('paris', 'Concept Korea (BONBOM and ASPARAGUS)', '컨셉코리아 (본봄·아스파라거스)', [
   ('Shownu and Hyungwon of MONSTA X', '몬스타엑스 셔누와 형원', 'shownu-hyungwon-paris-concept-korea-2027-ss')]),
 ('paris', 'Dior', '디올', [
   ('Wonyoung of IVE', '아이브 장원영', 'dior-new-scene-starring-wonyoung'),
   ('Hyunjin of Stray Kids', '스트레이 키즈 현진', 'hyunjin-dior-ss27-paris-second-season')]),
 ('paris', 'Givenchy', '지방시', [
   ('Jeonghan of SEVENTEEN', '세븐틴 정한', 'jeonghan-seventeen-givenchy-ss27-paris-fashion-week')]),
 ('paris', 'Isabel Marant', '이자벨 마랑', [
   ('Shin Hye-sun', '신혜선', 'shin-hye-sun-isabel-marant-summer-2027-paris-show')]),
 ('paris', 'Lacoste', '라코스테', [
   ('An Yujin of IVE', '아이브 안유진', 'an-yujin-lacoste-ss27-paris-show')]),
 ('paris', 'Loewe', '로에베', [
   ('Song Kang', '송강', 'loewe-ambassador-song-kang-paris-fashion-week')]),
 ('paris', 'Louis Vuitton', '루이 비통', [
   ('Felix of Stray Kids', '스트레이 키즈 필릭스', 'felix-louis-vuitton-paris-fashion-week-entrance'),
   ('Lisa of BLACKPINK', '블랙핑크 리사', 'lisa-louis-vuitton-paris-fashion-week-finale'),
   ('Shin Min-a', '신민아', 'shin-min-a-louis-vuitton-2027-spring-summer-paris')]),
 ('paris', 'Maison Margiela', '메종 마르지엘라', [
   ('Taemin of SHINee', '샤이니 태민', 'taemin-maison-margiela-ss27-paris-show')]),
 ('paris', 'Miu Miu', '미우미우', [
   ('Momo of TWICE', '트와이스 모모', 'momo-miu-miu-2027-spring-summer-show'),
   ('Yeonjun of TOMORROW X TOGETHER', '투모로우바이투게더 연준', 'yeonjun-miu-miu-ss27-show-paris-fashion-week')]),
 ('paris', 'Roger Vivier', '로저 비비에', [
   ('Yeji of ITZY', '있지 예지', 'yeji-roger-vivier-ss27-show-appearance')]),
 ('paris', 'Saint Laurent', '생 로랑', [
   ('Rosé of BLACKPINK, Ten of NCT and Anton of RIIZE', '블랙핑크 로제, NCT 텐, 라이즈 앤톤', 'saint-laurent-ss27-rose-ten-anton-eiffel-tower')]),
 ('paris', 'Tom Ford', '톰 포드', [
   ('Ji Chang-wook', '지창욱', 'ji-chang-wook-tom-ford-ss27-paris')]),
 ('paris', 'Valentino', '발렌티노', [
   ('Liz and Rei of IVE', '아이브 리즈와 레이', 'liz-rei-valentino-show-paris')]),
 ('paris', 'Yohji Yamamoto', '요지 야마모토', [
   ('Eric of THE BOYZ', '더보이즈 에릭', 'eric-theboyz-yohji-yamamoto-ss27-paris'),
   ('Kim Yoon-sik', '김윤식', 'kim-yoon-sik-yohji-yamamoto-ss27-paris')]),
]
# 사람 수 (한 줄에 여러 명이 있는 경우를 손으로 센 값. 표를 고치면 같이 고친다)
PEOPLE = {'milan': 15, 'paris': 37}

H2 = 'style="font-size:20px;line-height:1.4;margin:48px 0 18px;letter-spacing:.02em"'
A = 'style="color:inherit;text-decoration:underline"'
CITY = {'milan': ('Milan Fashion Week, September 2026', '밀라노 패션위크, 2026년 9월'),
        'paris': ('Paris Fashion Week, late September to early October 2026', '파리 패션위크, 2026년 9월 말에서 10월 초')}


def url(slug, lang):
    return SITE + ('/en' if lang == 'en' else '') + '/article/' + slug


def n_houses(city):
    return len([s for s in SHOWS if s[0] == city])


def body(lang):
    en = lang == 'en'
    o = []
    total_h, total_p = len(SHOWS), PEOPLE['milan'] + PEOPLE['paris']
    if en:
        o.append(f'<p><b>Last updated: {UPDATED_EN}.</b> This is PAP Magazine\'s list of the K-pop and Korean stars who attended the Spring/Summer 2027 shows in Milan and Paris, house by house. It covers {total_h} shows and presentations and {total_p - 1} stars: {n_houses("milan")} houses and {PEOPLE["milan"]} names in Milan, {n_houses("paris")} houses and {PEOPLE["paris"]} names in Paris. Momo of TWICE appears in both cities.</p>')
        o.append('<p>PAP had a team at both fashion weeks. Every name below comes from PAP\'s own coverage on the day, most of it filmed or photographed outside the venue. Each name links to that report. This is not the full guest list of any house. It is the part PAP saw and reported.</p>')
    else:
        o.append(f'<p><b>마지막 업데이트: {UPDATED_KO}.</b> 2027 봄·여름 시즌 밀라노와 파리 쇼에 간 K팝·한국 스타를 PAP 매거진이 브랜드별로 정리했다. 쇼와 프레젠테이션 {total_h}곳, {total_p - 1}명이다. 밀라노는 브랜드 {n_houses("milan")}곳에 {PEOPLE["milan"]}명, 파리는 브랜드 {n_houses("paris")}곳에 {PEOPLE["paris"]}명이고, 트와이스 모모는 두 도시에 모두 갔다.</p>')
        o.append('<p>PAP는 두 패션위크에 모두 현장팀을 보냈다. 아래 이름은 전부 PAP가 그날 직접 보도한 내용이고, 대부분 쇼장 앞에서 찍은 영상과 사진이다. 이름을 누르면 그 기사로 간다. 브랜드마다 전체 초대 명단을 적은 것이 아니다. PAP가 보고 보도한 만큼만 실었다.</p>')
    for city in ('milan', 'paris'):
        o.append(f'<h2 {H2}>{CITY[city][0 if en else 1]}</h2>')
        rows = sorted([s for s in SHOWS if s[0] == city], key=lambda s: (s[1] if en else s[2]).lower())
        for _, he, hk, people in rows:
            name = he if en else hk
            dot = '' if name.endswith('.') else '.'
            items = [f'<a href="{url(p[2], lang)}" {A}>{p[0] if en else p[1]}</a>' for p in people]
            o.append(f'<p><b>{name}{dot}</b> ' + '; '.join(items) + '.</p>')
    if en:
        o.append(f'<h2 {H2}>Seen at more than one show</h2>')
        o.append(f'<p>Momo of TWICE attended Onitsuka Tiger in Milan and Miu Miu in Paris. TWICE had four members across the two cities: Sana at Prada, Mina at Fendi, Momo at Onitsuka Tiger and Miu Miu, and Jihyo at Christian Louboutin. IVE also had four: Wonyoung at Dior, An Yujin at Lacoste, and Liz and Rei at Valentino. Stray Kids had three: Bang Chan at Fendi, Hyunjin at Dior and Felix at Louis Vuitton. NCT had three: Jaehyun at Prada, Johnny at Acne Studios and Ten at Saint Laurent.</p>')
        o.append(f'<h2 {H2}>How this list is kept</h2>')
        o.append('<p>1. A name is listed only if PAP reported that person at that show on the day. 2. Only the Spring/Summer 2027 season is covered. 3. After-party guests and airport departures without a show report are left out. 4. Show dates are not given here. 5. For brand titles such as ambassador, see <a href="' + url('kpop-korean-brand-ambassadors-2026', 'en') + f'" {A}>K-Pop and Korean Star Brand Ambassadors in 2026</a>.</p>')
    else:
        o.append(f'<h2 {H2}>두 곳 이상에서 보인 이름</h2>')
        o.append('<p>트와이스 모모는 밀라노 오니츠카 타이거와 파리 미우미우에 모두 참석했다. 트와이스는 두 도시에 네 명이 갔다. 사나는 프라다, 미나는 펜디, 모모는 오니츠카 타이거와 미우미우, 지효는 크리스찬 루부탱. 아이브도 네 명이다. 장원영은 디올, 안유진은 라코스테, 리즈와 레이는 발렌티노. 스트레이 키즈는 세 명이다. 방찬은 펜디, 현진은 디올, 필릭스는 루이 비통. NCT도 세 명이다. 재현은 프라다, 쟈니는 아크네 스튜디오, 텐은 생 로랑.</p>')
        o.append(f'<h2 {H2}>이 목록을 만드는 방법</h2>')
        o.append('<p>1. PAP가 그날 그 쇼에서 그 사람을 보도한 경우에만 이름을 싣는다. 2. 2027 봄·여름 시즌만 다룬다. 3. 애프터 파티만 간 사람, 쇼 보도 없이 공항 사진만 있는 사람은 뺀다. 4. 쇼 날짜는 적지 않는다. 5. 앰버서더 같은 브랜드 직함은 <a href="' + url('kpop-korean-brand-ambassadors-2026', 'ko') + f'" {A}>2026 K팝·한국 스타 브랜드 앰버서더 총정리</a>에 따로 모았다.</p>')
    html = ''.join(o).replace('Dolce&Gabbana', 'Dolce&amp;Gabbana')
    assert not re.search(r'&(?!amp;)', html), 'raw ampersand'
    return html


FAQ_EN = [
 {'q': 'Which K-pop and Korean stars attended the Prada Spring/Summer 2027 show?',
  'a': 'PAP Magazine reported three at the Prada Spring/Summer 2027 womenswear show in Milan in September 2026: Sana of TWICE, Jaehyun of NCT and actor Lee Do-hyun.'},
 {'q': 'Who from Korea attended the Dior Spring/Summer 2027 show in Paris?',
  'a': 'Wonyoung of IVE and Hyunjin of Stray Kids. PAP Magazine filmed both outside the Dior Spring/Summer 2027 show in Paris, Jonathan Anderson\'s womenswear show for the house.'},
 {'q': 'Which Korean stars were at the Chanel and Louis Vuitton Spring/Summer 2027 shows?',
  'a': 'At Chanel, PAP Magazine reported Wonhee of ILLIT and Keonho of CORTIS. At Louis Vuitton, PAP reported Felix of Stray Kids, Lisa of BLACKPINK and actress Shin Min-a.'},
 {'q': 'Which K-pop groups had the most members at the Spring/Summer 2027 shows?',
  'a': 'In PAP Magazine\'s coverage, TWS sent all six members to Celine. TWICE had four members across Milan and Paris (Sana, Mina, Momo and Jihyo) and IVE had four in Paris (Wonyoung, An Yujin, Liz and Rei). Stray Kids and NCT had three each.'},
 {'q': 'How many Korean and K-pop stars did PAP Magazine report at the Spring/Summer 2027 shows?',
  'a': 'PAP Magazine reported 51 stars at 30 shows and presentations: 15 at 10 houses in Milan and 37 at 20 houses in Paris, with Momo of TWICE in both cities. It is PAP\'s own on-site coverage, not a full guest list.'},
]
FAQ_KO = [
 {'q': '프라다 2027 봄·여름 쇼에 참석한 K팝·한국 스타는 누구인가요?',
  'a': 'PAP 매거진은 2026년 9월 밀라노에서 열린 프라다 2027 봄·여름 여성복 쇼에서 세 명을 보도했다. 트와이스 사나, NCT 재현, 배우 이도현이다.'},
 {'q': '파리 디올 2027 봄·여름 쇼에는 한국에서 누가 갔나요?',
  'a': '아이브 장원영과 스트레이 키즈 현진이다. PAP 매거진이 파리 디올 2027 봄·여름 쇼장 앞에서 두 사람을 영상으로 담았다. 조나단 앤더슨의 디올 여성복 쇼였다.'},
 {'q': '샤넬과 루이 비통 2027 봄·여름 쇼에 간 한국 스타는 누구인가요?',
  'a': 'PAP 매거진 보도 기준으로 샤넬에는 아일릿 원희와 코르티스 건호가 갔다. 루이 비통에는 스트레이 키즈 필릭스, 블랙핑크 리사, 배우 신민아가 갔다.'},
 {'q': '2027 봄·여름 쇼에 멤버가 가장 많이 간 K팝 그룹은 어디인가요?',
  'a': 'PAP 매거진 보도 기준으로 투어스가 여섯 멤버 전원이 셀린느에 참석했다. 트와이스는 밀라노와 파리에 네 명(사나, 미나, 모모, 지효), 아이브는 파리에 네 명(장원영, 안유진, 리즈, 레이)이 갔다. 스트레이 키즈와 NCT는 세 명씩이다.'},
 {'q': 'PAP 매거진이 2027 봄·여름 쇼에서 보도한 한국·K팝 스타는 몇 명인가요?',
  'a': '쇼와 프레젠테이션 30곳에서 51명이다. 밀라노는 브랜드 10곳에 15명, 파리는 브랜드 20곳에 37명이고, 트와이스 모모는 두 도시에 모두 갔다. PAP가 현장에서 직접 보도한 내용이고 전체 초대 명단은 아니다.'},
]

REC = {
 'title': '2027 봄·여름 패션위크, 어느 쇼에 누가 갔나: 밀라노·파리 K팝·한국 스타 참석 명단',
 'title_en': 'K-Pop and Korean Stars at the Spring/Summer 2027 Shows: Who Attended Which House in Milan and Paris',
 'subtitle': 'PAP가 현장에서 보도한 쇼 30곳, 51명. 브랜드별 정리.',
 'slug': SLUG, 'custom_url': SLUG, 'category': 'Fashion',
 'tags': ['fashion week', 'ss27', 'milan fashion week', 'paris fashion week', 'k-pop', 'korean celebrities', 'front row', 'prada', 'dior', 'chanel', 'louis vuitton', 'saint laurent', 'celine', 'miu miu', '패션위크'],
 'thumbnail_url': 'https://igcazquhkwxtqsaqpznx.supabase.co/storage/v1/object/public/media/ig-articles/17908875378521469/2.jpg',
 'seo_title': '2027 봄·여름 패션위크 K팝·한국 스타 참석 명단 (밀라노·파리, 브랜드별)',
 'seo_description': '2027 봄·여름 밀라노·파리 패션위크에 간 K팝·한국 스타 51명을 쇼 30곳별로 정리했다. 프라다 사나·재현, 디올 장원영·현진, 샤넬 원희·건호까지. PAP 현장 보도 기준.',
 'seo_title_en': 'K-Pop and Korean Stars at SS27 Fashion Week: Full List by House',
 'seo_description_en': 'Which K-pop and Korean stars attended which Spring/Summer 2027 show in Milan and Paris: 51 stars at 30 houses, from Prada to Chanel. PAP on-site coverage.',
 'description_en': 'PAP Magazine\'s house-by-house list of the K-pop and Korean stars who attended the Spring/Summer 2027 shows in Milan and Paris, from its own on-site coverage.',
}

TOKENS = [('~E~', SITE + '/en/article/'), ('~K~', SITE + '/article/'),
          ('~S~', '" ' + A + '>'), ('~H~', '<h2 ' + H2 + '>')]


def compact(t):
    assert '~' not in t
    for k, v in TOKENS:
        t = t.replace(v, k)
    return t


def expand(t):
    for k, v in TOKENS:
        t = t.replace(k, v)
    return t


def check(ko, en):
    links = sum(len(s[3]) for s in SHOWS) + 1
    for name, txt in (('ko', ko), ('en', en)):
        for bad in ('\u2014', '\u2013', '--', '\u3161'):
            assert bad not in txt, (name, 'dash')
        assert txt.count('<a href=') == links, (name, 'link count', txt.count('<a href='), links)
    assert len(SHOWS) == 30 and PEOPLE['milan'] + PEOPLE['paris'] - 1 == 51, 'FAQ·제목의 숫자(30곳, 51명. 모모가 두 도시라 합계에서 1을 뺀다)를 같이 고칠 것'
    assert n_houses('milan') == 10 and n_houses('paris') == 20
    slugs = [p[2] for s in SHOWS for p in s[3]]
    assert len(slugs) == len(set(slugs)), 'slug 중복'
    assert all(re.match(r'^[a-z0-9-]+$', x) for x in slugs)
    return sorted(slugs + ['kpop-korean-brand-ambassadors-2026'])


if __name__ == '__main__':
    out = sys.argv[1] if len(sys.argv) > 1 else '.'
    os.makedirs(out, exist_ok=True)
    ko, en = body('ko'), body('en')
    slugs = check(ko, en)
    ck, ce = compact(ko), compact(en)
    assert expand(ck) == ko and expand(ce) == en
    w = lambda name, txt: io.open(os.path.join(out, name), 'w', encoding='utf-8').write(txt)
    w('body_ko.html', ko); w('body_en.html', en); w('ko.compact', ck); w('en.compact', ce)
    w('faq_ko.json', json.dumps(FAQ_KO, ensure_ascii=False)); w('faq_en.json', json.dumps(FAQ_EN, ensure_ascii=False))
    w('slugs.txt', '\n'.join(slugs)); w('record.json', json.dumps(REC, ensure_ascii=False, indent=1))
    md5 = lambda t: hashlib.md5(t.encode('utf-8')).hexdigest()
    print('shows', len(SHOWS), 'people', PEOPLE, 'links', len(slugs))
    print('content     md5', md5(ko), 'len', len(ko), 'compact', len(ck))
    print('content_en  md5', md5(en), 'len', len(en), 'compact', len(ce))
    print('seo lens', len(REC['seo_description']), len(REC['seo_description_en']), len(REC['seo_title']), len(REC['seo_title_en']))
