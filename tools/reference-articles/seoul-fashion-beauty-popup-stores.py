# -*- coding: utf-8 -*-
"""참고 글 생성기 3편: 서울 패션·뷰티 팝업스토어와 새 매장, 지금 열린 곳과 다녀간 스타
기사 주소  https://www.pap-magazine.com/article/seoul-fashion-beauty-popup-stores  (달이 바뀌어도 같은 주소)
규칙 전문  볼트 CLAUDE.md 「참고 글 발행 예외」, 45_Business/참고글-대장.md, 45_Business/2026-12-16-서울-팝업-목록-초안.md

왜 있나
  "성수 팝업", "지금 서울 팝업 어디" 같은 말을 찾는 사람과 AI 에게, PAP 가 보도한 팝업과 새 매장을 한 장으로 답한다.
  팝업 전문 사이트처럼 전부 모으지 않는다. PAP 에만 있는 것(다녀간 스타와 그 기사)을 붙인다.

한 줄을 넣는 조건 (전부 맞아야 한다)
  1. PAP 기사가 published 로 있다. 줄마다 그 기사로 링크한다.
  2. 유가(광고) 기사는 넣지 않는다. 캡션에 #광고 가 있으면 뺀다 (2026-12 판에서 뺀 것: 빈폴 북촌, 비자비).
  3. 팝업은 끝나는 날이 확인된 것만 싣는다. PAP 기사에 없으면 팝업 안내 사이트나 언론 보도에서 확인하고, 못 찾으면 뺀다.
     (2026-12 판에서 밖에서 확인한 것: 트루릴리젼 12/16, 데님 티어스 12/5~12/10, 캐나다구스 12/6, 무신사 스탠다드 서울숲 개점일 11/27)
  4. 상설 매장은 문 연 날만 적는다. 연말 단장은 끝나는 날이 발표되지 않았으면 날짜를 지어내지 않고 PAP 가 다녀온 달만 적는다.
  5. 날짜는 숫자로 적는다. "진행 중" 같은 말은 끝난 뒤에 거짓말이 된다.
  6. 줄 수가 8줄 미만이면 내지 않는다.

달마다 고치는 법
  UPDATED_* 를 바꾸고, 끝난 팝업은 OPEN 에서 ENDED 로 옮기고, 두 달 지난 ENDED 줄은 지운다. COUNTS 단언과 FAQ 의 숫자를 같이 고친다.

쓰는 법
  python3 seoul-fashion-beauty-popup-stores.py <출력 폴더>
"""
import hashlib, json, io, os, re, sys

SITE = 'https://www.pap-magazine.com'
SLUG = 'seoul-fashion-beauty-popup-stores'
ARTICLE_ID = 'fd72b0a1-dea0-421f-a9f3-68df7482e13c'   # 2026-12-22 첫 발행
UPDATED_KO, UPDATED_EN = '2026년 12월 22일', '22 December 2026'

