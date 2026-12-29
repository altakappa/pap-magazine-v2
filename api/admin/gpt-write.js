/**
 * POST /api/admin/gpt-write — 예약 작업이 ChatGPT 에게 글을 맡기는 문 (2026-12-29 신설)
 *
 * 도메니코: "웹사이트 보도자료 기사는 챗지피티가 써줘".
 * 보도자료 기사는 맥 미니의 예약 작업(Claude)이 모으고 확인하고 발행한다. 그 작업은 OpenAI 키를
 * 갖고 있지 않고, 가져서도 안 된다(비밀값은 도메니코 몫). 그래서 글쓰기만 이 문으로 넘긴다.
 * 작업은 지시문(system)과 재료(user)를 보내고, ChatGPT 가 쓴 글을 돌려받는다.
 *
 * 누가 부를 수 있나: 서버의 Supabase 서비스 키를 Authorization: Bearer 로 보낸 호출만.
 * 맥 미니 .env.local 에 이미 있는 값이고, scripts/gpt-write.js 가 화면에 찍지 않고 읽어 쓴다.
 * 이 키를 가진 쪽은 원래 DB 전체를 쓸 수 있으므로 새로 여는 권한은 없다.
 *
 * Claude 로 돌리지 않는다. ChatGPT 가 실패하면 502 로 그렇다고 답한다.
 * "ChatGPT 가 썼다" 고 믿고 발행했는데 실제로는 다른 모델이 쓴 일을 만들지 않기 위해서다.
 * 실패했을 때 어떻게 할지는 부르는 쪽 규칙(저장소 CLAUDE.md)이 정한다.
 */
'use strict';

const { bearerOk } = require('../_lib/secretCompare');
const { askChatGpt } = require('../_lib/writer');

const MAX_IN = 200000;   // 글자. 보도자료 한 건과 지시문에는 넉넉하다

/**
 * 보낸 키가 이 프로젝트의 Supabase 서비스 키인지 Supabase 에 직접 물어본다 (2026-12-29).
 *
 * 첫 시험에서 401 이 났다. 맥 미니 .env.local 의 서비스 키는 새 모양(sb_secret_...)이고
 * 서버 환경변수 SUPABASE_SERVICE_KEY 는 다른 글자열이라 글자 비교로는 맞지 않는다. 둘 다 같은 프로젝트의
 * 진짜 서비스 키다. 그래서 글자가 다르면 그 키로 "관리자만 볼 수 있는 목록"(auth admin)을 한 번 열어 본다.
 * 서비스 키만 200 이 나온다(익명 키와 엉터리 키는 401). 답의 내용은 읽지 않는다.
 */
async function isServiceKey(token) {
  const base = String(process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  if (!base || typeof token !== 'string' || token.length < 20 || token.length > 4000 || /\s/.test(token)) return false;
  try {
    const r = await fetch(base + '/auth/v1/admin/users?page=1&per_page=1', {
      headers: { apikey: token, Authorization: 'Bearer ' + token },
      signal: AbortSignal.timeout(8000),
    });
    return r.status === 200;
  } catch (_) {
    return false;
  }
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'POST only' }); }
  const secret = process.env.SUPABASE_SERVICE_KEY || '';
  const auth = String(req.headers.authorization || '');
  const sameString = !!secret && bearerOk(auth, secret);
  const presented = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!sameString && !(await isServiceKey(presented))) return res.status(401).json({ error: 'unauthorized' });

  const b = (req.body && typeof req.body === 'object') ? req.body : {};
  const system = typeof b.system === 'string' ? b.system : '';
  const user = typeof b.user === 'string' ? b.user : '';
  const maxTokens = Math.max(200, Math.min(16000, Number(b.max_tokens) || 6000));
  if (!user.trim()) return res.status(400).json({ error: 'user 가 비었다' });
  if (system.length + user.length > MAX_IN) return res.status(413).json({ error: '너무 길다 (' + (system.length + user.length) + '자)' });

  const t0 = Date.now();
  try {
    const out = await askChatGpt({ system, user, maxTokens }, { signal: AbortSignal.timeout(100000) });
    console.log('[gpt-write] ok · ' + out.model + ' · ' + (Date.now() - t0) + 'ms · out=' + out.usage.output_tokens + ' · stop=' + out.stop);
    return res.status(200).json({ writer: 'openai', model: out.model, stop: out.stop, ms: Date.now() - t0, usage: out.usage, text: out.text });
  } catch (e) {
    const why = String((e && e.message) || e).slice(0, 300);
    console.warn('[gpt-write] 실패 · ' + (Date.now() - t0) + 'ms · ' + why);
    return res.status(502).json({ error: 'ChatGPT 가 쓰지 못했다', detail: why });
  }
};
