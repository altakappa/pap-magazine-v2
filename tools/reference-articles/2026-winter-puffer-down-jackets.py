# -*- coding: utf-8 -*-
"""참고 글 4편: 2026 겨울 패딩·다운 총정리 (스타가 입은 브랜드 10곳과 신제품)
기사 주소  https://www.pap-magazine.com/article/2026-winter-puffer-down-jackets
규칙 전문  볼트 CLAUDE.md 「참고 글 발행 예외」, 45_Business/참고글-대장.md

왜 있나
  "2026 패딩", "김지원 패딩", "카리나 패딩" 같은 말을 찾는 사람과 AI 에게, PAP 가 이번 겨울 보도한 패딩·다운을 한 장으로 답한다.
  추천 순위가 아니다. PAP 기사에 있는 것만 싣는다.

한 줄을 넣는 조건
  1. PAP 기사가 published 로 있고 줄마다 그 기사로 링크한다.
  2. 유가(광고) 기사는 넣지 않는다. 2026-12 판에서 뺀 것: 폴로 퍼퍼, MLB 커브패딩 캠페인(11/11), 듀베티카 화보(11/11),
     킴리박 서울, 디스커버리 캠페인(10/20, 9/9), 윌슨, 주우재·침착맨.
  3. 제품 이름과 직함은 기사에 적힌 그대로 쓴다. 앰버서더 세 줄(김지원 듀베티카, 변우석 디스커버리, 아이유 뉴발란스)은
     검색 결과에 같은 내용의 언론 보도가 있는 것까지만 확인했다(기사 본문은 열어 보지 않았다).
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
BRANDS = 10

KO = [
 "<p><b>마지막 업데이트: 2026년 12월 22일.</b> 2026년 겨울 PAP 매거진이 보도한 패딩과 다운 재킷을 브랜드별로 정리했다. 브랜드 10곳이고, 그 옷을 입은 스타와 팝업 소식을 함께 적었다.</p>",
 "<p>이 글은 패딩 추천 순위가 아니다. PAP가 이번 시즌 기사로 다룬 것만 모았고, 밑줄 친 글자를 누르면 그 기사로 간다. 가격과 재고는 브랜드 공식 판매처에서 확인하길 권한다.</p>",
 "<h2 style=\"font-size:20px;line-height:1.4;margin:48px 0 18px;letter-spacing:.02em\">스타가 입은 다운: 앰버서더와 캠페인</h2>",
 "<p><b>듀베티카.</b> 이탈리아 다운웨어 브랜드다. 앰버서더 김지원이 11월 4일 2026 윈터 프레젠테이션에서 <a href=\"https://www.pap-magazine.com/article/kim-ji-won-third-winter-duvetica-ambassador\" style=\"color:inherit;text-decoration:underline\">허리선을 살린 다운 코트</a>를 입었고, 같은 달 일본 팬미팅 출국길에는 <a href=\"https://www.pap-magazine.com/article/kim-ji-won-duvetica-puffer-jacket-airport-fashion\" style=\"color:inherit;text-decoration:underline\">블랙 퍼퍼 재킷</a>에 화이트 니트와 블랙 쇼츠를 입었다(<a href=\"https://www.pap-magazine.com/article/kim-ji-won-duvetica-airport-fashion-japan-fan-meeting\" style=\"color:inherit;text-decoration:underline\">출국 현장 사진</a>). 이동욱은 같은 프레젠테이션에서 <a href=\"https://www.pap-magazine.com/article/lee-dongwook-duvetica-2026-winter-presentation-corduroy-look\" style=\"color:inherit;text-decoration:underline\">'디마 코듀로이'</a>를 입었다.</p>",
 "<p><b>디스커버리 익스페디션.</b> 앰버서더 변우석이 10월 'DISCOVERY WINTER BASE CAMP' 행사에서 <a href=\"https://www.pap-magazine.com/article/byeon-woo-seok-discovery-expedition-26fw-down-collection\" style=\"color:inherit;text-decoration:underline\">2026 가을·겨울 다운 컬렉션</a>을 입었다. 가볍게 입는 <a href=\"https://www.pap-magazine.com/article/byeon-woo-seok-discovery-airwell-down\" style=\"color:inherit;text-decoration:underline\">'에어웰(AIRWELL)' 다운 재킷</a> 캠페인도 변우석이 맡았다.</p>",
 "<p><b>뉴발란스 플라잉 구스다운.</b> <a href=\"https://www.pap-magazine.com/article/new-balance-flying-goose-down-pastel-popup\" style=\"color:inherit;text-decoration:underline\">2026 가을·겨울 컬렉션</a>은 자연에서 가져온 파스텔 색이 특징이고 경량, 헤비, 우먼 경량 세 가지로 나온다. 성수 팝업 'NB FLYING77: Into Nature'에는 <a href=\"https://www.pap-magazine.com/article/iu-new-balance-flying-goose-down-pastel-gorpcore\" style=\"color:inherit;text-decoration:underline\">앰버서더 아이유</a>가 나왔고, <a href=\"https://www.pap-magazine.com/article/new-balance-flying-77-seongsu-popup\" style=\"color:inherit;text-decoration:underline\">변요한, 김연아, 던</a>도 참석했다.</p>",
 "<p><b>엄브로.</b> 엔시티 위시와 <a href=\"https://www.pap-magazine.com/article/nct-wish-umbro-winter-campaign-2026\" style=\"color:inherit;text-decoration:underline\">2026 윈터 헤비다운 캠페인</a>을 냈다. 엑스레이 머스코비 덕다운, 블랭킷 후드형 머스코비 덕다운, 플라이트 숏 머스코비 덕다운, 에어리움 후드형 구스 헤비다운 네 가지다.</p>",
 "<p><b>MLB 커브패딩.</b> 에스파 카리나가 11월 한남동 팝업 'MLB WINTER CITY: SAVE KARINA'에서 <a href=\"https://www.pap-magazine.com/article/karina-mlb-winter-city-hannam-popup\" style=\"color:inherit;text-decoration:underline\">커브패딩과 미야옹 비니</a>를 입었다. <a href=\"https://www.pap-magazine.com/article/karina-mlb-winter-city-popup-november-2026\" style=\"color:inherit;text-decoration:underline\">팝업</a>은 11월 7일부터 8일까지 현대카드 바이닐앤플라스틱에서 열렸다.</p>",
 "<p><b>캐나다구스.</b> 하이더 아커만이 맡은 2026 가을·겨울 컬렉션과 스노우구스 캡슐 컬렉션 팝업에 <a href=\"https://www.pap-magazine.com/article/han-stray-kids-canada-goose-popup\" style=\"color:inherit;text-decoration:underline\">스트레이 키즈 한</a>, <a href=\"https://www.pap-magazine.com/article/p1harmony-keeho-intak-canada-goose-26fw-popup\" style=\"color:inherit;text-decoration:underline\">피원하모니 기호와 인탁</a>이 다녀갔다. 한은 화이트 후디에 블루 패딩을 입었다.</p>",
 "<p><b>몽클레르.</b> 제니가 2026 'Re/Icons' 캠페인에서 1954년 히말라야 원정용으로 만든 <a href=\"https://www.pap-magazine.com/article/jennie-moncler-reicons-campaign-behind-the-scenes\" style=\"color:inherit;text-decoration:underline\">카라코룸 재킷</a>을 화이트 니트 후디, 다운 베스트와 겹쳐 입었다.</p>",
 "<h2 style=\"font-size:20px;line-height:1.4;margin:48px 0 18px;letter-spacing:.02em\">신제품과 협업</h2>",
 "<p><b>헬리녹스 웨어 이클립스 다운.</b> 이클립스 팩 다운 자켓, 제로 솔라 다운, 이클립스 볼륨 다운 자켓이 나왔다. 11월 18일부터 29일까지 잠실 롯데월드몰 1층에서 <a href=\"https://www.pap-magazine.com/article/helinox-wear-eclipse-down-popup-jamsil-lotte-world-mall\" style=\"color:inherit;text-decoration:underline\">팝업</a>을 열었고, 다크 브라운과 다크 오렌지는 팝업 한정 색이었다.</p>",
 "<p><b>지용킴과 코오롱스포츠.</b> <a href=\"https://www.pap-magazine.com/article/jiyongkim-kolon-sport-second-collaboration-collection\" style=\"color:inherit;text-decoration:underline\">두 번째 협업 컬렉션</a>이 10월 8일 나왔다. 히말라야 셰르파에서 착안해 구스 다운과 플리스에 겹쳐 입기와 가먼트 워싱을 더했다.</p>",
 "<p><b>오베이.</b> 2026 가을·겨울 컬렉션의 <a href=\"https://www.pap-magazine.com/article/obey-fw26-vintage-streetwear-winter-collection\" style=\"color:inherit;text-decoration:underline\">넉넉한 다운 재킷과 플리스 아노락</a>을 PAP가 직접 입어 봤다.</p>",
 "<h2 style=\"font-size:20px;line-height:1.4;margin:48px 0 18px;letter-spacing:.02em\">이 목록을 만드는 방법</h2>",
 "<p>1. PAP 매거진이 2026년 9월 이후 보도한 패딩·다운 기사만 싣고, 줄마다 그 기사로 링크한다. 2. 유가(광고) 게시물은 넣지 않는다. 3. 제품 이름과 직함은 기사에 적힌 그대로 쓴다. 4. 입어 보고 매긴 순위나 가격 비교가 아니다. 5. 시즌이 끝날 때까지 새 기사가 나오면 줄을 더한다.</p>",
]
EN = [
 "<p><b>Last updated: 22 December 2026.</b> PAP Magazine's brand-by-brand list of the puffer and down jackets it reported on in winter 2026: ten brands, with the stars who wore them and the pop-ups where they were shown.</p>",
 "<p>This is not a ranking of the best puffers. It covers only what PAP reported this season, and each underlined phrase links to that report. Check prices and stock with each brand's official store.</p>",
 "<h2 style=\"font-size:20px;line-height:1.4;margin:48px 0 18px;letter-spacing:.02em\">Down jackets the stars wore: ambassadors and campaigns</h2>",
 "<p><b>Duvetica.</b> The Italian downwear brand. Ambassador Kim Ji-won wore <a href=\"https://www.pap-magazine.com/en/article/kim-ji-won-third-winter-duvetica-ambassador\" style=\"color:inherit;text-decoration:underline\">a down coat cut at the waist</a> to the Winter 2026 presentation on November 4, and later that month left for her Japan fan meeting in <a href=\"https://www.pap-magazine.com/en/article/kim-ji-won-duvetica-puffer-jacket-airport-fashion\" style=\"color:inherit;text-decoration:underline\">a black puffer jacket</a> with a white knit and black shorts (<a href=\"https://www.pap-magazine.com/en/article/kim-ji-won-duvetica-airport-fashion-japan-fan-meeting\" style=\"color:inherit;text-decoration:underline\">airport photos</a>). Lee Dong-wook wore <a href=\"https://www.pap-magazine.com/en/article/lee-dongwook-duvetica-2026-winter-presentation-corduroy-look\" style=\"color:inherit;text-decoration:underline\">the Dima Corduroy</a> to the same presentation.</p>",
 "<p><b>Discovery Expedition.</b> Ambassador Byeon Woo-seok wore <a href=\"https://www.pap-magazine.com/en/article/byeon-woo-seok-discovery-expedition-26fw-down-collection\" style=\"color:inherit;text-decoration:underline\">the Fall/Winter 2026 down collection</a> at the DISCOVERY WINTER BASE CAMP event in October. He also fronts the campaign for <a href=\"https://www.pap-magazine.com/en/article/byeon-woo-seok-discovery-airwell-down\" style=\"color:inherit;text-decoration:underline\">the lightweight AIRWELL down jacket</a>.</p>",
 "<p><b>New Balance Flying Goose Down.</b> <a href=\"https://www.pap-magazine.com/en/article/new-balance-flying-goose-down-pastel-popup\" style=\"color:inherit;text-decoration:underline\">The Fall/Winter 2026 collection</a> comes in nature-inspired pastels and three lines: lightweight, heavy and women's lightweight. At the Seongsu pop-up NB FLYING77: Into Nature, <a href=\"https://www.pap-magazine.com/en/article/iu-new-balance-flying-goose-down-pastel-gorpcore\" style=\"color:inherit;text-decoration:underline\">ambassador IU</a> appeared, and <a href=\"https://www.pap-magazine.com/en/article/new-balance-flying-77-seongsu-popup\" style=\"color:inherit;text-decoration:underline\">Byun Yo-han, Kim Yuna and DAWN</a> attended.</p>",
 "<p><b>Umbro.</b> Released <a href=\"https://www.pap-magazine.com/en/article/nct-wish-umbro-winter-campaign-2026\" style=\"color:inherit;text-decoration:underline\">its Winter 2026 heavy down campaign</a> with NCT WISH. Four styles: the X-Ray Muscovy duck down, the blanket-hood Muscovy duck down, the Flight short Muscovy duck down and the Airium hooded goose heavy down.</p>",
 "<p><b>MLB Curve Puffer.</b> Karina of aespa wore <a href=\"https://www.pap-magazine.com/en/article/karina-mlb-winter-city-hannam-popup\" style=\"color:inherit;text-decoration:underline\">the Curve Puffer with the Meow beanie</a> at the Hannam-dong pop-up MLB WINTER CITY: SAVE KARINA in November. <a href=\"https://www.pap-magazine.com/en/article/karina-mlb-winter-city-popup-november-2026\" style=\"color:inherit;text-decoration:underline\">The pop-up</a> ran November 7 to 8 at Hyundai Card Vinyl and Plastic.</p>",
 "<p><b>Canada Goose.</b> <a href=\"https://www.pap-magazine.com/en/article/han-stray-kids-canada-goose-popup\" style=\"color:inherit;text-decoration:underline\">Han of Stray Kids</a> and <a href=\"https://www.pap-magazine.com/en/article/p1harmony-keeho-intak-canada-goose-26fw-popup\" style=\"color:inherit;text-decoration:underline\">Keeho and Intak of P1Harmony</a> visited the pop-up for the Fall/Winter 2026 collection by Haider Ackermann and the Snow Goose capsule. Han wore a blue puffer over a white hoodie.</p>",
 "<p><b>Moncler.</b> In the 2026 Re/Icons campaign Jennie wore <a href=\"https://www.pap-magazine.com/en/article/jennie-moncler-reicons-campaign-behind-the-scenes\" style=\"color:inherit;text-decoration:underline\">the Karakorum jacket</a>, first made for a 1954 Himalayan expedition, layered with a white knit hoodie and a down vest.</p>",
 "<h2 style=\"font-size:20px;line-height:1.4;margin:48px 0 18px;letter-spacing:.02em\">New releases and collaborations</h2>",
 "<p><b>Helinox Wear Eclipse Down.</b> The Eclipse Pack down jacket, the Zero Solar down and the Eclipse Volume down jacket. <a href=\"https://www.pap-magazine.com/en/article/helinox-wear-eclipse-down-popup-jamsil-lotte-world-mall\" style=\"color:inherit;text-decoration:underline\">A pop-up</a> ran November 18 to 29 on the 1st floor of Lotte World Mall in Jamsil, where dark brown and dark orange were sold as pop-up-only colours.</p>",
 "<p><b>JiyongKim and KOLON SPORT.</b> <a href=\"https://www.pap-magazine.com/en/article/jiyongkim-kolon-sport-second-collaboration-collection\" style=\"color:inherit;text-decoration:underline\">Their second collaboration</a> was released on October 8. Drawing on Himalayan Sherpa dress, it adds layering and garment washing to goose down and fleece.</p>",
 "<p><b>OBEY.</b> PAP tried on <a href=\"https://www.pap-magazine.com/en/article/obey-fw26-vintage-streetwear-winter-collection\" style=\"color:inherit;text-decoration:underline\">the roomy down jacket and fleece anorak</a> from the Fall/Winter 2026 collection.</p>",
 "<h2 style=\"font-size:20px;line-height:1.4;margin:48px 0 18px;letter-spacing:.02em\">How this list is kept</h2>",
 "<p>1. Only puffer and down reports that PAP Magazine has published since September 2026 are listed, and each line links to its report. 2. Paid or sponsored posts are left out. 3. Product names and titles are written as they appear in the reports. 4. This is not a tested ranking or a price comparison. 5. New reports are added until the season ends.</p>",
]
FAQ_KO = [
 {
  "a": "PAP 매거진 보도 기준으로 김지원과 이동욱은 듀베티카, 변우석은 디스커버리 익스페디션, 아이유는 뉴발란스 플라잉 구스다운, 카리나는 MLB 커브패딩, 스트레이 키즈 한은 캐나다구스, 제니는 몽클레르, 엔시티 위시는 엄브로 헤비다운을 입었다.",
  "q": "2026년 겨울 스타들이 입은 패딩 브랜드는 무엇인가요?"
 },
 {
  "a": "듀베티카다. 김지원은 2026년 11월 일본 팬미팅 출국길에 듀베티카 블랙 퍼퍼 재킷에 화이트 니트와 블랙 쇼츠를 입었다. 김지원은 듀베티카 앰버서더다.",
  "q": "김지원이 공항에서 입은 패딩은 어느 브랜드인가요?"
 },
 {
  "a": "경량, 헤비, 우먼 경량 세 가지 라인으로 나온다. 자연에서 가져온 파스텔 색이 특징이고, 성수 팝업 'NB FLYING77: Into Nature'에서 공개됐다. 앰버서더는 아이유다.",
  "q": "뉴발란스 플라잉 구스다운 2026 가을·겨울 컬렉션은 어떻게 나오나요?"
 },
 {
  "a": "네 가지다. 엑스레이 머스코비 덕다운, 블랭킷 후드형 머스코비 덕다운, 플라이트 숏 머스코비 덕다운, 에어리움 후드형 구스 헤비다운이다. 캠페인 모델은 엔시티 위시다.",
  "q": "엄브로 2026 윈터 헤비다운에는 어떤 제품이 있나요?"
 },
 {
  "a": "아니다. PAP 매거진이 2026년 겨울 시즌에 기사로 보도한 패딩과 다운 재킷을 브랜드별로 모은 목록이다. 광고 게시물은 뺐고, 가격과 재고는 브랜드 공식 판매처에서 확인해야 한다.",
  "q": "이 글은 패딩 추천 순위인가요?"
 }
]
FAQ_EN = [
 {
  "a": "In PAP Magazine's coverage, Kim Ji-won and Lee Dong-wook wore Duvetica, Byeon Woo-seok wore Discovery Expedition, IU wore New Balance Flying Goose Down, Karina wore the MLB Curve Puffer, Han of Stray Kids wore Canada Goose, Jennie wore Moncler and NCT WISH wore Umbro heavy down.",
  "q": "Which puffer brands did Korean stars wear in winter 2026?"
 },
 {
  "a": "Duvetica. In November 2026 Kim Ji-won left for her Japan fan meeting in a black Duvetica puffer jacket with a white knit and black shorts. She is a Duvetica ambassador.",
  "q": "Which brand was the puffer Kim Ji-won wore at the airport?"
 },
 {
  "a": "Three lines: lightweight, heavy and women's lightweight, in nature-inspired pastel colours. It was shown at the Seongsu pop-up NB FLYING77: Into Nature. The ambassador is IU.",
  "q": "What is in the New Balance Flying Goose Down Fall/Winter 2026 collection?"
 },
 {
  "a": "Four: the X-Ray Muscovy duck down, the blanket-hood Muscovy duck down, the Flight short Muscovy duck down and the Airium hooded goose heavy down. The campaign features NCT WISH.",
  "q": "Which styles are in Umbro's Winter 2026 heavy down line?"
 },
 {
  "a": "No. It is a brand-by-brand list of the puffer and down jackets PAP Magazine reported on in the winter 2026 season. Sponsored posts are left out, and prices and stock should be checked with each brand's official store.",
  "q": "Is this a ranking of the best puffer jackets?"
 }
]
REC = {
 "title": "2026 겨울 패딩·다운 총정리: 스타가 입은 브랜드 10곳과 신제품",
 "title_en": "Winter 2026 Puffer and Down Jackets: 10 Brands Korean Stars Wore, and What Is New",
 "subtitle": "듀베티카, 디스커버리, 뉴발란스, 엄브로, MLB, 캐나다구스, 몽클레르까지. PAP 보도 기준.",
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
  "umbro",
  "winter 2026"
 ],
 "thumbnail_url": "https://igcazquhkwxtqsaqpznx.supabase.co/storage/v1/object/public/media/ig-articles/18358544239173390/0.jpg",
 "seo_title": "2026 겨울 패딩 총정리: 김지원·변우석·아이유·카리나가 입은 다운 브랜드와 신제품",
 "seo_description": "2026년 겨울 PAP가 보도한 패딩·다운 브랜드 10곳을 정리했다. 김지원의 듀베티카, 변우석의 디스커버리, 아이유의 뉴발란스 플라잉 구스다운, 카리나의 MLB 커브패딩, 엄브로 헤비다운 네 가지까지.",
 "seo_title_en": "Winter 2026 Puffer Jackets: The Down Brands Korean Stars Wore",
 "seo_description_en": "Ten puffer and down jacket brands PAP Magazine reported on in winter 2026, from Kim Ji-won in Duvetica to Karina in MLB and IU in New Balance.",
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
