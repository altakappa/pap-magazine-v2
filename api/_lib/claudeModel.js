/**
 * Claude 모델 이름을 한 곳에서 정한다 (2026-12-01 신설).
 *
 * 사건: claude-sonnet-4-5 가 2026-11-30 Anthropic API 에서 은퇴했다.
 * 그 뒤 이 모델을 부르는 모든 호출이 404 를 받는다. 12/01 아침
 * trend-scout(실패)·daily-growth-feedback(ai_error Claude 404)·
 * creator-monthly(테마 AI 404) 가 먼저 드러났고, 홈 상담봇(api/assistant/ask)·
 * 번역·FAQ·기사 생성까지 31개 파일이 같은 기본값을 박아 두고 있었다.
 * 큐가 비어 있는 크론은 아직 호출을 안 해서 조용했을 뿐이다.
 *
 * 그래서 기본값을 파일마다 쓰지 않고 여기 하나로 모은다. 또 env 에
 * 은퇴한 이름이 남아 있어도(ANTHROPIC_MODEL=claude-sonnet-4-5 같은) 후속
 * 모델로 바꿔 부른다 — env 를 고치는 것은 사람 몫이라 그 사이에 멈추지 않게.
 *
 * 출처: https://platform.claude.com/docs/en/about-claude/model-deprecations
 *   claude-sonnet-4-5(-20250929): 2026-09-30 지원 종료 예고, 2026-11-30 은퇴.
 *   권장 후속: claude-sonnet-5-5.
 */
'use strict';

const DEFAULT_CLAUDE_MODEL = 'claude-sonnet-5-5';

/* 은퇴한 이름 → 후속. 정확히 일치하는 것만 바꾼다(추측 금지). */
const RETIRED = {
  'claude-sonnet-4-5': DEFAULT_CLAUDE_MODEL,
  'claude-sonnet-4-5-20250929': DEFAULT_CLAUDE_MODEL,
};

/**
 * @param {string} [preferred] env 값이나 호출자가 넘긴 모델. 비면 기본값.
 * @returns {string} 실제로 부를 모델 이름
 */
function claudeModel(preferred) {
  const m = String(preferred == null ? '' : preferred).trim() || DEFAULT_CLAUDE_MODEL;
  return RETIRED[m] || m;
}

/**
 * Messages API 응답에서 글자만 모은다 (2026-12-01 추가).
 *
 * 사건: 12/01 오전 새 기사 1편(저스트 메이크업 시즌2)의 영문 FAQ 와 다국어 번역이
 * 매 회차 "응답에서 배열을 찾지 못함" 으로 멈췄다. 로그는 stop_reason=end_turn,
 * 길이 0. 모델은 끝까지 답했는데 우리가 읽은 글자가 0이었다.
 * 가장 유력한 원인(아직 확인 전): 호출부 9곳이 content[0].text 만 읽었다.
 * 응답의 첫 칸이 글자 칸이 아니면(생각 칸 등) 뒤에 붙은 진짜 답을 통째로 버린다.
 * 같은 기사가 es 번역에서는 한 번 성공했다 = 내용 문제보다 응답 모양이 회차마다
 * 다를 가능성이 크다. 어느 쪽이든 type 이 'text' 인 칸을 전부 이어 붙이는 것이
 * 맞는 읽기다. 상담봇(assistant/ask)은 처음부터 이렇게 읽었다.
 * 확인 방법: 그래도 0이면 seoTranslateBackfill.callClaude 가 칸 종류를 로그에 남긴다.
 *
 * @param {object} json Messages API 응답 본문
 * @returns {string} 글자 칸을 이어 붙인 문자열(없으면 '')
 */
function claudeText(json) {
  const blocks = (json && Array.isArray(json.content)) ? json.content : [];
  return blocks
    .filter((b) => b && b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text)
    .join('');
}

/** 진단용: 응답 칸의 종류 목록. 글자가 0일 때 로그에 남긴다. */
function claudeBlockTypes(json) {
  const blocks = (json && Array.isArray(json.content)) ? json.content : [];
  return blocks.map((b) => (b && b.type) || '?').join(',');
}

/**
 * 도구(구조화 출력) 호출 설정 (2026-12-09 신설).
 *
 * 사건: 12/01 claude-sonnet-5-5 로 바꾼 뒤 tool_choice {type:'tool'}·{type:'any'} 를
 * 보내는 요청이 전부 400 ("tool_choice: type \"tool\" and \"any\" are not supported
 * for this model"). 네이버 초안 크론이 4시간마다 실패했고, 기사 제목·본문·번역 제목
 * 백필 3개도 같은 줄을 쓰고 있었다.
 *
 * 그래서 강제 대신 auto 로 두고, system 에 "반드시 이 도구로 답하라" 를 적는다.
 * 그래도 글자로 답하면 toolInput 이 글자 속 JSON 을 건진다.
 * tool_choice 를 파일마다 쓰지 말고 이 함수를 쓴다 (tests/claude-tool-choice.test.js 가 지킨다).
 *
 * @param {{name:string}} tool
 * @param {string} [system] 호출부의 system 문구 (있으면 앞에 붙인다)
 */
function toolCallParams(tool, system) {
  const rule = 'Respond ONLY by calling the `' + tool.name + '` tool with every required field filled. '
    + 'Do not answer in plain text.';
  return {
    tools: [tool],
    tool_choice: { type: 'auto' },
    system: system ? String(system) + '\n\n' + rule : rule,
  };
}

/**
 * 응답에서 도구 입력을 꺼낸다. 도구 칸이 없으면 글자 칸의 JSON 을 건진다. 못 찾으면 null.
 * @param {object} json Messages API 응답
 * @param {string} name 도구 이름
 */
function toolInput(json, name) {
  const blocks = (json && Array.isArray(json.content)) ? json.content : [];
  const tu = blocks.find((b) => b && b.type === 'tool_use' && (!name || b.name === name))
    || blocks.find((b) => b && b.type === 'tool_use');
  if (tu && tu.input && typeof tu.input === 'object') return tu.input;
  const text = claudeText(json);
  if (text.indexOf('{') === -1) return null;
  try {
    // 정본 파서 (tests/no-duplicate-rules.test.js 규칙). 지연 require — 이 파일은 31곳이 부른다.
    const v = require('./jsonRepair').parseJsonObject(text, 'toolInput').value;
    return (v && typeof v === 'object') ? v : null;
  } catch (_) {
    return null;
  }
}

module.exports = { claudeModel, claudeText, claudeBlockTypes, toolCallParams, toolInput, DEFAULT_CLAUDE_MODEL, RETIRED };
