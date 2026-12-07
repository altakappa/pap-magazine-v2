# -*- coding: utf-8 -*-
"""참고 글 생성기: 2026 K팝·한국 스타 브랜드 앰버서더 총정리
기사 주소  https://www.pap-magazine.com/article/kpop-korean-brand-ambassadors-2026
기사 id    1a068540-f892-45e7-a8e2-0054ac04222f  (Supabase igcazquhkwxtqsaqpznx, articles 표)

왜 있나 (2026-12-07 도메니코 승인, 볼트 CLAUDE.md 「참고 글 발행 예외」)
  ChatGPT 같은 AI 가 "디올 한국인 앰버서더가 누구야" 같은 질문에 답할 때 PAP 를 인용하게 하려는 정리 글이다.
  본문은 사람이 직접 고치지 않는다. 아래 NEW / STANDING 표를 고치고 이 파일을 다시 돌려서 만든다.
  그래야 한국어판과 영어판, 날짜순 목록과 브랜드별 목록이 서로 어긋나지 않는다.

한 줄을 넣는 조건 (전부 맞아야 한다)
  1. PAP 가 이미 발행한 기사가 있다 (slug 가 articles 에 published 로 있다).
  2. 브랜드 공식 발표나 주요 매체로 직함과 날짜를 한 번 더 확인했다. 확인 못 하면 넣지 않는다.
     PAP 기사 본문에 적힌 "몇 년부터" 같은 말은 틀린 것이 있었다. 그대로 믿지 않는다.
  3. 직함은 브랜드가 쓴 말 그대로 (ambassador / global ambassador / house ambassador / friend of the house).
  4. 유가(광고) 기사는 넣지 않는다 (#광고, 유료광고, 제작지원, 협찬 표시가 있는 글).

쓰는 법
  python3 build.py <출력 폴더>
  출력: body_ko.html, body_en.html, ko.compact, en.compact, faq_ko.json, faq_en.json, 그리고 화면에 md5.
  DB 에 넣은 뒤 md5(content), md5(content_en) 이 화면의 값과 같은지 반드시 확인한다.
"""
import hashlib, json, io, os, re, sys

ARTICLE_ID = '1a068540-f892-45e7-a8e2-0054ac04222f'

SITE = 'https://www.pap-magazine.com'
UPDATED_EN = '7 December 2026'
UPDATED_KO = '2026년 12월 7일'
SLUG = 'kpop-korean-brand-ambassadors-2026'

