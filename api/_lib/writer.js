/**
 * 글쓰기 호출을 ChatGPT(OpenAI API)로 보낸다 (2026-12-29 신설).
 *
 * 도메니코: "기사나, 서브미션 인스타캡션, 글을 쓰는 모든 부분에 대해서 api연결을 통해
 * chatgpt에서 이루어지게 해줘". 범위는 웹사이트가 스스로 쓰는 글만(화보 소개 글·인스타 캡션,
 * 인스타 게시물 → 기사, 소셜 문구, FAQ, 뉴스레터, 네이버 초안, 제목·본문 보강),
 * 모델은 gpt-6.2-sol 로 골랐다. 번역·심사·분류·감시는 그대로 Claude 다.
 *
 * 방식: 글쓰기 호출부는 지금까지 Claude Messages API 모양으로 요청을 만들고 그 모양의
 * 답을 읽는다(claudeText, toolInput, stop_reason). 호출부를 다 뜯어고치는 대신 이 파일이
 * 중간에서 통역한다. 호출부는 fetch 를 writerFetch 로만 바꾼다.
 *   Claude 모양 요청 → OpenAI Chat Completions 요청 → 답을 다시 Claude 모양으로.
 *
 * 안전핀
 *  · OPENAI_API_KEY 가 없으면 예전처럼 Claude 로 간다(테스트·로컬 포함).
 *  · OpenAI 가 실패하면(HTTP 오류, 빈 답, 바꿀 수 없는 요청 모양) 같은 요청을 Claude 로
 *    다시 보낸다. 글이 안 나오는 것보다 Claude 가 쓰는 편이 낫다. 로그에 이유를 남긴다.
 *  · 되돌리기: Vercel 환경변수 WRITER_PROVIDER=anthropic 한 줄이면 전부 Claude 로 돌아간다.
 *  · 모델 바꾸기: OPENAI_WRITER_MODEL. 생각 세기: OPENAI_WRITER_EFFORT(기본 low, 'off' 면 안 보냄).
 *
 * 모델·요청 모양 출처 (2026-12-29 확인)
 *   https://developers.openai.com/api/docs/models/gpt-6.2-sol
 *   https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create/
 *  · 출력 상한은 max_completion_tokens. 이 값에는 모델이 속으로 생각하는 토큰도 들어가므로
 *    호출부가 정한 max_tokens 를 그대로 쓰면 글이 나오기 전에 상한에 닿을 수 있다. 그래서 넉넉히 준다.
 *  · temperature 는 보내지 않는다(이 계열은 기본값만 받는 경우가 있다. 호출부도 쓰지 않는다).
 *  · reasoning_effort 는 low 로 보낸다. 소셜 문구 호출부의 제한 시간이 25초라 빨라야 한다.
 *    모델이 이 값을 거절(400)하면 그 뒤로는 빼고 보낸다.
 */
'use strict';

const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages';
const OPENAI_URL = 'https://api.openai.com/v1/chat/completions';
const DEFAULT_WRITER_MODEL = 'gpt-6.2-sol';
const MAX_OUT = 128000;

let _effortRejected = false;

function writerProvider() {
  const p = String(process.env.WRITER_PROVIDER || 'openai').trim().toLowerCase();
  if (p === 'anthropic' || p === 'claude') return 'anthropic';
  return process.env.OPENAI_API_KEY ? 'openai' : 'anthropic';
}

function writerModel() {
  return String(process.env.OPENAI_WRITER_MODEL || '').trim() || DEFAULT_WRITER_MODEL;
}

function _effort() {
  if (_effortRejected) return '';
  const e = String(process.env.OPENAI_WRITER_EFFORT || 'low').trim().toLowerCase();
  return (e === 'off' || e === 'default') ? '' : e;
}

function _systemText(system) {
  if (!system) return '';
  if (typeof system === 'string') return system;
  if (Array.isArray(system)) {
    return system.map((b) => (b && typeof b.text === 'string') ? b.text : '').filter(Boolean).join('\n\n');
  }
  return '';
}

function _content(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) throw new Error('모르는 content 모양');
  const out = [];
  for (const b of content) {
    if (!b) continue;
    if (b.type === 'text' && typeof b.text === 'string') {
      out.push({ type: 'text', text: b.text });
    } else if (b.type === 'image' && b.source && b.source.type === 'base64' && b.source.data) {
      out.push({ type: 'image_url', image_url: { url: 'data:' + (b.source.media_type || 'image/jpeg') + ';base64,' + b.source.data } });
    } else if (b.type === 'image' && b.source && b.source.type === 'url' && b.source.url) {
      out.push({ type: 'image_url', image_url: { url: b.source.url } });
    } else {
      throw new Error('바꿀 수 없는 칸: ' + (b.type || '?'));
    }
  }
  return out;
}

