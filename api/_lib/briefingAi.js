/**
 * 경영 진단 AI 답 읽기 — 데일리·주간 브리핑 공용 (2026-12-31 신설)
 *
 * 사건: 12/01 모델 교체 뒤 데일리 진단 30일 연속, 주간 브리핑 4주 연속으로 진단 글이 비었다.
 * 두 크론 모두 ok=true 였고 사유도 없었다. HTTP 200 에 글자 칸이 없는 답을 '오류 아님' 으로
 * 넘겼기 때문이다. 새 모델은 생각 칸도 max_tokens 를 쓴다. 같은 때 X 글(700)과 주간
 * 뉴스레터(6000)는 stop=max_tokens 로 확정됐다. 여기 상한은 2500·3000 이었다.
 *
 * 그래서 (1) 상한을 올리고 (2) 글자 칸을 전부 읽고 (3) 비면 비었다고 사유와 함께 말한다.
 */
'use strict';

const { claudeText, claudeBlockTypes } = require('./claudeModel');

/* 8000: 뉴스레터 실측이 1초에 약 100토큰이라 80초 안쪽. 함수 상한 120초에서 집계(약 16초)를
   빼고도 남게 호출 제한은 90초로 둔다. */
const MAX_OUT = 8000;
const TIMEOUT_MS = 90000;

/**
 * @param {object} json Messages API 응답 본문
 * @returns {{text:string|null, error:string|null, shape:string}}
 *   text 가 null 이면 error 는 반드시 있다. 모델이 쓴 글은 error·shape 에 싣지 않는다.
 */
function readDiagnosis(json) {
  const raw = claudeText(json).trim();
  const stop = (json && json.stop_reason) || '?';
  const used = (json && json.usage && json.usage.output_tokens) || '?';
  const shape = 'stop=' + stop + ' 칸=' + (claudeBlockTypes(json) || '없음')
    + ' 출력=' + used + '/' + MAX_OUT + ' 글자=' + raw.length;
  if (!raw) return { text: null, error: '빈 답 ' + shape, shape };
  const text = stop === 'max_tokens'
    ? raw + '\n\n> ⚠️ 이 진단은 길이 상한에서 끊겼습니다. 뒷부분이 없습니다.'
    : raw;
  return { text, error: null, shape };
}

/** cron_runs 에 남길 한 줄. 진단이 없으면 눈에 띄게 적는다. */
function diagnosisNote(label, ok, error, shape) {
  return ok ? label + ' · 진단 있음 [' + (shape || '?') + ']'
    : '⚠️ ' + label + ' · 진단 없음 [' + String(error || '사유 모름').slice(0, 200) + ']';
}

module.exports = { readDiagnosis, diagnosisNote, MAX_OUT, TIMEOUT_MS };
