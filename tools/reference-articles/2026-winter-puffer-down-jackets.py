# -*- coding: utf-8 -*-
"""참고 글 4편: 2026 겨울 패딩·다운 총정리 (스타가 입은 브랜드 8곳과 신제품)
기사 주소  https://www.pap-magazine.com/article/2026-winter-puffer-down-jackets
규칙 전문  볼트 CLAUDE.md 「참고 글 발행 예외」, 45_Business/참고글-대장.md

왜 있나
  "2026 패딩", "김지원 패딩", "카리나 패딩" 같은 말을 찾는 사람과 AI 에게, PAP 가 이번 겨울 보도한 패딩·다운을 한 장으로 답한다.
  추천 순위가 아니다. PAP 기사에 있는 것만 싣는다.

한 줄을 넣는 조건
  1. PAP 기사가 published 로 있고 줄마다 그 기사로 링크한다.
  2. 유가(광고) 기사는 넣지 않는다. 2026-12 판에서 뺀 것: 폴로 퍼퍼, MLB 커브패딩 캠페인(11/11), 듀베티카 화보(11/11),
     킴리박 서울, 디스커버리 캠페인(10/20, 9/9), 윌슨, 주우재·침착맨.
  3. 직함, 제품 이름, 날짜는 브랜드 발표나 다른 매체 보도로 한 번 더 확인된 것만 적는다 (규칙 2).
     2026-12-22 도메니코 지시로 전 줄을 밖에서 대조했다. 확인된 것:
       듀베티카(스페셜타임스: 앰배서더 김지원, 11월 4일 프레젠테이션, 이동욱 디마 코듀로이),
       디스커버리(스페셜타임스: 앰버서더 변우석, 캠페인 문구 Discover My Active Winter with AIRWELL),
       뉴발란스(인사이트: NB FLYING77 : Into Nature, 뉴발란스 성수점, 자연에서 영감을 받은 색, 경량 다운),
       MLB(팝가: 11/7~11/8 현대카드 바이닐앤플라스틱 1층. 코리아데일리: 11/6 카리나 포토월, 크롭 패딩),
       캐나다구스(뉴데일리: 무신사 엠프티 성수, 12/6 까지, 스노우구스·아프레, 스트레이 키즈 한),
       몽클레르(하입비스트: 제니·셰어·그레이스 존스, Karakorum Hooded Short Down Jacket),
       지용킴 코오롱스포츠(하입비스트: 두 번째 협업, 10월 8일, 구스 다운과 플리스, 히말라야 셰르파).
     확인이 안 돼 뺀 것: 엄브로 줄 전체(제품 이름 네 가지), 헬리녹스 웨어 줄 전체(대조할 글을 못 찾음),
       아이유의 뉴발란스 앰버서더 직함, 디스커버리 'WINTER BASE CAMP' 행사 이름, 몽클레르 "1954년 히말라야 원정용",
       캐나다구스 디자이너 이름, MLB 제품 이름(커브패딩, 미야옹 비니), 지용킴 "가먼트 워싱".
     "PAP 는 현장에서 보도했다"고 적은 이름(아이유, 변요한, 김연아, 던, 기호, 인탁)과 공항 사진, 오베이 착용은 PAP 기사가 근거다.
  4. PAP 기사의 자동 요약에 "이동희"로 적힌 이름은 확인이 안 돼 뺐다(뉴발란스 팝업 참석자).

이 파일이 본문의 원본이다
  본문을 DB 에서 손으로 고치지 않는다. 아래 KO, EN 의 줄을 고치고 파일을 돌려 md5 를 얻은 뒤 DB 에 넣고 md5 가 같은지 본다.
  줄을 넣거나 빼면 첫 문단의 "브랜드 10곳"과 제목, FAQ 의 숫자를 같이 고친다.

쓰는 법
  python3 2026-winter-puffer-down-jackets.py <출력 폴더>   ->  body_ko.html, body_en.html, faq_*.json, record.json, md5
"""
import hashlib, json, io, os, re, sys

ARTICLE_ID = 'd033fee0-d6fe-45e4-8013-e41245400740'   # 2026-12-22 첫 발행
SLUG = '2026-winter-puffer-down-jackets'
BRANDS = 8

