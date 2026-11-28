#!/usr/bin/env node
/**
 * 정적 파일의 구 S3 이미지 주소 → Supabase 사본 주소 (AWS 해지 4단계, 2026-11-28)
 *
 * 3단계(이관 크론)가 api/_data/s3-legacy-keys.json 의 키를 media 버킷 s3/<같은 이름> 으로
 * 복사했다(2026-11-28 09:10 KST 완주 — 사본 5,500장). 그래서 여기서는 주소의 **앞부분만** 바꾼다.
 *
 *   https://pap-korea-bucket.s3.ap-northeast-2.amazonaws.com/<키>
 *   → https://igcazquhkwxtqsaqpznx.supabase.co/storage/v1/object/public/media/s3/<키>
 *
 * 예외: 사본을 못 만든 키(EXCLUDE — image_migration_failures 의 구 S3 주소, 2026-11-28 조회)는
 * 원래 주소 그대로 둔다. 403(원본 없음)·이미지 아님·초대형 GIF 들이다.
 * preconnect: 같은 파일에 Supabase preconnect 가 이미 있으면 S3 줄을 지우고, 없으면 Supabase 로 바꾼다.
 *
 * 실행: node scripts/rewrite-s3-to-supabase.js [--dry]
 */
'use strict';
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const S3_HOST = 'https://pap-korea-bucket.s3.ap-northeast-2.amazonaws.com';
const SUPA_HOST = 'https://igcazquhkwxtqsaqpznx.supabase.co';
const SUPA_BASE = SUPA_HOST + '/storage/v1/object/public/media/s3/';
const URL_RE = /https?:\/\/pap-korea-bucket\.s3\.ap-northeast-2\.amazonaws\.com\/([A-Za-z0-9._\-]+)/g;
const S3_PRECONNECT = '<link rel="preconnect" href="' + S3_HOST + '">';
const SUPA_PRECONNECT = '<link rel="preconnect" href="' + SUPA_HOST + '">';
/* 건너뛰는 파일: pap-admin.js 의 S3 주소는 관리자 화면 미리보기 자리표시자 1개다.
   JS 를 고치면 admin.html 의 ?v= 를 올려야 하는데, 그 버전 숫자는 다른 시험(news-tip)이
   고정해 두고 있다. 관리자 한 명이 가끔 보는 그림 하나라 비용 영향이 없어 그대로 둔다. */
const SKIP_FILES = new Set(['frontend/pap-admin.js']);

// 사본을 못 만든 키 — 원래 S3 주소 유지 (2026-11-28 image_migration_failures 조회, 49건)
const EXCLUDE = new Set([
  '0_24680e3c1b.jpg', '0_26dd80d71d.jpg', '0_5db3cb9e21.jpg', '0_7c51e2e23a.jpg', '0_7f51441b91.jpg',
  '0_a1b2c3d4e5.jpg', '0_a3b7c2d4e5.jpg', '0_a7b8c9d0e1.jpg', '0_a8fe31daf5.jpg', '0_b06ab786ca',
  '0_b2c3d4e5f6.jpg', '0_b8c9d0e1f2.jpg', '0_bed2e93076.jpg', '0_c1d2e3f4a5.jpg', '0_c31d25b5b2.jpg',
  '0_c3d4e5f6a7.jpg', '0_c6fccb6ddf.jpg', '0_d2e6ed2bd1.jpg', '0_d4e5f6a7b8.jpg', '0_e1e8aae0b5.jpg',
  '0_e5f6a7b8c9.jpg', '0_e9d3fb3b70.jpg', '0_f1e2d3c4b5.jpg', '0_f6a7b8c9d0.jpg', '00_aafc0b0b57.gif',
  '05_animation_67d6346c88.gif', '1_0_00_00_06_1dee38a0e5.jpg', '1_19da769b5d.4', '1_8f167e7591.gif',
  '11_0_e8763f81f0.gif', '12_0_490a9626c9.gif', '12_animation_795e83607e.gif', '16_7cb027729f',
  '19_107502692b', '2_1e3be510aa.gif', '2_ca0c48f2f1.gif', '3_0_55b1b1fa92.gif', '3_12b3399243.gif',
  '4_3f179090bb.gif', '4_eb2dad6887', '5_d9e0f93f67.gif', '6_3219ea17cc.gif', '67896789_7e06e5d4c3.png',
  '7_1c828c8727.gif', '8_bba252f6ca.gif', '9_9e56967c2b.gif', 'EDITORIAL_202097a982.gif',
  'Naevanualas_13_8cec9f4381', 'pap_og_default.jpg',
]);

function rewrite(text) {
  let replaced = 0, kept = 0;
  let out = text.replace(URL_RE, (m, key) => {
    if (EXCLUDE.has(key)) { kept++; return m; }
    replaced++;
    return SUPA_BASE + key;
  });
  let pre = 0;
  if (out.includes(S3_PRECONNECT)) {
    if (out.includes(SUPA_PRECONNECT)) {
      out = out.split(S3_PRECONNECT + '\n').join('').split(S3_PRECONNECT).join('');
    } else {
      out = out.split(S3_PRECONNECT).join(SUPA_PRECONNECT);
    }
    pre = 1;
  }
  return { out, replaced, kept, pre };
}

if (require.main === module) {
  const dry = process.argv.includes('--dry');
  const files = execSync('git ls-files frontend', { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);
  let total = 0, keptAll = 0, changed = 0, preAll = 0;
  for (const f of files) {
    const p = path.join(ROOT, f);
    let s;
    try { s = fs.readFileSync(p, 'utf8'); } catch (_) { continue; }
    if (SKIP_FILES.has(f) || !s.includes('pap-korea-bucket')) continue;
    const r = rewrite(s);
    total += r.replaced; keptAll += r.kept; preAll += r.pre;
    if (r.out !== s) { changed++; if (!dry) fs.writeFileSync(p, r.out); console.log((dry ? '[dry] ' : '') + f, '→', r.replaced, '개 교체', r.kept ? '(유지 ' + r.kept + ')' : '', r.pre ? '+preconnect' : ''); }
  }
  console.log('합계: 파일', changed, '· 주소 교체', total, '· 유지(사본 없음)', keptAll, '· preconnect', preAll);
}
module.exports = { rewrite, EXCLUDE, SUPA_BASE, URL_RE, SKIP_FILES };
