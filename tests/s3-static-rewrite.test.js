/**
 * AWS 해지 4단계: 정적 파일의 구 S3 주소가 Supabase 사본으로 바뀌었는지 (2026-11-28)
 *   ① 배포되는 frontend 파일에 남은 구 S3 이미지 주소는 '사본 없음(EXCLUDE)' 키뿐
 *   ② Supabase s3/ 주소는 전부 사본 목록(s3-legacy-keys.json)에 있는 키 — 없는 파일을 가리키지 않는다
 *   ③ S3 preconnect 는 정적 HTML·SSR 어디에도 없다
 *   ④ 바꾸기 함수: 예외 키는 그대로, 나머지는 호스트만 교체
 */
'use strict';
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
let pass = 0, fail = 0;
function t(n, c, d) { if (c) { pass++; console.log('  ✓', n); } else { fail++; console.log('  ✗', n); if (d !== undefined) console.log('     ', d); } }

const { rewrite, EXCLUDE, SUPA_BASE, SKIP_FILES } = require(path.join(ROOT, 'scripts', 'rewrite-s3-to-supabase.js'));
const KEYS = new Set(require(path.join(ROOT, 'api', '_data', 's3-legacy-keys.json')));
const files = execSync('git ls-files frontend', { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean)
  .filter((f) => !SKIP_FILES.has(f));   // 관리자 자리표시자(pap-admin.js)는 일부러 제외

console.log('\n[1] 남은 구 S3 주소는 사본 없는 키뿐');
const S3_RE = /https?:\/\/pap-korea-bucket\.s3\.ap-northeast-2\.amazonaws\.com\/([A-Za-z0-9._\-]+)/g;
const SUPA_RE = /https:\/\/igcazquhkwxtqsaqpznx\.supabase\.co\/storage\/v1\/object\/public\/media\/s3\/([A-Za-z0-9._\-]+)/g;
const left = [], badSupa = [];
let supaCount = 0;
for (const f of files) {
  let s; try { s = fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch (_) { continue; }
  let m;
  S3_RE.lastIndex = 0; while ((m = S3_RE.exec(s))) if (!EXCLUDE.has(m[1])) left.push(f + ' ' + m[1]);
  SUPA_RE.lastIndex = 0; while ((m = SUPA_RE.exec(s))) { supaCount++; if (!KEYS.has(m[1])) badSupa.push(f + ' ' + m[1]); }
}
t('사본이 있는 키는 구 S3 주소로 남지 않았다', left.length === 0, left.slice(0, 5));

console.log('\n[2] 바뀐 주소는 실제 사본이 있는 키');
t('Supabase s3/ 주소가 수천 개 있다', supaCount > 5000, supaCount);
t('사본 목록에 없는 키를 가리키지 않는다', badSupa.length === 0, badSupa.slice(0, 5));

console.log('\n[3] S3 preconnect 없음');
const pre = '<link rel="preconnect" href="https://pap-korea-bucket';
const preFiles = files.filter((f) => /\.html$/.test(f) && fs.readFileSync(path.join(ROOT, f), 'utf8').includes(pre));
t('정적 HTML', preFiles.length === 0, preFiles);
t('SSR(seoRenderer)', !fs.readFileSync(path.join(ROOT, 'api', '_lib', 'seoRenderer.js'), 'utf8').includes(pre));

console.log('\n[4] 바꾸기 함수');
const S3 = 'https://pap-korea-bucket.s3.ap-northeast-2.amazonaws.com/';
const dead = [...EXCLUDE][0];
const r = rewrite('<img src="' + S3 + 'a_1.jpg"><img src="' + S3 + dead + '">');
t('일반 키는 호스트만 교체', r.out.includes(SUPA_BASE + 'a_1.jpg'), r.out);
t('사본 없는 키는 그대로', r.out.includes(S3 + dead) && r.kept === 1 && r.replaced === 1, r);
const r2 = rewrite('<link rel="preconnect" href="https://pap-korea-bucket.s3.ap-northeast-2.amazonaws.com">\n<link rel="preconnect" href="https://igcazquhkwxtqsaqpznx.supabase.co">');
t('Supabase preconnect 가 있으면 S3 줄은 지운다', !r2.out.includes('pap-korea-bucket') && r2.out.split('supabase.co').length === 2, r2.out);
const r3 = rewrite('<link rel="preconnect" href="https://pap-korea-bucket.s3.ap-northeast-2.amazonaws.com">');
t('없으면 Supabase 로 바꾼다', r3.out === '<link rel="preconnect" href="https://igcazquhkwxtqsaqpznx.supabase.co">', r3.out);

console.log('\npassed: ' + pass + '   failed: ' + fail);
if (fail) { console.log('❌ s3-static-rewrite tests FAILED'); process.exit(1); }
console.log('✅ s3-static-rewrite tests passed');