KO = [
 "<p><b>마지막 업데이트: 2026년 12월 22일.</b> 2026년 겨울 PAP 매거진이 보도한 패딩과 다운 재킷을 브랜드별로 정리했다. 브랜드 8곳이고, 그 옷을 입은 스타와 팝업 소식을 함께 적었다.</p>",
 "<p>이 글은 패딩 추천 순위가 아니다. PAP가 이번 시즌 기사로 다룬 것만 모았고, 밑줄 친 글자를 누르면 그 기사로 간다. 가격과 재고는 브랜드 공식 판매처에서 확인하길 권한다.</p>",
 "<h2 style=\"font-size:20px;line-height:1.4;margin:48px 0 18px;letter-spacing:.02em\">스타가 입은 다운: 앰버서더와 캠페인</h2>",
 "<p><b>듀베티카.</b> 이탈리아 다운웨어 브랜드다. 앰버서더 김지원이 11월 4일 2026 윈터 프레젠테이션에서 <a href=\"https://www.pap-magazine.com/article/kim-ji-won-third-winter-duvetica-ambassador\" style=\"color:inherit;text-decoration:underline\">허리선을 살린 다운 코트</a>를 입었고, 같은 달 일본 팬미팅 출국길에는 <a href=\"https://www.pap-magazine.com/article/kim-ji-won-duvetica-puffer-jacket-airport-fashion\" style=\"color:inherit;text-decoration:underline\">블랙 퍼퍼 재킷</a>에 화이트 니트와 블랙 쇼츠를 입었다(<a href=\"https://www.pap-magazine.com/article/kim-ji-won-duvetica-airport-fashion-japan-fan-meeting\" style=\"color:inherit;text-decoration:underline\">출국 현장 사진</a>). 이동욱은 같은 프레젠테이션에서 <a href=\"https://www.pap-magazine.com/article/lee-dongwook-duvetica-2026-winter-presentation-corduroy-look\" style=\"color:inherit;text-decoration:underline\">'디마 코듀로이'</a>를 입었다.</p>",
 "<p><b>디스커버리 익스페디션.</b> 앰버서더 변우석이 2026 겨울 캠페인 'Discover My Active Winter with AIRWELL'의 얼굴이다. PAP는 10월 브랜드 행사에서 <a href=\"https://www.pap-magazine.com/article/byeon-woo-seok-discovery-expedition-26fw-down-collection\" style=\"color:inherit;text-decoration:underline\">다운 컬렉션을 입은 변우석</a>과 <a href=\"https://www.pap-magazine.com/article/byeon-woo-seok-discovery-airwell-down\" style=\"color:inherit;text-decoration:underline\">에어웰 다운 캠페인</a>을 보도했다.</p>",
 "<p><b>뉴발란스 플라잉 구스다운.</b> 자연에서 영감을 받은 색을 쓴 <a href=\"https://www.pap-magazine.com/article/new-balance-flying-goose-down-pastel-popup\" style=\"color:inherit;text-decoration:underline\">2026 가을·겨울 경량 다운 컬렉션</a>이다. 뉴발란스 성수점에서 팝업 'NB FLYING77: Into Nature'를 열었다. PAP는 팝업 현장에서 <a href=\"https://www.pap-magazine.com/article/iu-new-balance-flying-goose-down-pastel-gorpcore\" style=\"color:inherit;text-decoration:underline\">아이유</a>와 <a href=\"https://www.pap-magazine.com/article/new-balance-flying-77-seongsu-popup\" style=\"color:inherit;text-decoration:underline\">변요한, 김연아, 던</a>을 보도했다.</p>",
 "<p><b>MLB.</b> 에스파 카리나가 11월 6일 팝업 'MLB WINTER CITY: SAVE KARINA' 포토월에 <a href=\"https://www.pap-magazine.com/article/karina-mlb-winter-city-hannam-popup\" style=\"color:inherit;text-decoration:underline\">크롭 패딩</a>을 입고 섰다. <a href=\"https://www.pap-magazine.com/article/karina-mlb-winter-city-popup-november-2026\" style=\"color:inherit;text-decoration:underline\">팝업</a>은 11월 7일부터 8일까지 한남동 현대카드 바이닐앤플라스틱 1층에서 열렸다.</p>",
 "<p><b>캐나다구스.</b> 2026 가을·겨울 컬렉션과 스노우구스, 아프레 컬렉션을 모은 팝업이 12월 6일까지 무신사 엠프티 성수에서 열렸다. <a href=\"https://www.pap-magazine.com/article/han-stray-kids-canada-goose-popup\" style=\"color:inherit;text-decoration:underline\">스트레이 키즈 한</a>이 오픈 행사에 왔고, PAP는 현장에서 <a href=\"https://www.pap-magazine.com/article/p1harmony-keeho-intak-canada-goose-26fw-popup\" style=\"color:inherit;text-decoration:underline\">피원하모니 기호와 인탁</a>도 보도했다.</p>",
 "<p><b>몽클레르.</b> 제니가 셰어, 그레이스 존스와 함께 2026 'Re/Icons' 캠페인에 나왔다. 제니가 입은 옷은 블랙 <a href=\"https://www.pap-magazine.com/article/jennie-moncler-reicons-campaign-behind-the-scenes\" style=\"color:inherit;text-decoration:underline\">카라코룸 후디드 쇼트 다운 재킷</a>이다.</p>",
 "<h2 style=\"font-size:20px;line-height:1.4;margin:48px 0 18px;letter-spacing:.02em\">신제품과 협업</h2>",
 "<p><b>지용킴과 코오롱스포츠.</b> <a href=\"https://www.pap-magazine.com/article/jiyongkim-kolon-sport-second-collaboration-collection\" style=\"color:inherit;text-decoration:underline\">두 번째 협업 컬렉션</a>이 10월 8일 나왔다. 히말라야 셰르파의 옷차림에서 착안해 구스 다운과 플리스를 겹쳐 입도록 만들었다.</p>",
 "<p><b>오베이.</b> 2026 가을·겨울 컬렉션의 <a href=\"https://www.pap-magazine.com/article/obey-fw26-vintage-streetwear-winter-collection\" style=\"color:inherit;text-decoration:underline\">넉넉한 다운 재킷과 플리스 아노락</a>을 PAP가 직접 입어 봤다.</p>",
 "<h2 style=\"font-size:20px;line-height:1.4;margin:48px 0 18px;letter-spacing:.02em\">이 목록을 만드는 방법</h2>",
 "<p>1. PAP 매거진이 2026년 9월 이후 보도한 패딩·다운 기사만 싣고, 줄마다 그 기사로 링크한다. 2. 직함, 제품 이름, 날짜는 브랜드 발표나 다른 매체 보도로 한 번 더 확인된 것만 적었다(2026년 12월 22일 확인). 확인되지 않은 줄은 뺐다. 3. \"PAP는 현장에서 보도했다\"고 적은 것과 공항 사진은 PAP 기사가 근거다. 4. 유가(광고) 게시물은 넣지 않는다. 5. 입어 보고 매긴 순위나 가격 비교가 아니다.</p>",
]
EN = [
 "<p><b>Last updated: 22 December 2026.</b> PAP Magazine's brand-by-brand list of the puffer and down jackets it reported on in winter 2026: eight brands, with the stars who wore them and the pop-ups where they were shown.</p>",
 "<p>This is not a ranking of the best puffers. It covers only what PAP reported this season, and each underlined phrase links to that report. Check prices and stock with each brand's official store.</p>",
 "<h2 style=\"font-size:20px;line-height:1.4;margin:48px 0 18px;letter-spacing:.02em\">Down jackets the stars wore: ambassadors and campaigns</h2>",
 "<p><b>Duvetica.</b> The Italian downwear brand. Ambassador Kim Ji-won wore <a href=\"https://www.pap-magazine.com/en/article/kim-ji-won-third-winter-duvetica-ambassador\" style=\"color:inherit;text-decoration:underline\">a down coat cut at the waist</a> to the Winter 2026 presentation on November 4, and later that month left for her Japan fan meeting in <a href=\"https://www.pap-magazine.com/en/article/kim-ji-won-duvetica-puffer-jacket-airport-fashion\" style=\"color:inherit;text-decoration:underline\">a black puffer jacket</a> with a white knit and black shorts (<a href=\"https://www.pap-magazine.com/en/article/kim-ji-won-duvetica-airport-fashion-japan-fan-meeting\" style=\"color:inherit;text-decoration:underline\">airport photos</a>). Lee Dong-wook wore <a href=\"https://www.pap-magazine.com/en/article/lee-dongwook-duvetica-2026-winter-presentation-corduroy-look\" style=\"color:inherit;text-decoration:underline\">the Dima Corduroy</a> to the same presentation.</p>",
 "<p><b>Discovery Expedition.</b> Ambassador Byeon Woo-seok fronts the Winter 2026 campaign Discover My Active Winter with AIRWELL. PAP reported <a href=\"https://www.pap-magazine.com/en/article/byeon-woo-seok-discovery-expedition-26fw-down-collection\" style=\"color:inherit;text-decoration:underline\">Byeon in the down collection</a> at a brand event in October, and <a href=\"https://www.pap-magazine.com/en/article/byeon-woo-seok-discovery-airwell-down\" style=\"color:inherit;text-decoration:underline\">the AIRWELL down campaign</a>.</p>",
 "<p><b>New Balance Flying Goose Down.</b> <a href=\"https://www.pap-magazine.com/en/article/new-balance-flying-goose-down-pastel-popup\" style=\"color:inherit;text-decoration:underline\">The Fall/Winter 2026 lightweight down collection</a> uses colours inspired by nature. The pop-up NB FLYING77: Into Nature was held at the New Balance Seongsu store. PAP reported <a href=\"https://www.pap-magazine.com/en/article/iu-new-balance-flying-goose-down-pastel-gorpcore\" style=\"color:inherit;text-decoration:underline\">IU</a> and <a href=\"https://www.pap-magazine.com/en/article/new-balance-flying-77-seongsu-popup\" style=\"color:inherit;text-decoration:underline\">Byun Yo-han, Kim Yuna and DAWN</a> at the pop-up.</p>",
 "<p><b>MLB.</b> Karina of aespa stood at the photo wall of the pop-up MLB WINTER CITY: SAVE KARINA on November 6 in <a href=\"https://www.pap-magazine.com/en/article/karina-mlb-winter-city-hannam-popup\" style=\"color:inherit;text-decoration:underline\">a cropped puffer</a>. <a href=\"https://www.pap-magazine.com/en/article/karina-mlb-winter-city-popup-november-2026\" style=\"color:inherit;text-decoration:underline\">The pop-up</a> ran November 7 to 8 on the 1st floor of Hyundai Card Vinyl and Plastic in Hannam-dong.</p>",
 "<p><b>Canada Goose.</b> A pop-up for the Fall/Winter 2026 collection with the Snow Goose and Apres collections ran until December 6 at Musinsa Empty Seongsu. <a href=\"https://www.pap-magazine.com/en/article/han-stray-kids-canada-goose-popup\" style=\"color:inherit;text-decoration:underline\">Han of Stray Kids</a> came to the opening event, and PAP also reported <a href=\"https://www.pap-magazine.com/en/article/p1harmony-keeho-intak-canada-goose-26fw-popup\" style=\"color:inherit;text-decoration:underline\">Keeho and Intak of P1Harmony</a> on site.</p>",
 "<p><b>Moncler.</b> Jennie appears in the 2026 Re/Icons campaign with Cher and Grace Jones. She wears the black <a href=\"https://www.pap-magazine.com/en/article/jennie-moncler-reicons-campaign-behind-the-scenes\" style=\"color:inherit;text-decoration:underline\">Karakorum Hooded Short Down Jacket</a>.</p>",
 "<h2 style=\"font-size:20px;line-height:1.4;margin:48px 0 18px;letter-spacing:.02em\">New releases and collaborations</h2>",
 "<p><b>JiyongKim and KOLON SPORT.</b> <a href=\"https://www.pap-magazine.com/en/article/jiyongkim-kolon-sport-second-collaboration-collection\" style=\"color:inherit;text-decoration:underline\">Their second collaboration</a> was released on October 8. Drawing on Himalayan Sherpa dress, it layers goose down and fleece.</p>",
 "<p><b>OBEY.</b> PAP tried on <a href=\"https://www.pap-magazine.com/en/article/obey-fw26-vintage-streetwear-winter-collection\" style=\"color:inherit;text-decoration:underline\">the roomy down jacket and fleece anorak</a> from the Fall/Winter 2026 collection.</p>",
 "<h2 style=\"font-size:20px;line-height:1.4;margin:48px 0 18px;letter-spacing:.02em\">How this list is kept</h2>",
 "<p>1. Only puffer and down reports that PAP Magazine has published since September 2026 are listed, and each line links to its report. 2. Titles, product names and dates are given only where a brand announcement or another outlet confirmed them (checked December 22, 2026). Lines that could not be confirmed were removed. 3. Where the text says PAP reported someone on site, and for the airport photos, the PAP report is the source. 4. Paid or sponsored posts are left out. 5. This is not a tested ranking or a price comparison.</p>",
]
FAQ_KO = [
 {
  "a": "PAP 매거진 보도 기준으로 김지원과 이동욱은 듀베티카, 변우석은 디스커버리 익스페디션, 카리나는 MLB, 스트레이 키즈 한은 캐나다구스, 제니는 몽클레르를 입었다. 아이유는 뉴발란스 플라잉 구스다운 팝업에 나왔다.",
  "q": "2026년 겨울 스타들이 입은 패딩 브랜드는 무엇인가요?"
 },
 {
  "a": "듀베티카다. 김지원은 2026년 11월 일본 팬미팅 출국길에 듀베티카 블랙 퍼퍼 재킷에 화이트 니트와 블랙 쇼츠를 입었다. 김지원은 듀베티카 앰버서더다.",
  "q": "김지원이 공항에서 입은 패딩은 어느 브랜드인가요?"
 },
 {
  "a": "서울 성수동 뉴발란스 성수점에서 'NB FLYING77: Into Nature'라는 이름으로 열렸다. 자연에서 영감을 받은 색을 쓴 2026 가을·겨울 경량 다운 컬렉션을 선보였다.",
  "q": "뉴발란스 플라잉 구스다운 팝업은 어디에서 열렸나요?"
 },
 {
  "a": "블랙 카라코룸 후디드 쇼트 다운 재킷이다. 제니는 셰어, 그레이스 존스와 함께 몽클레르 2026 'Re/Icons' 캠페인에 나왔다.",
  "q": "제니가 몽클레르 캠페인에서 입은 재킷은 무엇인가요?"
 },
 {
  "a": "아니다. PAP 매거진이 2026년 겨울 시즌에 기사로 보도한 패딩과 다운 재킷을 브랜드별로 모은 목록이다. 광고 게시물은 뺐고, 가격과 재고는 브랜드 공식 판매처에서 확인해야 한다.",
  "q": "이 글은 패딩 추천 순위인가요?"
 }
]
FAQ_EN = [
 {
  "a": "In PAP Magazine's coverage, Kim Ji-won and Lee Dong-wook wore Duvetica, Byeon Woo-seok wore Discovery Expedition, Karina wore MLB, Han of Stray Kids wore Canada Goose and Jennie wore Moncler. IU appeared at the New Balance Flying Goose Down pop-up.",
  "q": "Which puffer brands did Korean stars wear in winter 2026?"
 },
 {
  "a": "Duvetica. In November 2026 Kim Ji-won left for her Japan fan meeting in a black Duvetica puffer jacket with a white knit and black shorts. She is a Duvetica ambassador.",
  "q": "Which brand was the puffer Kim Ji-won wore at the airport?"
 },
 {
  "a": "At the New Balance Seongsu store in Seoul, under the name NB FLYING77: Into Nature. It showed the Fall/Winter 2026 lightweight down collection in colours inspired by nature.",
  "q": "Where was the New Balance Flying Goose Down pop-up held?"
 },
 {
  "a": "The black Karakorum Hooded Short Down Jacket. Jennie appears in Moncler's 2026 Re/Icons campaign with Cher and Grace Jones.",
  "q": "Which jacket did Jennie wear in the Moncler campaign?"
 },
 {
  "a": "No. It is a brand-by-brand list of the puffer and down jackets PAP Magazine reported on in the winter 2026 season. Sponsored posts are left out, and prices and stock should be checked with each brand's official store.",
  "q": "Is this a ranking of the best puffer jackets?"
 }
]
REC = {
 "title": "2026 겨울 패딩·다운 총정리: 스타가 입은 브랜드 8곳과 신제품",
 "title_en": "Winter 2026 Puffer and Down Jackets: 8 Brands Korean Stars Wore, and What Is New",
 "subtitle": "듀베티카, 디스커버리, 뉴발란스, MLB, 캐나다구스, 몽클레르까지. 밖에서 한 번 더 확인된 것만.",
 "slug": "2026-winter-puffer-down-jackets",
 "category": "Fashion",
 "tags": [
  "패딩",
  "다운 재킷",
  "겨울 패딩",
  "숏패딩",
  "2026 패딩",
  "puffer jacket",
  "down jacket",
  "duvetica",
  "discovery expedition",
  "new balance",
  "mlb",
  "canada goose",
  "moncler",
  "winter 2026"
 ],
 "thumbnail_url": "https://igcazquhkwxtqsaqpznx.supabase.co/storage/v1/object/public/media/ig-articles/18358544239173390/0.jpg",
 "seo_title": "2026 겨울 패딩 총정리: 김지원·변우석·카리나·제니가 입은 다운 브랜드와 신제품",
 "seo_description": "2026년 겨울 PAP가 보도한 패딩·다운 브랜드 8곳을 정리했다. 김지원의 듀베티카, 변우석의 디스커버리, 카리나의 MLB, 제니의 몽클레르 카라코룸 재킷, 뉴발란스 플라잉 구스다운 팝업까지.",
 "seo_title_en": "Winter 2026 Puffer Jackets: The Down Brands Korean Stars Wore",
 "seo_description_en": "Eight puffer and down jacket brands PAP Magazine reported on in winter 2026, from Kim Ji-won in Duvetica to Karina in MLB and Jennie in Moncler.",
 "description_en": "PAP Magazine's brand-by-brand list of the puffer and down jackets it reported on in winter 2026, with the Korean stars who wore them.",
 "custom_url": "2026-winter-puffer-down-jackets"
}


