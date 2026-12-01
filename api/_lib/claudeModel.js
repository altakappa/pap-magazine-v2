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

module.exports = { claudeModel, DEFAULT_CLAUDE_MODEL, RETIRED };
