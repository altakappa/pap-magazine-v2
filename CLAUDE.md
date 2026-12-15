# CLAUDE.md — PAP_Magazine_Deploy 작업 규칙

이 저장소는 pap-magazine.com (Vercel 배포). 어떤 모델이든 코드 작업 전 이 파일과,
가능하면 볼트(PAP-Vault)의 `60_Agents/도메니코-설명서.md` · `60_Agents/작업-프로토콜.md`를 읽는다.

## 절대 규칙
1. **push 금지 — 커밋까지만.** 기본은 도메니코가 `PAP-푸시하기.command`로 직접 한다.
   클로드는 어떤 경우에도 `git push` 를 실행하지 않는다(작업 VM 은 GitHub 접속
   불가 + `.claude/hooks/block-push.sh` 로 이중 차단). 아래 두 예외는 **맥의
   LaunchAgent 가 대신 미는 것**이지 클로드가 미는 게 아니다.

   ▸ **예외 ㉠ (2026-09-05 도메니코 요청): 도메니코가 대화에서 시킨 푸시.**
     "내가 요청시 푸시를 클로드가 할수있게 변경해줘" — 계기는 모바일에서
     `PAP-푸시하기.command` 를 누를 방법이 없었던 것.
     방식: 커밋 후 `.autopush/request` 에 **두 줄**을 쓴다.

         1줄: 커밋 해시 (반드시 현재 HEAD)
         2줄: kind=요청

     `[auto-r&d]` 마커 검사만 면제되고 **나머지 안전핀은 그대로다**:
     해시가 HEAD 와 같아야 하고, 워킹트리가 깨끗해야 한다.
     특히 워킹트리 핀이 중요해졌다 — 마커 검사가 없으므로 다른 세션의
     미완성 작업을 쓸어가지 않게 막는 건 그 핀 하나다.
     **도메니코가 시키지 않았으면 이 경로를 쓰지 않는다.** 검증은 채팅 기록이
     하는 것이지 스크립트가 할 수 있는 일이 아니다.
     밀기 전에 `npm test` 전체를 돌리고, 무엇이 함께 올라가는지(다른 세션의
     커밋 포함) 먼저 보고한다.

   ▸ **예외 ㉢ (2026-09-25 도메니코 요청): 볼트(PAP-Vault)도 "푸시해줘" 로 올린다.**
     "볼트에도 푸시할 수 있게 변경해줘". 같은 LaunchAgent(com.pap.autopush)가 60초마다
     `scripts/vault-autopush.sh` 를 불러 볼트의 `.autopush/request`(1줄 HEAD 해시 · 2줄 `kind=요청`)를 처리한다.
     안전핀: 해시=HEAD · kind=요청 필수(자동 트랙 없음) · main 만 · **iCloud 껍데기 방지**
     (원격 대비 삭제 20개 초과 / 0바이트가 된 파일 5개 초과 / 파일 수 80% 미만이면 거부).
     워킹트리 청결 핀은 없다(옵시디언이 늘 파일을 고친다. push 는 커밋된 것만 올린다).
     볼트 커밋은 `git add -A` 금지 그대로: 파일 이름을 보고 골라 담는다(`_to_delete/`·비밀값 의심 제외).
     시험: `tests/vault-autopush.test.js` (임시 저장소 + 로컬 원격으로 실제 실행).

   ▸ **예외 ㉡ (2026-08-09 도메니코 명시 승인): 주간 성장 R&D 의 소형 개선.**
     아래 조건을 **전부** 충족할 때만 자동배포가 허용된다:
     (a) 성장 파이프라인 개선 소형 작업 — diff 300줄 이하, 주 1건
     (b) 금지 구역 미접촉: 결제(paddle·portone)·인증(auth)·삭제성 변경·DB 마이그레이션·
         env·발행 상태 변경·메일 실발송 로직·구독 게이트
     (c) npm test 전체 통과 (d) 커밋 메시지에 `[auto-r&d]` 마커
     ※ 2026-12-08 도메니코 승인: 금요일 **SEO·GEO 학습 루프**(예약 작업 "PAP SEO·GEO 학습 루프")도
       같은 조건 (a)~(d) 로 자동배포한다. 자동 트랙은 화요일 견고화·목요일 확장·금요일 SEO·GEO 셋이고,
       **트랙마다 주 1건**이다. 기준 문서: 볼트 `60_Agents/SEO-GEO-학습-루프.md`, 점수판: 마이그레이션 194.
     방식: 커밋 후 `.autopush/request` 에 커밋 해시 한 줄을 쓰면, 맥의 LaunchAgent
     (`scripts/autopush.sh`)가 3중 검증(해시 일치·마커·워킹트리 청결) 후 대신 push 한다.
     이 세 예외(㉠ 요청 · ㉡ auto-r&d · ㉢ 볼트 요청) 밖의 모든 작업은 종전대로 커밋까지만.
     ▸ 안전핀이 살아 있는지는 `tests/autopush-gate.test.js` 가 **실제로 스크립트를
     돌려서** 확인한다(임시 저장소 + 로컬 원격). 정규식으로 훑지 않는다.
     ▸ 자동 트랙(화·목)은 **`GROWTH-LEDGER.md`(성장 학습장, 저장소 루트)를 작업 전에 읽고,
     작업 후 한 줄을 append 한다** — 세션 간 학습 승계 장치. 판정 안 난 실험 위에
     같은 영역 실험을 쌓지 않는다.
