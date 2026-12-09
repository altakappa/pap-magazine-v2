/**
 * GET /api/admin/studio/config — 화면이 쓰는 브랜드·판형 표 (2026-12-07 신설)
 *
 * 브랜드 목록·기본값·게시 가능 여부를 서버가 내려 준다. 화면에 같은 표를
 * 다시 적지 않으려는 것이다 — 로고 비율 기본값이 두 군데 있으면 하나만 바뀐다.
 */
'use strict';

const { requireAdmin } = require('../../_lib/auth');
const { handleCors } = require('../../_lib/cors');
const { listBrands, listAspects, DEFAULT_BRAND, DEFAULT_ASPECT } = require('../../_lib/brandLayout');
const igPublish = require('../../_lib/igPublish');
const { listTemplates } = require('../../_lib/pageTemplates');

module.exports = async function handler(req, res) {
  if (handleCors(req, res)) return;
  if (req.method !== 'GET') return res.status(405).json({ message: 'Method not allowed' });

  const admin = await requireAdmin(req, res);
  if (!admin) return;

  return res.status(200).json({
    /* pages: 속지 · 마지막 장 틀(pageTemplates). 표지와 '사진만'은 화면이 따로 안다. */
    brands: listBrands().map((b) => ({ ...b, pages: listTemplates(b.key) })),
    aspects: listAspects(),
    defaultBrand: DEFAULT_BRAND,
    defaultAspect: DEFAULT_ASPECT,
    /* 토큰이 빠져 있으면 게시 버튼을 눌러도 500 이 난다 — 미리 알려 준다. */
    igConfigured: igPublish.isConfigured(),
  });
};