# (정렬키, 영어 날짜, 한국어 날짜, 영어 인물, 한국어 인물, 영어 브랜드, 한국어 브랜드, 영어 직함, 한국어 직함, PAP 슬러그)
NEW = [
 ('0202', '2 February', '2월 2일', 'Rei and Liz of IVE', '아이브 레이·리즈', 'Maison Valentino', '메종 발렌티노', 'brand ambassadors', '브랜드 앰버서더', 'ive-rei-liz-maison-valentino-ambassadors'),
 ('0215', 'February', '2월', 'Sohee of RIIZE', '라이즈 소희', 'C.P. Company', 'C.P. 컴퍼니', 'first Korean ambassador', '첫 한국 앰버서더', 'riize-sohee-cp-company-first-korean-ambassador'),
 ('0227', '27 February', '2월 27일', 'Kai of EXO', '엑소 카이', 'Lacoste', '라코스테', 'brand ambassador', '브랜드 앰버서더', 'kai-lacoste-ambassador-paris-fashion-week-fw26'),
 ('0306', 'Early March', '3월 초', 'Hyunjin of Stray Kids', '스트레이 키즈 현진', 'GUESS', '게스', 'global brand ambassador', '글로벌 브랜드 앰버서더', 'hyunjin-guess-global-ambassador-campaign-march-27'),
 ('0315', 'March', '3월', 'Rei of IVE', '아이브 레이', 'MISEKI SEOUL', '미세키서울', 'ambassador', '앰버서더', 'ive-rei-miseki-seoul-flagship-store-hongdae'),
 ('0403', '3 April', '4월 3일', 'Byeon Woo-seok', '변우석', 'ADERERROR', '아더에러', 'first official ambassador', '첫 공식 앰버서더', 'adererror-launches-poetic-project-with-byeon-wooseok'),
 ('0409', '9 April', '4월 9일', 'Jennie of BLACKPINK', '블랙핑크 제니', 'Ray-Ban and Ray-Ban Meta', '레이밴·레이밴 메타', 'global ambassador', '글로벌 앰버서더', 'jennie-named-global-ambassador-for-ray-ban'),
 ('0427', '27 April', '4월 27일', 'Yeonjun of TOMORROW X TOGETHER', '투모로우바이투게더 연준', 'Miu Miu', '미우미우', 'first "Friend of the House"', "첫 '프렌드 오브 더 하우스'", 'miu-miu-names-yeonjun-txt-friend-of-house'),
 ('0429', '29 April', '4월 29일', 'Ningning of aespa', '에스파 닝닝', 'Gucci', '구찌', 'global brand ambassador', '글로벌 브랜드 앰버서더', 'aespa-ningning-gucci-global-ambassador'),
 ('0615', '15 June', '6월 15일', 'Han of Stray Kids', '스트레이 키즈 한', "Tod's", '토즈', 'brand ambassador', '브랜드 앰버서더', 'stray-kids-han-tods-global-ambassador'),
 ('0626', '26 June', '6월 26일', 'Kwon Eun-bi', '권은비', 'BOLON', '볼론', '2026 brand ambassador', '2026 브랜드 앰버서더', 'kwon-eun-bi-bolon-modern-essentialism-2026-ambassador'),
 ('0702', 'July', '7월', 'V of BTS', '방탄소년단 뷔', 'JINRO', '진로', 'face of the first global campaign, "My Favorite JINRO"', "첫 글로벌 캠페인 'My Favorite JINRO'의 얼굴", 'bts-v-jinro-global-ambassador'),
 ('0730', '30 July', '7월 30일', 'BOYNEXTDOOR', '보이넥스트도어', 'Under Armour', '언더아머', 'global brand ambassadors', '글로벌 브랜드 앰버서더', 'boynextdoor-under-armour-global-ambassador'),
 ('0810a', '10 August', '8월 10일', 'V of BTS', '방탄소년단 뷔', 'Champion', '챔피온', 'global ambassador', '글로벌 앰버서더', 'v-named-global-ambassador-for-champion'),
 ('0810b', '10 August', '8월 10일', 'Vernon of SEVENTEEN', '세븐틴 버논', 'Marithé François Girbaud', '마리떼 프랑소와 저버', 'global ambassador', '글로벌 앰버서더', 'vernon-seventeen-marithe-francois-girbaud-global-ambassador'),
 ('0820', '20 August', '8월 20일', 'Momo of TWICE', '트와이스 모모', 'Matin Kim', '마뗑킴', 'ambassador for the 2026 fall season', '2026 가을 시즌 앰버서더', 'momo-matin-kim-winter-cafe-look'),
 ('0827a', '27 August', '8월 27일', 'Go Youn-jung', '고윤정', 'Tiffany & Co.', '티파니앤코', 'ambassador', '앰버서더', 'go-youn-jung-tiffany-and-co-ambassador'),
 ('0827b', '27 August', '8월 27일', 'Wooyoung of ATEEZ', '에이티즈 우영', 'STUDIO TOMBOY', '스튜디오 톰보이', 'first global ambassador', '첫 글로벌 앰버서더', 'ateez-wooyoung-studio-tomboy-first-global-ambassador'),
 ('0908', '8 September', '9월 8일', 'Soobin of TOMORROW X TOGETHER', '투모로우바이투게더 수빈', 'Dolce&Gabbana', '돌체앤가바나', 'global ambassador', '글로벌 앰버서더', 'txt-soobin-dolce-gabbana-global-ambassador'),
 ('0917', '17 September', '9월 17일', 'Wonyoung of IVE', '아이브 장원영', 'UGG', '어그', 'Asia-Pacific ambassador', '아시아 태평양 앰버서더', 'wonyoung-ugg-apac-ambassador-fw26-campaign'),
 ('0918', '18 September', '9월 18일', 'Song Hye-kyo', '송혜교', 'Bottega Veneta', '보테가 베네타', 'brand ambassador', '브랜드 앰버서더', 'song-hye-kyo-bottega-veneta-ambassador'),
 ('0921', '21 September', '9월 21일', 'Ningning of aespa', '에스파 닝닝', 'Bvlgari', '불가리', 'brand ambassador', '브랜드 앰버서더', 'ningning-bvlgari-brand-ambassador-serpenti'),
 ('0929', '29 September', '9월 29일', 'V of BTS', '방탄소년단 뷔', 'Nothing', '낫싱', 'global brand ambassador', '글로벌 브랜드 앰버서더', 'v-bts-nothing-global-ambassador-headphone-pro'),
 ('1002', '2 October', '10월 2일', 'Anton of RIIZE', '라이즈 앤톤', 'Saint Laurent', '생 로랑', 'brand ambassador', '브랜드 앰버서더', 'riize-anton-saint-laurent-ambassador'),
 ('1105', '5 November', '11월 5일', 'Park Bo-gum', '박보검', 'Gucci', '구찌', 'global brand ambassador', '글로벌 브랜드 앰버서더', 'park-bo-gum-ningning-gucci-lacma-art-film-gala-2026'),
 ('1120', '20 November', '11월 20일', 'Hyunjin of Stray Kids', '스트레이 키즈 현진', 'Dior', '디올', 'ambassador for fashion and beauty', '패션·뷰티 앰버서더', 'stray-kids-hyunjin-dior-ambassador'),
 ('1202', '2 December', '12월 2일', 'Sana of TWICE', '트와이스 사나', 'Havaianas', '하바이아나스', 'global ambassador', '글로벌 앰버서더', 'sana-joins-havaianas-as-global-ambassador'),
]