2. 커밋 아이덴티티: `git -c user.name="ALTAKAPPA" -c user.email="contact@pap-magazine.com" commit`
   트레일러 필수:
   `Co-Authored-By: Claude <noreply@anthropic.com>` + `Claude-Session: (세션 링크)`
3. **비밀값 취급 금지.** 토큰·키·비밀번호는 도메니코가 콘솔에서 직접. Claude는 공개값만 입력.
4. DB 기사 INSERT는 `status='draft'`만. 발행 판단은 도메니코.
   ▸ **예외 (2026-12-07 도메니코 명시 승인): 참고 글.** AI·검색 인용용 정리 글은 Claude 가 발행·수정까지 한다.
     범위는 볼트 `45_Business/참고글-대장.md` 에 적힌 글뿐이다. 규칙 전문은 볼트 CLAUDE.md 「참고 글 발행 예외」.
     발행 전에 `threads_posts` 에 `status='skipped'` 행, `digest_kind='none'`, 빈 gallery 를 먼저 맞춘다(자동 게시 제외).

## 성장 헌법 (2026-08-08 — 도메니코 확정. 전문: 볼트 45_Business/PAP-성장-가이드라인.md)
1. 최종 도달점은 둘뿐: ① **PAP 인스타그램**(진성 한국인 유입·팔로워·인사이트 — 최우선)
   ② **PAP 웹사이트**(유료 구독자 증식 — 차순위). 그 외 모든 채널은 이 둘로 보내는 통로다.
2. 기능·콘텐츠·채널 작업 전 반드시 답하라: "두 도달점 중 어디로, 어떤 경로로 사람을
   보내는가? 무엇으로 측정되는가?" — 답 못 하면 만들지 않는다.
3. 외부 발신 링크는 전부 utm_source (x·ig·naver·kakao·newsletter·threads·tiktok·youtube).
   웹→IG 이동은 `/api/ig-out` 경유만.
4. 두 목표 충돌 시 인스타그램이 이긴다. 웹 체류를 위해 IG 전환 장치를 약화시키는 변경 금지.
5. 한국인 유입이 걸린 결정은 네이버·카카오·한국어 품질을 글로벌 채널보다 우선.
6. 부풀리기(이벤트·맞팔·비계측 유입) 구현 금지 — "진성" 정의 위반 + IG 도달률 훼손.
7. 유료 전환은 사다리 순서: 무로그인 좋아요 → 로그인 유인(댓글·다운로드) → 구독.
   첫 방문 결제 강요 UI 금지.
