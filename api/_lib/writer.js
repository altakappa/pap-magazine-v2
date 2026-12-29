/**
 * 글쓰기 호출을 ChatGPT(OpenAI API)로 보낸다 (2026-12-29 신설).
 *
 * 도메니코: "기사나, 서브미션 인스타캡션, 글을 쓰는 모든 부분에 대해서 api연결을 통해
 * chatgpt에서 이루어지게 해줘". 범위는 웹사이트가 스스로 쓰는 글만(화보 소개 글·인스타 캡션,
 * 인스타 게시물 → 기사, 소셜 문구, FAQ, 뉴스레터, 제목·본문 보강. 네이버 초안은 같은 날 저녁
 * "네이버는 클로드가 써도 돼" 로 다시 Claude 가 됐다),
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
 *  · function tools 는 보내지 않는다. 이 모델은 Chat Completions 에서 도구와 생각을 같이 못 쓴다
 *    (2026-12-29 실측 400). 도구 요청은 JSON 으로 답하게 바꾼다. 아래 _toolRule 참고.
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

/**
 * 도구(구조화 출력) 요청은 도구 없이 "JSON 으로 답하라" 로 바꾼다 (2026-12-29 실측).
 *
 * 사건: 배포 첫날 17:00 네이버 초안 크론이 HTTP 400 을 받았다.
 *   "On this model, function tools conflict with the requested 'reasoning_effort' in Chat Completions."
 * reasoning_effort 를 빼고 다시 보내도 같은 답("...conflict with the default 'reasoning_effort'").
 * 즉 gpt-6.2-sol 은 Chat Completions 에서 function tools 를 못 쓴다. 같은 시각 도구 없는 요청
 * (인스타 → 기사)은 15초에 정상으로 나왔다. 그래서 도구를 보내지 않고, 도구의 입력 스키마를
 * 지시문에 적어 JSON 한 덩어리로 받는다. 답은 다시 도구 칸(tool_use)으로 싸서 돌려주므로
 * 호출부(toolInput)는 그대로다.
 */
function _pickTool(a) {
  if (!Array.isArray(a.tools) || !a.tools.length) return null;
  const tc = a.tool_choice || {};
  if (tc.type === 'tool' && tc.name) {
    const t = a.tools.find((x) => x && x.name === tc.name);
    if (!t) throw new Error('tool_choice 가 가리키는 도구가 없음');
    return t;
  }
  if (a.tools.length > 1) throw new Error('도구가 둘 이상이면 바꿀 수 없음');
  return a.tools[0];
}

function _toolRule(tool) {
  return 'OUTPUT FORMAT (this overrides any earlier instruction about calling a tool): there is no tool-calling channel here. '
    + 'Instead of calling `' + tool.name + '`, reply with exactly ONE JSON object holding the arguments you would pass to `' + tool.name + '`. '
    + 'No prose before or after, no markdown code fences. Fill every required field. The JSON object must follow this JSON Schema:\n'
    + JSON.stringify(tool.input_schema || { type: 'object' });
}

/** Claude Messages 요청 본문 → OpenAI Chat Completions 요청 본문. 못 바꾸면 던진다. */
function toOpenAiBody(a) {
  if (!a || !Array.isArray(a.messages) || !a.messages.length) throw new Error('messages 없음');
  const tool = _pickTool(a);
  const messages = [];
  let sys = _systemText(a.system);
  if (tool) sys = (sys ? sys + '\n\n' : '') + _toolRule(tool);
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
  if (tool) body.response_format = { type: 'json_object' };
  return body;
}

function _jsonFromText(text) {
  let t = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try { const v = JSON.parse(t); if (v && typeof v === 'object' && !Array.isArray(v)) return v; } catch (_) { /* 아래에서 건진다 */ }
  try {
    const v = require('./jsonRepair').parseJsonObject(t, 'writer').value;
    return (v && typeof v === 'object' && !Array.isArray(v)) ? v : null;
  } catch (_) { return null; }
}

/**
 * OpenAI 답 → Claude Messages 답 모양. 글자도 도구 호출도 없으면 던진다.
 * @param {object} o OpenAI 답
 * @param {string} [toolName] 도구 요청이었으면 그 이름. 글자 속 JSON 을 도구 칸으로 싼다.
 */