# 2026년 전에 받은 직함. PAP 가 2026년에 그 활동을 보도한 사람만.
# (영어 브랜드, 한국어 브랜드, 영어 인물, 한국어 인물, 영어 직함, 한국어 직함, PAP 슬러그)
STANDING = [
 ('ALO', '알로', 'Jisoo of BLACKPINK', '블랙핑크 지수', 'ambassador', '앰버서더', 'after-the-spotlight-jisoo-and-alo'),
 ('Berluti', '벨루티', 'Lee Junho', '이준호', 'brand ambassador', '브랜드 앰버서더', 'berluti-parisian-night-lee-junho'),
 ('BOSS', '보스', 'S.Coups of SEVENTEEN', '세븐틴 에스쿱스', 'global ambassador', '글로벌 앰버서더', 's-coups-captivates-global-fans-boss-fw26-show'),
 ('Bottega Veneta', '보테가 베네타', 'I.N of Stray Kids', '스트레이 키즈 아이엔', 'ambassador', '앰버서더', 'in-stray-kids-bottega-veneta-leeum-museum-exhibition'),
 ('Burberry', '버버리', 'Seungmin of Stray Kids', '스트레이 키즈 승민', 'ambassador', '앰버서더', 'seungmin-burberry-festive-takeover-seoul-brewery-seongsu'),
 ('Celine', '셀린느', 'V of BTS', '방탄소년단 뷔', 'global ambassador', '글로벌 앰버서더', 'bts-v-celine-ss27-paris-fashion-week'),
 ('Celine', '셀린느', 'Suzy', '수지', 'global ambassador', '글로벌 앰버서더', 'suzy-returns-paris-celine-third-visit'),
 ('Chanel', '샤넬', 'Jennie of BLACKPINK', '블랙핑크 제니', 'global ambassador', '글로벌 앰버서더', 'jennie-chanel-perfect-match-seoul'),
 ('Chloé', '끌로에', 'Anna of MEOVV', '미야오 안나', 'global brand ambassador', '글로벌 브랜드 앰버서더', 'anna-chloe-summer-2027-show'),
 ('Damiani', '다미아니', 'I.N of Stray Kids', '스트레이 키즈 아이엔', 'ambassador', '앰버서더', 'the-damiani-prince-has-arrived'),
 ('Dior', '디올', 'Jimin of BTS', '방탄소년단 지민', 'global ambassador', '글로벌 앰버서더', 'jimin-shines-bright-dior-global-ambassador-paris'),
 ('Dior', '디올', 'Jisoo of BLACKPINK', '블랙핑크 지수', 'global ambassador', '글로벌 앰버서더', 'jisoo-surprise-appearance-ewha-womans-university'),
 ('Discovery Expedition', '디스커버리 익스페디션', 'Byeon Woo-seok', '변우석', 'ambassador', '앰버서더', 'byeon-woo-seok-discovery-expedition-26fw-down-collection'),
 ('FILA', '휠라', 'Han So-hee', '한소희', 'global brand ambassador', '글로벌 브랜드 앰버서더', 'fila-returns-milan-fashion-week-han-sohee'),
 ('FRED', '프레드', 'Jin of BTS', '방탄소년단 진', 'global ambassador', '글로벌 앰버서더', 'jin-and-fred-reunite-for-a-brilliant-new-chapter'),
 ('Lacoste', '라코스테', 'An Yujin of IVE', '아이브 안유진', 'ambassador', '앰버서더', 'an-yujin-lacoste-ss27-paris-show'),
 ('Loewe', '로에베', 'Song Kang', '송강', 'brand ambassador', '브랜드 앰버서더', 'loewe-ambassador-song-kang-paris-fashion-week'),
 ('Loewe', '로에베', 'Giselle of aespa', '에스파 지젤', 'ambassador', '앰버서더', 'song-kang-giselle-loewe-paris-show'),
 ('Louis Vuitton', '루이 비통', 'Felix of Stray Kids', '스트레이 키즈 필릭스', 'house ambassador', '하우스 앰버서더', 'felix-louis-vuitton-paris-fashion-week-entrance'),
 ('Onitsuka Tiger', '오니츠카 타이거', 'Momo of TWICE', '트와이스 모모', 'brand ambassador', '브랜드 앰버서더', 'momo-onitsuka-tiger-milan-ss27'),
 ('Prada', '프라다', 'Karina of aespa', '에스파 카리나', 'ambassador', '앰버서더', 'karina-prada-fw26-show-ambassador-elegance'),
 ('Prada', '프라다', 'Jaehyun of NCT', 'NCT 재현', 'ambassador', '앰버서더', 'jung-jaehyun-commands-attention-prada-show'),
 ('Prada', '프라다', 'Sana of TWICE', '트와이스 사나', 'ambassador', '앰버서더', 'prada-milan-ss27-sana-jaehyun-lee-do-hyun-airport-fashion'),
 ('Prada', '프라다', 'Byeon Woo-seok', '변우석', 'ambassador', '앰버서더', 'byeon-woo-seok-prada-beauty-holiday-post-office-popup'),
 ('Prada Beauty', '프라다 뷰티', 'Kim Tae-ri', '김태리', 'ambassador', '앰버서더', 'kim-tae-ri-prada-beauty-year-end-post-office'),
 ('Roger Vivier', '로저 비비에', 'Yeji of ITZY', '있지 예지', 'global brand ambassador', '글로벌 브랜드 앰버서더', 'yeji-roger-vivier-ss27-show-appearance'),
 ('Saint Laurent', '생 로랑', 'Rosé of BLACKPINK', '블랙핑크 로제', 'global ambassador', '글로벌 앰버서더', 'rose-saint-laurent-summer-2027-show-paris'),
 ('Saint Laurent', '생 로랑', 'Ten of NCT', 'NCT 텐', 'ambassador', '앰버서더', 'ten-striking-visuals-meet-saint-laurent'),
 ('SONGZIO', '송지오', 'Seonghwa of ATEEZ', '에이티즈 성화', 'global ambassador', '글로벌 앰버서더', 'ateez-seonghwa-songzio-egonlab-launch-event'),
 ("Tod's", '토즈', 'Jungwoo of NCT', 'NCT 정우', 'ambassador', '앰버서더', 'tods-the-sweet-drive-campaign-jungwoo'),
]