# 줄 하나 = (한국어 문단, 영어 문단). [[슬러그|글자]] 는 PAP 기사 링크가 된다.
OPEN = [
 ("<b>데상트 프리미엄 카테고리 편집샵.</b> 12월 10일부터 12월 23일까지. 신세계백화점 강남점 8층 브릿지. 2027년 새 라인 '프리미엄 테크 에센셜'을 처음 공개한다. [[descente-premium-popup-shinsegae-gangnam|PAP 기사]]",
  "<b>Descente premium select shop.</b> December 10 to 23. The Bridge, 8th floor, Shinsegae Department Store Gangnam. First showing of the 2027 line Premium Tech Essential. [[descente-premium-popup-shinsegae-gangnam|PAP report]]"),
 ("<b>하이브 뮤직그룹 공식 응원봉 팝업.</b> 12월 15일부터 12월 27일까지, 낮 12시부터 오후 8시까지. 하이브 용산 사옥 1층(서울 용산구 한강대로 42). 방문 예약은 위버스 스팟에서 한다. 아티스트 14팀의 공식 응원봉을 한자리에서 볼 수 있다. [[hybe-music-group-official-light-stick-pop-up-yongsan|PAP 기사]]",
  "<b>HYBE MUSIC GROUP Official Light Stick Pop-Up.</b> December 15 to 27, noon to 8 p.m. 1st floor, HYBE headquarters, 42 Hangang-daero, Yongsan-gu. Visits are booked on Weverse Spot. The official light sticks of 14 HYBE artists in one room. [[hybe-music-group-official-light-stick-pop-up-yongsan|PAP report]]"),
 ("<b>프라다 뷰티 연말 우체국.</b> 12월 1일부터 12월 31일까지. 롯데백화점 본점 지하 1층(서울 중구 남대문로 81). 엽서를 쓰고 포토부스를 이용할 수 있고, 팝업에서만 파는 향수 기프트 세트가 있다. 다녀간 스타: [[jaehyun-prada-beauty-year-end-post-office|NCT 재현]], [[kim-tae-ri-prada-beauty-year-end-post-office|김태리]], [[byeon-woo-seok-prada-beauty-holiday-post-office-popup|변우석]]. [[prada-beauty-holiday-post-office|PAP 기사]]",
  "<b>Prada Beauty Holiday Post Office.</b> December 1 to 31. Basement level 1, Lotte Department Store main branch, 81 Namdaemun-ro, Jung-gu. Postcards, a photo booth and a fragrance gift set sold only at the pop-up. Stars who visited: [[jaehyun-prada-beauty-year-end-post-office|Jaehyun of NCT]], [[kim-tae-ri-prada-beauty-year-end-post-office|Kim Tae-ri]], [[byeon-woo-seok-prada-beauty-holiday-post-office-popup|Byeon Woo-seok]]. [[prada-beauty-holiday-post-office|PAP report]]"),
 ("<b>샵사이다 '드림 홀리데이 클로젯'.</b> 12월 17일부터 12월 31일까지. 더현대 서울 5층 에픽서울(여의도). [[cider-dream-holiday-closet-popup-the-hyundai-seoul|PAP 기사]]",
  "<b>Cider Dream Holiday Closet.</b> December 17 to 31. Epic Seoul, 5th floor, The Hyundai Seoul, Yeouido. [[cider-dream-holiday-closet-popup-the-hyundai-seoul|PAP report]]"),
 ("<b>루에브르 '홀리데이 메종'.</b> 2026년 11월 20일부터 2027년 2월 28일까지, 오전 11시부터 오후 8시까지. 서울 성동구 연무장17길 5, 1층(성수). 일러스트레이터 박산하와 파리의 겨울 거리를 그린 공간이다. 다녀간 스타: [[jung-ryeo-won-loeuvre-holiday-maison-seongsu-popup|정려원]].",
  "<b>LOEUVRE Holiday Maison.</b> November 20, 2026 to February 28, 2027, 11 a.m. to 8 p.m. 1st floor, 5 Yeonmujang 17-gil, Seongdong-gu (Seongsu). A Paris winter street drawn with illustrator Park Sanha. Star who visited: [[jung-ryeo-won-loeuvre-holiday-maison-seongsu-popup|Jung Ryeo-won]]."),
]
NEW = [
 ("<b>마리끌레르 성수 마르세 플래그십 스토어.</b> 12월 22일, 넓힌 공간으로 다시 문을 열었다. 그랜드 오프닝을 맞아 'MARIE CHRISTMAS MARKET'을 주제로 꾸몄다. 다녀간 스타: [[seulgi-marie-claire-christmas-market-seongsu|레드벨벳 슬기]]. [[marie-claire-christmas-market-seongsu|PAP 기사]]",
  "<b>Marie Claire Seongsu Marche flagship store.</b> Reopened in a larger space on December 22, dressed as the MARIE CHRISTMAS MARKET for its grand opening. Star who visited: [[seulgi-marie-claire-christmas-market-seongsu|Seulgi of Red Velvet]]. [[marie-claire-christmas-market-seongsu|PAP report]]"),
 ("<b>퍼블릭 도쿄 서울 플래그십 스토어.</b> 12월 18일 개점. 서울 강남구 신사동 657-37. 일본 캐주얼 브랜드 퍼블릭 도쿄의 서울 첫 매장이고 한국 한정 아이템이 있다. [[public-tokyo-seoul-flagship-store-sinsa-dong|PAP 기사]]",
  "<b>PUBLIC TOKYO Seoul flagship store.</b> Opened December 18. 657-37 Sinsa-dong, Gangnam-gu. The Japanese casual label's first store in Seoul, with Korea-only pieces. [[public-tokyo-seoul-flagship-store-sinsa-dong|PAP report]]"),
 ("<b>스탠리 1913 스토어 한남.</b> 12월 12일 개점. 서울 용산구 이태원로54길 58-3, 1층. 매일 오전 11시부터 오후 8시까지. 스탠리1913의 첫 단독 매장이다. [[stanley-1913-store-hannam-first-standalone-store|PAP 기사]]",
  "<b>Stanley 1913 Store Hannam.</b> Opened December 12. 1st floor, 58-3 Itaewon-ro 54-gil, Yongsan-gu. Daily 11 a.m. to 8 p.m. The brand's first standalone store. [[stanley-1913-store-hannam-first-standalone-store|PAP report]]"),
 ("<b>길라아카이브 상수 플래그십 스토어.</b> 12월 11일 오프닝. 길라아카이브의 첫 플래그십이다. 다녀간 스타: [[gila-archive-hot-girl-finds-sangsu-flagship|이즈나 마이와 최정은]], [[kep1er-choi-yujin-huening-bahiyyih-gila-archive-flagship-opening|케플러 최유진과 휴닝바히에]].",
  "<b>GILA ARCHIVE Sangsu flagship store.</b> Opening on December 11. The streetwear label's first flagship. Stars who visited: [[gila-archive-hot-girl-finds-sangsu-flagship|Mai and Choi Jung-eun of izna]], [[kep1er-choi-yujin-huening-bahiyyih-gila-archive-flagship-opening|Choi Yujin and Huening Bahiyyih of Kep1er]]."),
 ("<b>무신사 스탠다드 서울숲 랜드마크 스토어.</b> 11월 27일 개점. 서울 성동구 왕십리로 121. 3개 층에 맨, 우먼, 스포츠, 키즈, 홈, 뷰티 전 라인을 모았고 1층에 티셔츠 커스텀 서비스가 있다. [[musinsa-standard-seoul-forest-landmark-store-opens|PAP 기사]]",
  "<b>Musinsa Standard Seoul Forest Landmark Store.</b> Opened November 27. 121 Wangsimni-ro, Seongdong-gu. Three floors with every line (men, women, sport, kids, home, beauty) and a T-shirt custom service on the 1st floor. [[musinsa-standard-seoul-forest-landmark-store-opens|PAP report]]"),
 ("<b>온 스토어 도산.</b> 11월 26일 개점. 도산공원 근처. 스위스 러닝 브랜드 온의 국내 네 번째 직영 매장이고, 지하 1층에 러너를 위한 커뮤니티 라운지가 있다. [[on-store-dosan-opens-november-26-community-lounge|PAP 기사]]",
  "<b>On Store Dosan.</b> Opened November 26, near Dosan Park. The Swiss running brand's fourth directly run store in Korea, with a community lounge for runners on basement level 1. [[on-store-dosan-opens-november-26-community-lounge|PAP report]]"),
]
DRESSED = [
 ("<b>아더에러 성수 스페이스 'Merry Home'.</b> 서울 성동구 성수이로 82. 매일 오전 11시부터 오후 9시까지. 눈사람 캐릭터 '스노우몰즈'와 홀리데이 한정 패키지를 볼 수 있다. PAP 보도는 12월 18일이다. [[ader-error-seongsu-merry-home-snowmals|PAP 기사]]",
  "<b>ADERERROR Seongsu Space, Merry Home.</b> 82 Seongsui-ro, Seongdong-gu. Daily 11 a.m. to 9 p.m. Snowman characters called Snowmals and a holiday-only package. Reported by PAP on December 18. [[ader-error-seongsu-merry-home-snowmals|PAP report]]"),
 ("<b>마르디 메크르디 성수 스토어.</b> 홀리데이 에디션을 내놓고 매장을 연말 분위기로 꾸몄다. PAP 보도는 12월 17일이다. [[merry-mardi-christmas-mardi-mercredi-seongsu|PAP 기사]]",
  "<b>Mardi Mercredi Seongsu store.</b> Dressed for the holidays with a new holiday edition. Reported by PAP on December 17. [[merry-mardi-christmas-mardi-mercredi-seongsu|PAP report]]"),
 ("<b>아미 파리 한남 플래그십 스토어.</b> 대형 크리스마스 장식과 핫초코 카트, 선물을 꾸미는 기프팅 아틀리에가 있다. PAP 보도는 12월 14일이다. 다녀간 스타: [[a-pre-ami-christmas-with-gaeul|아이브 가을]].",
  "<b>Ami Paris Hannam flagship store.</b> A large Christmas installation, a hot chocolate cart and a gifting atelier for wrapping presents. Reported by PAP on December 14. Star who visited: [[a-pre-ami-christmas-with-gaeul|Gaeul of IVE]]."),
 ("<b>어반 소피스티케이션 'House of US Seoul'(북촌).</b> 오래된 한옥을 복원한 플래그십에서 홀리데이 행사를 열었다. PAP 보도는 12월 9일이다. 다녀간 스타: [[ateez-san-urban-sophistication-holiday-hanok|에이티즈 산]], [[lee-jong-suk-holiday-at-the-hanok-urban-sophistication|이종석]], [[yunah-urban-sophistication-bukchon-holiday|윤아]].",
  "<b>Urban Sophistication, House of US Seoul (Bukchon).</b> A holiday event at the flagship, a restored hanok. Reported by PAP on December 9. Stars who visited: [[ateez-san-urban-sophistication-holiday-hanok|San of ATEEZ]], [[lee-jong-suk-holiday-at-the-hanok-urban-sophistication|Lee Jong-suk]], [[yunah-urban-sophistication-bukchon-holiday|Yunah]]."),
]
ENDED = [
 ("<b>오히어 첫 단독 팝업스토어.</b> 12월 17일 종료. 현대백화점 압구정본점 3층. 다녀간 스타: [[song-kang-ohir-popup-hyundai-apgujeong|송강]](12월 12일 포토콜).",
  "<b>OHIR, first standalone pop-up.</b> Ended December 17. 3rd floor, Hyundai Department Store Apgujeong main branch. Star who visited: [[song-kang-ohir-popup-hyundai-apgujeong|Song Kang]] (photocall on December 12)."),
 ("<b>트루릴리젼 '음양오행' 팝업.</b> 12월 10일부터 12월 16일까지 열렸다. 더현대 서울 지하 2층(서울 영등포구 여의대로 108). [[true-religion-the-hyundai-seoul-popup-eumyang-ohaeng|PAP 기사]]",
  "<b>True Religion, Eumyang Ohaeng pop-up.</b> Ran December 10 to 16. Basement level 2, The Hyundai Seoul, 108 Yeoui-daero, Yeongdeungpo-gu. [[true-religion-the-hyundai-seoul-popup-eumyang-ohaeng|PAP report]]"),
 ("<b>데님 티어스 서울 레지던시.</b> 12월 5일부터 12월 10일까지 열렸다. 요새 도산(서울 강남구 언주로168길 24). 12월 4일 PAP가 현장에서 본 스타: [[kiiikiii-visits-denim-tears-seoul-residency|키키]], [[lee-jong-suk-denim-tears-seoul-residency|이종석]], [[nct-haechan-denim-tears-seoul-residency|NCT 해찬]], [[jongseob-summoned-to-denim-tears-seoul|종섭]], [[wayf-boys-denim-tears-seoul-residency|웨이프 보이즈]].",
  "<b>Denim Tears Seoul Residency.</b> Ran December 5 to 10. Yosae Dosan, 24 Eonju-ro 168-gil, Gangnam-gu. Stars PAP saw on site on December 4: [[kiiikiii-visits-denim-tears-seoul-residency|KiiiKiii]], [[lee-jong-suk-denim-tears-seoul-residency|Lee Jong-suk]], [[nct-haechan-denim-tears-seoul-residency|Haechan of NCT]], [[jongseob-summoned-to-denim-tears-seoul|Jongseob]], [[wayf-boys-denim-tears-seoul-residency|WAYF BOYS]]."),
 ("<b>캐나다구스 2026 가을·겨울 컬렉션 팝업.</b> 12월 6일 종료. 무신사 엠프티 성수. 다녀간 스타: [[han-stray-kids-canada-goose-popup|스트레이 키즈 한]], [[p1harmony-keeho-intak-canada-goose-26fw-popup|피원하모니 기호와 인탁]].",
  "<b>Canada Goose Fall/Winter 2026 pop-up.</b> Ended December 6. Musinsa Empty Seongsu. Stars who visited: [[han-stray-kids-canada-goose-popup|Han of Stray Kids]], [[p1harmony-keeho-intak-canada-goose-26fw-popup|Keeho and Intak of P1Harmony]]."),
 ("<b>아식스와 준태킴 'The Shape of Memory'.</b> 11월 20일부터 12월 4일까지 열렸다. 웍스아웃 압구정 2층(서울 강남구 선릉로157길 20-4). [[asics-juntae-kim-gel-kinetic-fr-collaboration|PAP 기사]]",
  "<b>ASICS and JUNTAE KIM, The Shape of Memory.</b> Ran November 20 to December 4. 2nd floor, Worksout Apgujeong, 20-4 Seolleung-ro 157-gil, Gangnam-gu. [[asics-juntae-kim-gel-kinetic-fr-collaboration|PAP report]]"),
 ("<b>웰던과 영화 '듄' 캡슐 컬렉션 팝업.</b> 11월 27일부터 12월 1일까지 열렸다. 요새 도산(서울 강남구 언주로168길 24). [[we11done-dune-part-three-capsule-collection-pop-up|PAP 기사]]",
  "<b>WE11DONE and Dune capsule collection pop-up.</b> Ran November 27 to December 1. Yosae Dosan, 24 Eonju-ro 168-gil, Gangnam-gu. [[we11done-dune-part-three-capsule-collection-pop-up|PAP report]]"),
 ("<b>디올 뷰티 홀리데이 팝업 '달콤한 꿈의 아뜰리에'.</b> 12월 1일 종료. 신세계백화점 강남점 1층 오픈 스테이지. [[dior-beauty-holiday-popup-shinsegae-gangnam|PAP 기사]]",
  "<b>Dior Beauty holiday pop-up.</b> Ended December 1. Open Stage, 1st floor, Shinsegae Department Store Gangnam. [[dior-beauty-holiday-popup-shinsegae-gangnam|PAP report]]"),
]
COUNTS = (5, 6, 4, 7)   # 본문 첫 문단과 FAQ 의 숫자. 줄을 넣거나 빼면 같이 고친다.

