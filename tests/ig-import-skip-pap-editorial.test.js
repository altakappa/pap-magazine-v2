/**
 * 인스타 → 기사 수집이 우리 에디토리얼 게시물을 건너뛰는가 (2026-12-20)
 *
 * [배경] 에디터가 크레딧 줄을 빼고 캡션을 올리면 크레딧 개수 조건(role 4 + @ 5)에 안 걸려
 * 에디토리얼이 기사로 수집됐다: 12/08 '빛이 갈라지는 자리', 12/20 'These Women Are Always On My Mind'.
 * 검증: 실제 isLikelyEditorialCaption 에 실제 캡션 모양을 넣어 본다.
 */
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..');
function stub(rel, exportsObj) {
  const p = require.resolve(path.join(ROOT, rel));
  require.cache[p] = { id: p, filename: p, loaded: true, exports: exportsObj };
}
stub('api/_lib/supabase.js', { supabase: null, supabaseAdmin: {} });
const { isLikelyEditorialCaption } = require(path.join(ROOT, 'api/_lib/instagramImport.js'));
let pass = 0, fail = 0;
function t(n, c, d){ if(c){pass++;console.log('  ✓',n);} else {fail++;console.log('  ✗',n); if(d)console.log('     ',d);} }
console.log('\n=== 인스타 수집: PAP 에디토리얼 건너뛰기 ===');

const leaked = "아름다움은 하나의 형태에 머물지 않는다\n\n’These Women Are Always On My Mind‘ — PAP 매거진 오리지널 에디토리얼\nPublished by @kangdm\n\n한 여자의 얼굴 위로 다섯 아티스트의 손길이 겹쳐진다.";
t('12/20 실제 캡션(크레딧 줄 없음) → 에디토리얼로 판정', isLikelyEditorialCaption(leaked) === true);
t('"오리지널 에디토리얼" 한 줄만 있어도 에디토리얼', isLikelyEditorialCaption("'X' — PAP 매거진 오리지널 에디토리얼") === true);
t('"Published by @kangdm" 한 줄만 있어도 에디토리얼', isLikelyEditorialCaption('새 화보\nPublished by @kangdm') === true);
t('영문 "original editorial" 도', isLikelyEditorialCaption("'X' — PAP MAGAZINE ORIGINAL EDITORIAL") === true);

const news = "자우림의 연말 단독 콘서트 'MIDNIGHT EXPRESS 2026-2027' 서울 공연 첫날\n@jaurim_official";
t('일반 뉴스 캡션은 그대로 기사', isLikelyEditorialCaption(news) === false);
t('다른 사람 Published by 는 해당 없음', isLikelyEditorialCaption('Published by @someone_else 의 신간 소식') === false);
t('"에디토리얼" 단어만으로는 걸리지 않는다(뉴스에도 나옴)', isLikelyEditorialCaption('보그 에디토리얼에 등장한 배우 소식 @vogue') === false);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