H2 = 'style="font-size:20px;line-height:1.4;margin:48px 0 18px;letter-spacing:.02em"'

A = 'style="color:inherit;text-decoration:underline"'


def url(slug, lang):
    return SITE + ('/en' if lang == 'en' else '') + '/article/' + slug


def month_en(d):
    for m in ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']:
        if m in d:
            return m
    raise ValueError(d)


def month_ko(d):
    return re.match(r'(\d+월)', d).group(1)


def body(lang):
    en = lang == 'en'
    o = []
    if en:
        o.append(f'<p><b>Last updated: {UPDATED_EN}.</b> This is PAP Magazine\'s running list of K-pop and Korean stars who were given a brand title in 2026: ambassador, global ambassador, house ambassador or friend of the house. It covers {len(NEW)} new titles announced this year and {len(STANDING)} earlier titles that PAP followed through the 2026 shows and campaigns.</p>')
        o.append(f'<p>Every line was reported by PAP first, then checked against the brand\'s own announcement or major press before it was added. Each name links to the original PAP report. The list is updated once a month.</p>')
        o.append(f'<h2 {H2}>New brand titles announced in 2026, by date</h2>')
        for r in NEW:
            o.append(f'<p><b>{r[1]} 2026.</b> <a href="{url(r[9], "en")}" {A}>{r[3]}: {r[5]}, {r[7]}</a>.</p>')
        o.append(f'<h2 {H2}>The same list, by house</h2>')
        o.append(f'<p>This is not the full roster of each house. It shows only the people PAP reported on in 2026. "Named 2026" marks a title announced this year.</p>')
    else:
        o.append(f'<p><b>마지막 업데이트: {UPDATED_KO}.</b> 2026년에 브랜드 직함을 받은 K팝·한국 스타를 PAP 매거진이 한곳에 모았다. 직함은 앰버서더, 글로벌 앰버서더, 하우스 앰버서더, 프렌드 오브 더 하우스까지 포함한다. 올해 새로 발표된 직함 {len(NEW)}건과, 그 전에 받은 직함으로 2026년 쇼와 캠페인에 나선 {len(STANDING)}건을 담았다.</p>')
        o.append(f'<p>모든 줄은 PAP가 먼저 보도한 내용이고, 싣기 전에 브랜드 발표나 주요 매체로 한 번 더 확인했다. 이름을 누르면 PAP 원문으로 간다. 이 목록은 한 달에 한 번 고친다.</p>')
        o.append(f'<h2 {H2}>2026년 새로 발표된 브랜드 직함, 날짜순</h2>')
        for r in NEW:
            o.append(f'<p><b>2026년 {r[2]}.</b> <a href="{url(r[9], "ko")}" {A}>{r[4]}: {r[6]} {r[8]}</a>.</p>')
        o.append(f'<h2 {H2}>같은 목록, 브랜드별</h2>')
        o.append(f'<p>브랜드마다 전체 명단을 적은 것이 아니다. PAP가 2026년에 보도한 사람만 실었다. "2026년 발탁"은 올해 발표된 직함이라는 뜻이다.</p>')

    houses = {}
    for r in NEW:
        key = r[5] if en else r[6]
        sortkey = key.lower()
        mo = month_en(r[1]) if en else month_ko(r[2])
        if en:
            item = f'<a href="{url(r[9], "en")}" {A}>{r[3]}</a> ({r[7]}, named {mo} 2026)'
        else:
            item = f'<a href="{url(r[9], "ko")}" {A}>{r[4]}</a> ({r[8]}, 2026년 {mo} 발탁)'
        houses.setdefault(sortkey, [key, []])[1].append(item)
    for r in STANDING:
        key = r[0] if en else r[1]
        sortkey = key.lower()
        if en:
            item = f'<a href="{url(r[6], "en")}" {A}>{r[2]}</a> ({r[4]})'
        else:
            item = f'<a href="{url(r[6], "ko")}" {A}>{r[3]}</a> ({r[5]})'
        houses.setdefault(sortkey, [key, []])[1].append(item)
    # "ray-ban and ray-ban meta" 는 Ray-Ban 자리로
    for k in sorted(houses):
        name, items = houses[k]
        dot = '' if name.endswith('.') else '.'
        o.append(f'<p><b>{name}{dot}</b> ' + '; '.join(items) + '.</p>')

    if en:
        o.append(f'<h2 {H2}>How this list is kept</h2>')
        o.append(f'<p>1. Only titles that PAP Magazine has reported are listed. 2. A title is added only after it is confirmed by the brand\'s announcement or by major press. Anything we could not confirm is left out. 3. The date is the day the title was announced, not the day of the first campaign. 4. The wording of each title follows the brand. A friend of the house is not the same as an ambassador, and a regional title is not a global one. 5. Titles end and change. If a line here is out of date, the newer PAP report is the one to trust.</p>')
        o.append(f'<p>For context on why houses are signing more Korean faces, read <a href="{url("luxury-brands-scouting-koreas-next-global-icons", "en")}" {A}>Luxury Brands Are Scouting Korea\'s Next Global Icons</a>.</p>')
    else:
        o.append(f'<h2 {H2}>이 목록을 만드는 방법</h2>')
        o.append(f'<p>1. PAP 매거진이 보도한 직함만 싣는다. 2. 브랜드 발표나 주요 매체로 확인된 뒤에만 넣는다. 확인하지 못한 것은 뺀다. 3. 날짜는 직함이 발표된 날이다. 첫 캠페인이 나온 날이 아니다. 4. 직함은 브랜드가 쓴 말을 그대로 따른다. 프렌드 오브 더 하우스는 앰버서더와 다르고, 지역 앰버서더는 글로벌 앰버서더와 다르다. 5. 직함은 끝나기도 하고 바뀌기도 한다. 여기 적힌 내용이 오래됐다면 더 최근의 PAP 기사가 맞다.</p>')
        o.append(f'<p>브랜드가 왜 한국 얼굴을 더 많이 찾는지는 <a href="{url("luxury-brands-scouting-koreas-next-global-icons", "ko")}" {A}>명품 브랜드가 한국에서 찾는 새로운 얼굴</a>에서 다뤘다.</p>')
    html = ''.join(o).replace('Tiffany & Co.', 'Tiffany &amp; Co.').replace('Dolce&Gabbana', 'Dolce&amp;Gabbana')
    import re as _re
    assert not _re.search(r'&(?!amp;)', html), 'raw ampersand'
    return html