H2 = 'style="font-size:20px;line-height:1.4;margin:48px 0 18px;letter-spacing:.02em"'
A = 'style="color:inherit;text-decoration:underline"'


def url(slug, lang):
    return SITE + ('/en' if lang == 'en' else '') + '/article/' + slug


def para(t, lang):
    return '<p>' + re.sub(r'\[\[([a-z0-9-]+)\|([^\]]+)\]\]', lambda m: f'<a href="{url(m.group(1), lang)}" {A}>{m.group(2)}</a>', t) + '</p>'


def body(lang):
    en = lang == 'en'
    i = 1 if en else 0
    o = []
    if en:
        o.append(f'<p><b>Last updated: {UPDATED_EN}.</b> PAP Magazine\'s list of the fashion and beauty pop-up stores open in Seoul right now, the stores that opened this winter, and the stars who visited them: {COUNTS[0]} pop-ups open now, {COUNTS[1]} new stores, {COUNTS[2]} stores dressed for the holidays and {COUNTS[3]} pop-ups that recently ended.</p>')
        o.append('<p>Everything below comes from PAP Magazine\'s own reports. It is not a list of every pop-up in Seoul. It covers the places PAP visited or reported from a brand announcement. Dates are written as numbers, so check the closing date before you go.</p>')
        heads = ['Open now, with closing dates', 'Stores that opened this winter', 'Stores dressed for the holidays', 'Recently ended, and who visited', 'How this list is kept']
    else:
        o.append(f'<p><b>마지막 업데이트: {UPDATED_KO}.</b> 서울에서 지금 열려 있는 패션·뷰티 팝업스토어, 이번 겨울 새로 문을 연 매장, 그리고 그곳에 다녀간 스타를 PAP 매거진이 정리했다. 지금 열린 팝업 {COUNTS[0]}곳, 새 매장 {COUNTS[1]}곳, 연말 단장을 한 매장 {COUNTS[2]}곳, 최근 끝난 팝업 {COUNTS[3]}곳이다.</p>')
        o.append('<p>아래 내용은 전부 PAP 매거진이 보도한 기사에서 가져왔다. 서울의 팝업을 전부 모은 목록이 아니다. PAP가 직접 가 보았거나 브랜드 발표를 받아 보도한 곳만 실었다. 날짜는 숫자로 적었으니 가기 전에 끝나는 날을 확인하길 권한다.</p>')
        heads = ['지금 열린 팝업 (끝나는 날 순)', '이번 겨울 새로 문 연 매장', '연말 단장을 한 매장', '최근 끝난 팝업과 다녀간 스타', '이 목록을 만드는 방법']
    for h, rows in zip(heads, (OPEN, NEW, DRESSED, ENDED)):
        o.append(f'<h2 {H2}>{h}</h2>')
        if rows is DRESSED:
            o.append('<p>Permanent stores. No closing date has been announced for the decorations, so none is given here.</p>' if en else '<p>상설 매장이다. 연말 단장이 끝나는 날은 발표된 것이 없어 적지 않았다.</p>')
        o.extend(para(r[i], lang) for r in rows)
    o.append(f'<h2 {H2}>{heads[4]}</h2>')
    if en:
        o.append('<p>1. A place is listed only if PAP Magazine has published a report on it, and each line links to that report. 2. A pop-up is listed only when its closing date is confirmed. Where the PAP report had no closing date, it was checked against pop-up listings and press reports (True Religion, Denim Tears and Canada Goose in this edition). 3. Paid or sponsored posts are left out. 4. Permanent stores carry an opening date only. 5. The same address is updated every month: ended pop-ups move down and new ones are added.</p>')
    else:
        o.append('<p>1. PAP 매거진이 기사로 보도한 곳만 싣고, 줄마다 그 기사로 링크한다. 2. 팝업은 끝나는 날이 확인된 것만 싣는다. PAP 기사에 끝나는 날이 없던 곳은 팝업 안내 사이트와 언론 보도에서 확인했다(이번 판에서는 트루릴리젼, 데님 티어스, 캐나다구스). 3. 유가(광고) 게시물은 넣지 않는다. 4. 상설 매장은 문 연 날만 적는다. 5. 같은 주소를 달마다 고친다. 끝난 팝업은 아래로 내리고 새로 열린 곳을 더한다.</p>')
    html = ''.join(o)
    assert not re.search(r'&(?!amp;)', html), 'raw ampersand'
    return html