8. 두 도달점은 서로의 파이프(무한 구도): 웹→IG(ig-out)와 IG→웹(바이오·스토리, utm=ig)
   양방향을 모두 유지·강화. 한쪽을 위해 다른 쪽 장치를 제거하지 않는다.
9. 근거(2026-08-08): 웹→IG 16,016 vs 외부→웹 120 — 병목은 "외부→플라이휠 진입"과 "IG→웹".

## 배포 빈도 (2026-09-25 도메니코: "배포 하루상한 없애줘" — 하루 상한 폐지)

**하루 몇 번까지라는 상한은 없다.** 도메니코가 "푸시해줘" 하면 그날 몇 번째든 바로 올린다.
"오늘 상한을 넘었으니 내일 올리자"고 미루거나 막지 않는다.

그대로 남는 것 (상한이 아니라 습관):
1. auto-r&d 자동배포 트랙은 **트랙마다 주 1건**(화·목·금 셋, 위 절대 규칙 1 예외 ㉡). 이건 사람이 시키지 않은 자동 배포라서 별개다.
2. 한 작업 덩어리 안의 커밋은 끝날 때 한 번에 올리는 게 좋다(볼트 작업-프로토콜 5-1). 도메니코가 시키면 언제든 즉시.

배경(참고용 기록): 2026-08-11 실측에서 청구서의 51%가 빌드 비용이었다(하루 40건 배포, 그중 28건이
auto-r&d 미세조정 → 월 약 $459 추세, 3개월 평균 $43의 10배). 원인은 사람이 시킨 배포가 아니라
자동 트랙의 규칙 위반이었다. 근거: 볼트 `45_Business/PAP_Vercel_비용진단_2026-08-11.md`

## 코드 체크리스트
- `api/` 최상위 파일: `require('./_lib/...')` — `../_lib` 아님 (node --check는 이 오류를 못 잡는다)
- `pap-*.js` 등 프론트 JS 수정 시: 참조하는 HTML(10개)의 `?v=` 버전 올리기 (캐시버스트)
- **HTML 을 만드는 템플릿 문자열 안에 HTML 주석(`<!--`)을 쓰지 않는다.** 설명은 템플릿 밖 JS 주석으로.
  → 2026-09-01 사고: `<amp-story …>` 태그 속성 목록 한가운데에 설명 주석을 넣었더니, 파서가 주석 조각을
  불법 속성으로 읽고 `-->` 의 `>` 가 태그를 조기 종료시켜 `publisher-logo-src`·`poster-portrait-src` 가
  본문 텍스트로 새어 나갔다. GSC AMP 오류 WNC-10030322. `node --check` 도 `npm test` 도 통과했다 —
  **JS 문법 검사는 결과물 HTML 의 문법을 보지 않는다.** 존재 여부만 보는 테스트는 위치를 보장하지 않는다.
  기록: 볼트 `45_Business/사고-웹스토리-태그안-주석-2026-09-02.md`
- 수정 후 `npm test` — 하네스 **전부** 통과해야 커밋 (개수는 계속 늘어난다. 2026-08-03 기준 96개)
- **렌더링 결과(픽셀·글꼴·그림자·색 섞임)를 재는 테스트는 '내 맥에서 0개' 를 기준으로 쓰지 않는다.** 렌더러(sharp·canvas·폰트 힌팅)마다 값이 다르다. 비율 문턱(예: 0.5% 이하)으로 쓰거나, 아예 글자가 닿지 않는 영역만 재거나, 수치 대신 '있다/없다' 로 묻는다. 로컬 통과 → Vercel 빌드 관문에서만 실패하면 운영 배포가 막힌다. 2026-12-09 하루에 두 번(aeebcc5 분홍 픽셀 0개 / 1036e00 그림자 회색 픽셀 수) 같은 실수로 배포 실패.
- OAuth 성공 랜딩은 `api/_lib/oauthSuccess.js`의 `sendOAuthSuccessHtml()` 공용 헬퍼 사용 (Safari ITP 대응)
- 회원 등급 게이트 변경 시 3종(Free/Standard/Premium) + subscribe 9개 언어 문구 정합 확인
- **환경변수(env)를 바꾸면 — 추가·수정·삭제 모두 — 반드시 재배포한다.** Vercel은 env를 *빌드 시점*에 함수에 구워 넣는다. 설정 화면에서 지워도 이미 돌고 있는 배포는 옛 값을 그대로 쓴다. 코드가 안 바뀌었어도 Redeploy(빌드 캐시 끄기) 필요. → 2026-08-04 `SEO_TRANSLATE_KINDS` 삭제가 1시간 동안 먹지 않은 원인 (볼트 `45_Business/PAP_번역크론_독일어정지_2026-08-04.md`)