FAQ_EN = [
 {'q': 'Which K-pop and Korean stars were named luxury brand ambassadors in 2026?',
  'a': 'PAP Magazine has confirmed 27 new brand titles in 2026. Among luxury houses: Rei and Liz of IVE for Maison Valentino (2 February), Ningning of aespa for Gucci (29 April) and Bvlgari (21 September), Han of Stray Kids for Tod\'s (15 June), Go Youn-jung for Tiffany & Co. (27 August), Soobin of TOMORROW X TOGETHER for Dolce&Gabbana (8 September), Song Hye-kyo for Bottega Veneta (18 September), Anton of RIIZE for Saint Laurent (2 October), Park Bo-gum for Gucci (5 November) and Hyunjin of Stray Kids for Dior (20 November).'},
 {'q': 'Who is Dior\'s newest Korean ambassador?',
  'a': 'Hyunjin of Stray Kids. Dior named him an ambassador for fashion and beauty on 20 November 2026. Jimin of BTS and Jisoo of BLACKPINK were already Dior global ambassadors before 2026.'},
 {'q': 'Which brands named V of BTS in 2026?',
  'a': 'Three in 2026: JINRO made him the face of its first global campaign in July, Champion named him global ambassador on 10 August, and Nothing named him global brand ambassador on 29 September. He was already a Celine global ambassador before 2026.'},
 {'q': 'Who are Gucci\'s new global brand ambassadors from Korea in 2026?',
  'a': 'Gucci named Ningning of aespa a global brand ambassador on 29 April 2026 and actor Park Bo-gum a global brand ambassador on 5 November 2026.'},
 {'q': 'What is the difference between a global ambassador, a house ambassador and a friend of the house?',
  'a': 'Brands choose the wording. A global ambassador represents the brand worldwide. A regional title, such as Asia-Pacific ambassador or first Korean ambassador, covers one market. House ambassador is the term some maisons, such as Louis Vuitton, use for the same role. Friend of the house is a looser title: Miu Miu gave it to Yeonjun of TOMORROW X TOGETHER on 27 April 2026.'},
]
FAQ_KO = [
 {'q': '2026년에 명품 브랜드 앰버서더가 된 K팝·한국 스타는 누구인가요?',
  'a': 'PAP 매거진이 확인한 2026년 새 브랜드 직함은 27건이다. 명품 브랜드만 보면 아이브 레이·리즈의 메종 발렌티노(2월 2일), 에스파 닝닝의 구찌(4월 29일)와 불가리(9월 21일), 스트레이 키즈 한의 토즈(6월 15일), 고윤정의 티파니앤코(8월 27일), 투모로우바이투게더 수빈의 돌체앤가바나(9월 8일), 송혜교의 보테가 베네타(9월 18일), 라이즈 앤톤의 생 로랑(10월 2일), 박보검의 구찌(11월 5일), 스트레이 키즈 현진의 디올(11월 20일)이 있다.'},
 {'q': '디올의 가장 최근 한국인 앰버서더는 누구인가요?',
  'a': '스트레이 키즈 현진이다. 디올은 2026년 11월 20일 현진을 패션·뷰티 앰버서더로 발표했다. 방탄소년단 지민과 블랙핑크 지수는 2026년 전부터 디올 글로벌 앰버서더였다.'},
 {'q': '2026년에 방탄소년단 뷔를 발탁한 브랜드는 어디인가요?',
  'a': '세 곳이다. 진로가 7월 첫 글로벌 캠페인의 얼굴로 세웠고, 챔피온이 8월 10일 글로벌 앰버서더로, 낫싱이 9월 29일 글로벌 브랜드 앰버서더로 발표했다. 셀린느 글로벌 앰버서더는 2026년 전부터 맡고 있었다.'},
 {'q': '2026년 구찌가 새로 발표한 글로벌 브랜드 앰버서더는 누구인가요?',
  'a': '구찌는 2026년 4월 29일 에스파 닝닝을, 11월 5일 배우 박보검을 글로벌 브랜드 앰버서더로 발표했다.'},
 {'q': '글로벌 앰버서더, 하우스 앰버서더, 프렌드 오브 더 하우스는 어떻게 다른가요?',
  'a': '직함은 브랜드가 정한다. 글로벌 앰버서더는 전 세계에서 브랜드를 대표한다. 아시아 태평양 앰버서더나 첫 한국 앰버서더 같은 지역 직함은 한 시장만 맡는다. 하우스 앰버서더는 루이 비통 같은 일부 브랜드가 같은 역할에 쓰는 말이다. 프렌드 오브 더 하우스는 그보다 느슨한 직함으로, 미우미우가 2026년 4월 27일 투모로우바이투게더 연준에게 준 직함이다.'},
]