FAQ_KO = [
 {'q': '지금 서울에서 열리는 패션·뷰티 팝업스토어는 어디인가요?',
  'a': '2026년 12월 22일 기준으로 PAP 매거진이 보도한 곳은 다섯 곳이다. 데상트 프리미엄 팝업(신세계백화점 강남점 8층, 12월 23일까지), 하이브 응원봉 팝업(하이브 용산 사옥 1층, 12월 27일까지), 프라다 뷰티 연말 우체국(롯데백화점 본점 지하 1층, 12월 31일까지), 샵사이다 드림 홀리데이 클로젯(더현대 서울 5층, 12월 31일까지), 루에브르 홀리데이 메종(성수 연무장17길 5, 2027년 2월 28일까지)이다.'},
 {'q': '프라다 뷰티 연말 우체국 팝업은 언제까지, 어디에서 하나요?',
  'a': '2026년 12월 1일부터 12월 31일까지 롯데백화점 본점 지하 1층(서울 중구 남대문로 81)에서 열린다. 엽서를 쓰고 포토부스를 이용할 수 있고, 팝업에서만 파는 향수 기프트 세트가 있다. NCT 재현, 김태리, 변우석이 다녀갔다.'},
 {'q': '성수동에서 지금 갈 만한 패션 매장과 팝업은 어디인가요?',
  'a': 'PAP 매거진 보도 기준으로 네 곳이다. 루에브르 홀리데이 메종 팝업(연무장17길 5, 2027년 2월 28일까지), 12월 22일 넓혀서 다시 문을 연 마리끌레르 성수 마르세 플래그십, 아더에러 성수 스페이스(성수이로 82, 매일 오전 11시부터 오후 9시까지), 마르디 메크르디 성수 스토어다.'},
 {'q': '데님 티어스 서울 팝업에는 누가 다녀갔나요?',
  'a': '데님 티어스 서울 레지던시는 2026년 12월 5일부터 10일까지 요새 도산에서 열렸다. PAP 매거진은 12월 4일 현장에서 키키, 이종석, NCT 해찬, 종섭, 웨이프 보이즈를 보도했다.'},
 {'q': '이번 겨울 서울에 새로 문을 연 패션 매장은 어디인가요?',
  'a': 'PAP 매거진이 보도한 곳은 여섯 곳이다. 온 스토어 도산(11월 26일), 무신사 스탠다드 서울숲 랜드마크 스토어(11월 27일), 길라아카이브 상수 플래그십(12월 11일), 스탠리 1913 스토어 한남(12월 12일), 퍼블릭 도쿄 서울 플래그십(12월 18일), 마리끌레르 성수 마르세 플래그십(12월 22일, 넓혀서 재개장)이다.'},
]
FAQ_EN = [
 {'q': 'Which fashion and beauty pop-up stores are open in Seoul right now?',
  'a': 'As of December 22, 2026, PAP Magazine has reported five: the Descente premium pop-up (Shinsegae Gangnam, 8th floor, until December 23), the HYBE light stick pop-up (HYBE headquarters in Yongsan, until December 27), the Prada Beauty Holiday Post Office (Lotte Department Store main branch, until December 31), Cider Dream Holiday Closet (The Hyundai Seoul, 5th floor, until December 31) and LOEUVRE Holiday Maison (Seongsu, until February 28, 2027).'},
 {'q': 'Where is the Prada Beauty Holiday Post Office pop-up and how long does it run?',
  'a': 'It runs from December 1 to 31, 2026 on basement level 1 of the Lotte Department Store main branch, 81 Namdaemun-ro, Jung-gu, Seoul. Visitors can write postcards and use a photo booth, and a fragrance gift set is sold only at the pop-up. Jaehyun of NCT, Kim Tae-ri and Byeon Woo-seok visited.'},
 {'q': 'Which fashion stores and pop-ups are worth visiting in Seongsu now?',
  'a': 'PAP Magazine has reported four: the LOEUVRE Holiday Maison pop-up (5 Yeonmujang 17-gil, until February 28, 2027), the Marie Claire Seongsu Marche flagship that reopened in a larger space on December 22, ADERERROR Seongsu Space (82 Seongsui-ro, daily 11 a.m. to 9 p.m.) and the Mardi Mercredi Seongsu store.'},
 {'q': 'Which stars visited the Denim Tears pop-up in Seoul?',
  'a': 'The Denim Tears Seoul Residency ran from December 5 to 10, 2026 at Yosae Dosan. On December 4 PAP Magazine reported KiiiKiii, Lee Jong-suk, Haechan of NCT, Jongseob and WAYF BOYS on site.'},
 {'q': 'Which new fashion stores opened in Seoul this winter?',
  'a': 'PAP Magazine has reported six: On Store Dosan (November 26), Musinsa Standard Seoul Forest Landmark Store (November 27), the GILA ARCHIVE Sangsu flagship (December 11), Stanley 1913 Store Hannam (December 12), the PUBLIC TOKYO Seoul flagship (December 18) and the Marie Claire Seongsu Marche flagship, which reopened in a larger space on December 22.'},
]