/** Claude Messages 요청 본문 → OpenAI Chat Completions 요청 본문. 못 바꾸면 던진다. */
function toOpenAiBody(a) {
  if (!a || !Array.isArray(a.messages) || !a.messages.length) throw new Error('messages 없음');
  const messages = [];
  const sys = _systemText(a.system);
  if (sys) messages.push({ role: 'developer', content: sys });
  for (const m of a.messages) {
    if (!m || (m.role !== 'user' && m.role !== 'assistant')) throw new Error('모르는 role');
    messages.push({ role: m.role, content: _content(m.content) });
  }
  if (messages[messages.length - 1].role === 'assistant') throw new Error('prefill 은 바꿀 수 없음');
  const want = Math.max(1, Number(a.max_tokens) || 1024);
  const body = {
    model: writerModel(),
    messages,
    max_completion_tokens: Math.min(MAX_OUT, want * 2 + 4000),
  };
  const eff = _effort();
  if (eff) body.reasoning_effort = eff;
  if (Array.isArray(a.tools) && a.tools.length) {
    body.tools = a.tools.map((t) => ({
      type: 'function',
      function: {
        name: t.name,
        description: t.description || '',
        parameters: t.input_schema || { type: 'object', properties: {} },
      },
    }));
    const tc = a.tool_choice || {};
    if (tc.type === 'tool' && tc.name) body.tool_choice = { type: 'function', function: { name: tc.name } };
    else if (tc.type === 'any') body.tool_choice = 'required';
    else body.tool_choice = 'auto';
  }
  return body;
}

/** OpenAI 답 → Claude Messages 답 모양. 글자도 도구 호출도 없으면 던진다. */
function toClaudeJson(o) {
  const ch = o && Array.isArray(o.choices) ? o.choices[0] : null;
  const msg = ch && ch.message;
  if (!msg) throw new Error('choices 없음');
  const content = [];
  let text = '';
  if (typeof msg.content === 'string') text = msg.content;
  else if (Array.isArray(msg.content)) text = msg.content.map((p) => (p && typeof p.text === 'string') ? p.text : '').join('');
  if (text) content.push({ type: 'text', text });
  for (const tc of (Array.isArray(msg.tool_calls) ? msg.tool_calls : [])) {
    const fn = tc && tc.function;
    if (!fn) continue;
    let input = null;
    try { input = JSON.parse(fn.arguments || '{}'); } catch (_) { input = null; }
    if (input && typeof input === 'object') content.push({ type: 'tool_use', id: tc.id || 'call_0', name: fn.name, input });
    else if (fn.arguments) content.push({ type: 'text', text: String(fn.arguments) });   // toolInput 이 글자 속 JSON 을 건진다
  }
  if (!content.length) throw new Error('빈 답 (finish_reason=' + ((ch && ch.finish_reason) || '?') + ')');
  const u = o.usage || {};
  return {
    id: o.id || '',
    type: 'message',
    role: 'assistant',
    model: o.model || writerModel(),
    content,
    stop_reason: ch.finish_reason === 'length' ? 'max_tokens'
      : (content.some((b) => b.type === 'tool_use') ? 'tool_use' : 'end_turn'),
    stop_sequence: null,
    usage: { input_tokens: u.prompt_tokens || 0, output_tokens: u.completion_tokens || 0 },
    writer: 'openai',
  };
}

async function _askOpenAi(f, oBody, signal) {
  const send = (b) => f(OPENAI_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + process.env.OPENAI_API_KEY },
    body: JSON.stringify(b),
    signal,
  });
  let r = await send(oBody);
  if (r.status === 400 && oBody.reasoning_effort) {
    /* 이 모델이 생각 세기 값을 안 받는다. 빼고 한 번 더. 다음부터는 처음부터 뺀다. */
    const why = await r.text().catch(() => '');
    _effortRejected = true;
    console.warn('[writer] reasoning_effort 거절, 빼고 다시 보냄 · ' + why.slice(0, 160));
    const b2 = Object.assign({}, oBody);
    delete b2.reasoning_effort;
    r = await send(b2);
  }
  if (!r.ok) {
    const t = await r.text().catch(() => '');
    throw new Error('HTTP ' + r.status + ' ' + t.slice(0, 200));
  }
  return toClaudeJson(await r.json());
}

/**
 * fetch 대신 쓴다. Claude Messages 주소로 가는 글쓰기 요청을 ChatGPT 로 돌린다.
 * 그 밖의 주소나, 공급자가 Claude 인 때는 그대로 fetch 한다.
 * @param {string} url
 * @param {object} init fetch 옵션 (body 는 Claude Messages 요청 JSON 문자열)
 * @param {Function} [fetchImpl] 테스트용 fetch
 */
async function writerFetch(url, init, fetchImpl) {
  const f = fetchImpl || fetch;
  if (url !== ANTHROPIC_URL || writerProvider() !== 'openai') return f(url, init);
  const t0 = Date.now();
  try {
    const oBody = toOpenAiBody(JSON.parse((init && init.body) || 'null'));
    const j = await _askOpenAi(f, oBody, init && init.signal);
    console.log('[writer] openai ok · ' + j.model + ' · ' + (Date.now() - t0) + 'ms · out=' + j.usage.output_tokens + ' · stop=' + j.stop_reason);
    return new Response(JSON.stringify(j), { status: 200, headers: { 'Content-Type': 'application/json' } });
  } catch (e) {
    console.warn('[writer] openai 실패, Claude 가 대신 씀 · ' + (Date.now() - t0) + 'ms · ' + String((e && e.message) || e).slice(0, 240));
    return f(url, init);
  }
}

/** fetch 를 주입받는 호출부용 (creatorTheme). */
function writerFetchWith(fetchImpl) {
  return (url, init) => writerFetch(url, init, fetchImpl);
}

function _resetForTest() { _effortRejected = false; }

module.exports = {
  writerFetch, writerFetchWith, writerProvider, writerModel,
  toOpenAiBody, toClaudeJson, DEFAULT_WRITER_MODEL, _resetForTest,
};