## UI 다국어 (2026-09-09, 도메니코 "모두 9개 언어 전부")
- data-i18n 이 없는 한글 텍스트는 `frontend/pap-ui-i18n.js` 가 `/i18n/ui/<page>.<lang>.json` 사전으로 바꾼다.
  공개 페이지에 새 한글 문구를 넣으면 **같은 문구를 그 페이지 사전 8개 언어 파일에도 넣어야** 한다.
  `tests/ui-i18n-coverage.test.js` 가 페이지의 한글 텍스트 노드 전부가 사전 키에 있는지 검사해 누락을 막는다.
- 번역 대상에서 빼려면 요소에 `translate="no"` 또는 `data-ui-i18n-skip`. 법률 페이지는 meta `data-legal="1"` (한국어 원문 구속력 안내).
- 사전을 고치면 각 페이지 `<meta name="pap-ui-i18n" data-v>` 와 스크립트 `?v=` 를 올린다(캐시버스트).
- **v3 (2026-09-10, 도메니코 "JS 가 동적으로 만드는 한글도 9개 언어, 단 하나도 남김 없이")**
  · 공용 사전 `/i18n/ui/_shared.<lang>.json` — pap-*.js 공용 스크립트·서버 응답 메시지(`res.json({error:'…'})`)·SSR 셸 문자열. 모든 페이지가 페이지 사전과 함께 읽는다.
  · 자리표시자 패턴 키 `"총 {0}장 중 {1}장이 더 있습니다"` — 런타임이 정규식으로 값을 잡아 되넣는다. 새 JS 문구가 변수를 이어 붙이면 사전 키도 그 모양으로 쓴다.
  · 부분 일치(짧은 문자열 ≤120자, 콘텐츠 영역 밖)는 마지막 수단. 기사·화보 본문(`article, .seo-body, #artDetailDesc …`)에는 쓰지 않는다 — 한국어 문장이 뒤섞인다.
  · `window._papUIL(ko,en)` 은 런타임이 사전 기반으로 교체한다. `alert/confirm/prompt` 메시지도 사전을 거친다.
  · SSR 셸(seoRenderer·contributorProfile·partners·brand·archive)에도 meta+스크립트가 배선돼 있다. `/stories/:slug`(AMP)는 스크립트 금지라 제외.
  · `{ko:'…',en:'…',…}` 미니 사전은 **8개 언어를 다 채운다**(de 만 빠져 영어로 떨어지던 사고). ko/en 두 줄짜리 블록 사전(pap-engage.js T 등)도 9개 언어.
  · 테스트(`tests/ui-i18n-coverage.test.js`)가 프론트 JS·인라인 스크립트·SSR·API 메시지의 한글 리터럴 조각이 사전에 있는지, 미니 사전에 빠진 언어가 없는지까지 검사한다(토크나이저 `tests/_lib/jsKoreanLiterals.js`, 의존성 없음).
  · 새 한글 문구를 JS 에 넣으면: 공용 스크립트/API 면 `_shared`, 페이지 인라인이면 그 페이지 사전 8개 파일에 같은 키를 넣는다. 번역은 세션에서 만든다(추출기 `_i18n_work/` 참고).