REC = {
 'title': '서울 패션·뷰티 팝업스토어와 새 매장, 지금 열린 곳과 다녀간 스타 (2026년 12월)',
 'title_en': 'Seoul Fashion and Beauty Pop-Up Stores and New Shops: What Is Open Now and Who Visited (December 2026)',
 'subtitle': '지금 열린 팝업 5곳, 새 매장 6곳, 연말 단장 4곳, 최근 끝난 팝업 7곳. PAP 보도 기준.',
 'slug': SLUG, 'custom_url': SLUG, 'category': 'Fashion',
 'tags': ['팝업스토어', '성수 팝업', '서울 팝업', '연말 팝업', '플래그십 스토어', 'pop-up store', 'seoul pop-up', 'seongsu', 'prada beauty', 'denim tears', 'ader error', 'musinsa standard', 'holiday'],
 'thumbnail_url': 'https://igcazquhkwxtqsaqpznx.supabase.co/storage/v1/object/public/media/ig-articles/18122858011777542/0.jpg',
 'seo_title': '서울 팝업스토어 2026년 12월: 지금 열린 패션·뷰티 팝업과 새 매장, 다녀간 스타',
 'seo_description': '2026년 12월 22일 기준 서울 패션·뷰티 팝업 5곳의 기간과 장소, 새로 문 연 매장 6곳, 최근 끝난 팝업 7곳과 다녀간 스타를 정리했다. 프라다 뷰티 우체국, 성수 루에브르, 데님 티어스까지.',
 'seo_title_en': 'Seoul Pop-Up Stores, December 2026: Open Now, New Shops, Star Visits',
 'seo_description_en': 'Dates and addresses for 5 fashion and beauty pop-ups open in Seoul as of December 22, 2026, plus 6 new stores, 7 recent pop-ups and the stars who visited.',
 'description_en': 'PAP Magazine\'s list of the fashion and beauty pop-up stores open in Seoul, the stores that opened this winter and the stars who visited, from its own reports.',
}