REC = {
 'title': '2026 K팝·한국 스타 브랜드 앰버서더 총정리: 날짜순, 브랜드별',
 'title_en': 'K-Pop and Korean Star Brand Ambassadors in 2026: The List by Date and by House',
 'subtitle': '올해 새로 발표된 직함 27건과 PAP가 따라간 기존 앰버서더 30건. 매달 업데이트.',
 'slug': SLUG,
 'custom_url': SLUG,
 'category': 'Fashion',
 'tags': ['brand ambassador', 'global ambassador', 'k-pop', 'korean celebrities', 'luxury brands', '2026', 'dior', 'gucci', 'prada', 'chanel', 'saint laurent', 'louis vuitton', 'celine', 'bottega veneta', '앰버서더'],
 'thumbnail_url': 'https://igcazquhkwxtqsaqpznx.supabase.co/storage/v1/object/public/media/ig-articles/18033259193850354/2.jpg',
 'seo_title': '2026 K팝·한국 스타 브랜드 앰버서더 총정리 (브랜드별, 매달 업데이트)',
 'seo_description': '2026년 발표된 K팝·한국 스타 브랜드 앰버서더 27건을 날짜순, 브랜드별로 정리했다. 디올 현진, 구찌 닝닝·박보검, 생 로랑 앤톤, 보테가 베네타 송혜교까지. 매달 업데이트.',
 'seo_title_en': 'K-Pop and Korean Brand Ambassadors 2026: Full List by House',
 'seo_description_en': 'K-pop and Korean stars named brand ambassadors in 2026, by date and by house: Hyunjin at Dior, Ningning and Park Bo-gum at Gucci, and more. Updated monthly.',
 'description_en': 'PAP Magazine\'s running list of K-pop and Korean stars named brand ambassadors in 2026, checked against brand announcements and updated monthly.',
}