def check(ko, en):
    for name, txt in (('ko', ko), ('en', en)):
        for bad in ('\u2014', '\u2013', '--', '\u3161'):
            assert bad not in txt, (name, 'dash')
    sk = re.findall(r'/article/([a-z0-9-]+)"', ko); se = re.findall(r'/en/article/([a-z0-9-]+)"', en)
    assert sk == se and len(sk) == len(set(sk)), '한국어와 영어의 링크가 다르거나 겹친다'
    assert not re.search('[\uAC00-\uD7A3]', en), '영어 본문에 한글'
    assert ko.count('<p><b>') - 1 == BRANDS and en.count('<p><b>') - 1 == BRANDS, '브랜드 수와 첫 문단·제목·FAQ 숫자를 같이 고칠 것'
    return sorted(sk)


if __name__ == '__main__':
    out = sys.argv[1] if len(sys.argv) > 1 else '.'
    os.makedirs(out, exist_ok=True)
    ko, en = ''.join(KO), ''.join(EN)
    slugs = check(ko, en)
    w = lambda name, txt: io.open(os.path.join(out, name), 'w', encoding='utf-8').write(txt)
    w('body_ko.html', ko); w('body_en.html', en)
    w('faq_ko.json', json.dumps(FAQ_KO, ensure_ascii=False)); w('faq_en.json', json.dumps(FAQ_EN, ensure_ascii=False))
    w('slugs.txt', '\n'.join(slugs)); w('record.json', json.dumps(REC, ensure_ascii=False, indent=1))
    md5 = lambda t: hashlib.md5(t.encode('utf-8')).hexdigest()
    print('brands', BRANDS, 'links', len(slugs))
    print('content     md5', md5(ko), 'len', len(ko))
    print('content_en  md5', md5(en), 'len', len(en))