## 웹 전용 기사(web_only) 본문 끝 인스타 안내 (2026-12-14 도메니코)
웹 전용 기사는 PAP 인스타그램에 올라가지 않는다. 그래서 "사진·컷·세부 일정·소식을 PAP 인스타그램에서
이어서 볼 수 있다/이어 전한다/가까이 볼 수 있다" 처럼 인스타에 그 기사 내용이 있는 것처럼 쓰지 않는다.
'매일'도 넣지 않는다("매일만 빼줘"). 본문 마지막 질문 문단 다음, 출처 문단 앞에 아래 문단을 글자 그대로 하나만 넣는다.
- content: `<p>더 많은 패션·뷰티·셀럽 소식은 PAP 인스타그램 <a href="https://www.instagram.com/pap_magazine/" target="_blank" rel="noopener">@pap_magazine</a>에서 만날 수 있다.</p>`
- content_en: `<p>For more fashion, beauty and celebrity news, visit PAP on Instagram at <a href="https://www.instagram.com/pap_magazine/" target="_blank" rel="noopener">@pap_magazine</a>.</p>`
- 화면에는 이와 별도로 인스타 프로필 카드(frontend/pap-ig-card.js)가 자동으로 붙는다. 본문에 카드를 흉내 내지 않는다.

## 웹 전용 기사: 내려간 기사 다시 올리지 않기 (2026-12-15)
자동 발행 작업은 발행 전에 이 목록을 본다. 여기 있는 보도자료는 articles 에 없어도 "이미 처리한 소식"으로 보고 쓰지 않는다.
- 구스범스(GooseBumps) 신곡 〈DAMMIT〉 12/18 발매, EXEX(work@exex.kr) 보도자료. 12/15 발행 뒤 내려감
  (담당자가 앨범 커버가 엠바고 자료라고 알려옴). slug goosebumps-dammit-double-single-december-18. 다시 발행 금지.
  같은 소식의 후속 보도자료가 와도 자동 발행하지 않고 보고에만 "도메니코 판단 필요"로 남긴다.

## 배포 검증 (커밋→푸시 이후)
1. push 후 ~95초 대기 → Vercel 배포 READY 확인
2. 라이브에서 실제 동작 확인 (브라우저/HTTP) — "코드가 맞다"가 아니라 "라이브가 된다"까지
3. 중요 작업은 볼트 `45_Business/`에 날짜 파일로 기록

## 인프라 좌표
- **작업 폴더(유일): `/Users/pap/Documents/문서/PAP_Magazine_Deploy`.** `PAP-푸시하기.command` 가 푸시하는 곳이 여기다. `~/Downloads/PAP_Magazine_Deploy` 는 맥미니 이전 때 남은 옛 사본 — 여기에 커밋하면 GitHub·Vercel 에 절대 닿지 않는다. (2026-08-04 릴스 mp4 수정본이 그 사본에 갇혀 하루를 날렸다. 작업 시작 전 `pwd` 로 확인한다.)
- Vercel: project `prj_bJ4s6cgv7HbrDYYU0mu0B9xyl3n5` / team `team_EmYMio2vO29fe2ZFbeRJ2Nsi` (env 추가·수정·삭제 모두 재배포 필요 — 위 체크리스트 참조, Sensitive 값은 저장 후 읽기 불가)
- Supabase: `igcazquhkwxtqsaqpznx` (서버는 service_role)
- 결제: Paddle (plan_key는 premium_*/standard_* → base plan으로 정규화되어 profiles 저장)

## .claude/ 구조 (2026-07-12 추가)

- `.claude/rules/api.md` — api/** 작업 규칙 · `.claude/rules/frontend.md` — frontend/** 작업 규칙 (작업 전 해당 규칙 읽기)
- `.claude/agents/code-reviewer.md` — 읽기 전용 리뷰어 (커밋 전 "code-reviewer로 리뷰해줘")
- `.claude/commands/deploy-check.md` — /deploy-check 배포 검증
- `.claude/hooks/block-push.sh` + `settings.json` — **git push·rm -rf·파괴적 SQL을 기계적으로 차단** (문서 규칙의 강제 집행)
- 사업 판단·전략·기록은 이 저장소가 아니라 PAP-Vault(옵시디언)에 있다 — 중복 저장 금지