TOKENS = [('~E~', SITE + '/en/article/'), ('~K~', SITE + '/article/'),
          ('~S~', '" ' + A + '>'), ('~H~', '<h2 ' + H2 + '>')]


def compact(t):
    """DB 로 보낼 때 글자 수를 줄인 꼴. SQL 에서 replace() 로 되돌린다 (TOKENS 순서 그대로)."""
    assert '~' not in t
    for k, v in TOKENS:
        t = t.replace(v, k)
    return t


def expand(t):
    for k, v in TOKENS:
        t = t.replace(k, v)
    return t


def check(ko, en):
    for name, txt in (('ko', ko), ('en', en)):
        for bad in ('\u2014', '\u2013', '--', '\u3161'):
            assert bad not in txt, (name, 'dash')
        assert txt.count('<a href=') == len(NEW) * 2 + len(STANDING) + 1, (name, 'link count')
    n = str(len(NEW))
    assert (n + ' new brand titles') in FAQ_EN[0]['a'], 'FAQ_EN 첫 답의 건수를 NEW 개수에 맞출 것'
    assert ('직함은 ' + n + '건') in FAQ_KO[0]['a'], 'FAQ_KO 첫 답의 건수를 NEW 개수에 맞출 것'
    assert (n + '건') in REC['subtitle'] and (n + '건') in REC['seo_description'], 'subtitle / seo_description 의 건수'
    slugs = [r[9] for r in NEW] + [r[6] for r in STANDING]
    assert all(re.match(r'^[a-z0-9-]+$', x) for x in slugs)
    return sorted(set(slugs + ['luxury-brands-scouting-koreas-next-global-icons']))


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
    print('new', len(NEW), 'standing', len(STANDING), 'slugs', len(slugs))
    print('content     md5', md5(ko), 'len', len(ko))
    print('content_en  md5', md5(en), 'len', len(en))