TOKENS = [('~E~', SITE + '/en/article/'), ('~K~', SITE + '/article/'), ('~S~', '" ' + A + '>'), ('~H~', '<h2 ' + H2 + '>')]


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
    assert COUNTS == (len(OPEN), len(NEW), len(DRESSED), len(ENDED)), '첫 문단·FAQ·부제의 숫자를 같이 고칠 것'
    assert sum(COUNTS) >= 8, '8줄 미만이면 내지 않는다'
    slugs = []
    for rows in (OPEN, NEW, DRESSED, ENDED):
        for r in rows:
            a, b = re.findall(r'\[\[([a-z0-9-]+)\|', r[0]), re.findall(r'\[\[([a-z0-9-]+)\|', r[1])
            assert a and a == b, ('한국어와 영어 줄의 링크가 다르다', r[0][:30])
            slugs += a
    assert len(slugs) == len(set(slugs)), 'slug 중복'
    for name, txt in (('ko', ko), ('en', en)):
        for bad in ('\u2014', '\u2013', '--', '\u3161'):
            assert bad not in txt, (name, 'dash')
        assert txt.count('<a href=') == len(slugs), (name, 'link count')
        assert '[[' not in txt
    assert not re.search('[\uAC00-\uD7A3]', en), '영어 본문에 한글'
    for f in FAQ_KO + FAQ_EN:
        for bad in ('\u2014', '\u2013', '--', '\u3161'):
            assert bad not in f['q'] + f['a']
    return sorted(slugs)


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
    print('rows', COUNTS, 'links', len(slugs))
    print('content     md5', md5(ko), 'len', len(ko), 'compact', len(ck))
    print('content_en  md5', md5(en), 'len', len(en), 'compact', len(ce))
    print('seo lens', len(REC['seo_description']), len(REC['seo_description_en']), len(REC['seo_title']), len(REC['seo_title_en']))