function toClaudeJson(o, toolName) {
  const ch = o && Array.isArray(o.choices) ? o.choices[0] : null;
  const msg = ch && ch.message;
  if (!msg) throw new Error('choices 없음');
  const content = [];
  let text = '';
  if (typeof msg.content === 'string') text = msg.content;
  else if (Array.isArray(msg.content)) text = msg.content.map((p) => (p && typeof p.text === 'string') ? p.text : '').join('');
  for (const tc of (Array.isArray(msg.tool_calls) ? msg.tool_calls : [])) {
    const fn = tc && tc.function;
    if (!fn) continue;
    let input = null;
    try { input = JSON.parse(fn.arguments || '{}'); } catch (_) { input = null; }
    if (input && typeof input === 'object') content.push({ type: 'tool_use', id: tc.id || 'call_0', name: fn.name, input });
  }
  if (toolName && !content.length) {
    const input = _jsonFromText(text);
    if (!input) throw new Error('도구 답을 JSON 으로 못 읽음 (finish_reason=' + ((ch && ch.finish_reason) || '?') + ', 글자 ' + text.length + ')');
    content.push({ type: 'tool_use', id: 'json_0', name: toolName, input });
  } else if (text) {
    content.unshift({ type: 'text', text });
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

/* 400 이면 덧붙인 선택 값을 하나씩 빼고 다시 보낸다: ① 그대로 ② response_format 빼고 ③ reasoning_effort 도 빼고.
   생각 세기를 뺐더니 통과한 때만 "이 모델은 생각 세기를 안 받는다" 로 기억한다.
   (첫 판은 400 이면 무조건 그렇게 기억해서, 도구 때문에 난 400 에도 생각 세기를 꺼 버렸다.) */
async function _askOpenAi(f, oBody, signal, toolName) {
  const send = (b) => f(OPENAI_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + process.env.OPENAI_API_KEY },
    body: JSON.stringify(b),
    signal,
  });
  const variants = [oBody];
  if (oBody.response_format) { const b = Object.assign({}, oBody); delete b.response_format; variants.push(b); }
  if (oBody.reasoning_effort) { const b = Object.assign({}, oBody); delete b.response_format; delete b.reasoning_effort; variants.push(b); }
  let r = null;
  for (let i = 0; i < variants.length; i++) {
    r = await send(variants[i]);
    if (r.status !== 400 || i === variants.length - 1) {
      if (r.ok && i > 0 && oBody.reasoning_effort && !variants[i].reasoning_effort) _effortRejected = true;
      break;
    }
    const why = await r.text().catch(() => '');
    console.warn('[writer] 400, 선택 값을 빼고 다시 보냄 (' + (i + 1) + '/' + variants.length + ') · ' + why.replace(/\s+/g, ' ').slice(0, 300));
  }
  if (!r.ok) {
    const t = await r.text().catch(() => '');
    throw new Error('HTTP ' + r.status + ' ' + t.replace(/\s+/g, ' ').slice(0, 400));
  }
  return toClaudeJson(await r.json(), toolName);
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
    const aBody = JSON.parse((init && init.body) || 'null');
    const oBody = toOpenAiBody(aBody);
    const tool = _pickTool(aBody);
    const j = await _askOpenAi(f, oBody, init && init.signal, tool ? tool.name : '');
    console.log('[writer] openai ok · ' + j.model + ' · ' + (Date.now() - t0) + 'ms · out=' + j.usage.output_tokens + ' · stop=' + j.stop_reason);
    return new Response(JSON.stringify(j), { status: 200, headers: { 'Content-Type': 'application/json' } });
  } catch (e) {
    console.warn('[writer] openai 실패, Claude 가 대신 씀 · ' + (Date.now() - t0) + 'ms · ' + String((e && e.message) || e).slice(0, 240));
    return f(url, init);
  }
}

/**
 * ChatGPT 에게만 묻는다. Claude 로 돌리지 않는다. 실패하면 던진다.
 * 예약 작업이 "이 글은 ChatGPT 가 써야 한다" 고 할 때 쓴다 (api/admin/gpt-write.js).
 * @param {{system?:string, user:string, maxTokens?:number}} p
 * @param {{signal?:AbortSignal, fetchImpl?:Function}} [o]
 * @returns {Promise<{text:string, model:string, stop:string, usage:object}>}
 */
async function askChatGpt(p, o) {
  if (!process.env.OPENAI_API_KEY) throw new Error('OPENAI_API_KEY 없음');
  const f = (o && o.fetchImpl) || fetch;
  const aBody = { max_tokens: Number(p.maxTokens) || 6000, system: p.system || '', messages: [{ role: 'user', content: String(p.user || '') }] };
  const j = await _askOpenAi(f, toOpenAiBody(aBody), o && o.signal, '');
  const text = j.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  return { text, model: j.model, stop: j.stop_reason, usage: j.usage };
}

/** fetch 를 주입받는 호출부용 (creatorTheme). */
function writerFetchWith(fetchImpl) {
  return (url, init) => writerFetch(url, init, fetchImpl);
}

function _resetForTest() { _effortRejected = false; }

module.exports = {
  writerFetch, writerFetchWith, askChatGpt, writerProvider, writerModel,
  toOpenAiBody, toClaudeJson, DEFAULT_WRITER_MODEL, _resetForTest,
};
