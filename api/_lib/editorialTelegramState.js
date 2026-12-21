/**
 * 에디토리얼 텔레그램 전송 — 어디까지 갔는지 적어 두고, 못 간 것만 다시 보낸다 (2026-12-21)
 *
 * 왜 필요한가:
 *   12/21 'HER THOUSAND FACES'(25장) 발행 → 캡션만 가고 사진은 0장.
 *   서울(icn1)에서 api.telegram.org 로 가는 연결이 가끔 멈췄다(TimeoutError 90초, 이어서 UND_ERR_SOCKET).
 *   전송은 발행 순간 딱 한 번만 시도됐고, 실패해도 다시 보내는 장치가 없었다. 도메니코가 알아챌 때까지 아무도 몰랐다.
 *
 * 하는 일:
 *   1) 보낼 때마다 ops_alert_state 의 'tg_send:<에디토리얼 id>' 에 기록한다.
 *      { sentKeys:[간 사진 키], captionSent, totalKeys, done, attempts, last_error, running_since, title }
 *      사진 키: 커버는 'cover', 갤러리는 그 사진 주소.
 *   2) api/cron/telegram-retry 가 매시 done:false 인 것을 하나 골라 워커를 resume 으로 깨운다.
 *      resume 은 **못 간 사진만** 보내고, 캡션이 이미 갔으면 캡션은 다시 안 보낸다(중복 방지).
 *   3) 5번 해도 안 되거나 48시간이 지나면 더 시도하지 않는다(무한 반복 금지). 그때는 관리자 화면의 재전송 버튼.
 *
 * 관리자가 직접 다시 보내기(resume 없이)는 처음부터 전부 보낸다 — 사람이 누른 건 '다 다시' 라는 뜻.
 */
'use strict';

const { supabaseAdmin } = require('./supabase');

const KEY_PREFIX = 'tg_send:';
const MAX_ATTEMPTS = 5;
const GIVE_UP_MS = 48 * 3600 * 1000;
const RUNNING_GRACE_MS = 6 * 60 * 1000;   // 워커 상한 300초 + 여유. 그 안이면 아직 보내는 중으로 본다

const keyOf = (id) => KEY_PREFIX + id;

async function readState(id) {
  try {
    const { data } = await supabaseAdmin.from('ops_alert_state').select('last_payload, updated_at').eq('key', keyOf(id)).maybeSingle();
    return (data && data.last_payload) || null;
  } catch (e) {
    console.warn('[tg-state] 읽기 실패:', e && e.message);
    return null;
  }
}

async function writeState(id, payload) {
  const now = new Date().toISOString();
  try {
    await supabaseAdmin.from('ops_alert_state').upsert(
      { key: keyOf(id), last_alert_at: now, last_payload: payload, updated_at: now },
      { onConflict: 'key' },
    );
  } catch (e) {
    console.warn('[tg-state] 쓰기 실패:', e && e.message);
  }
}

/** 보낸 결과를 이전 상태와 합친다. 순수 함수(테스트용). */
function mergeResult(prev, r, opts) {
  const p = prev || {};
  const resume = !!(opts && opts.resume);
  const before = resume ? (p.sentKeys || []) : [];
  const sentKeys = Array.from(new Set(before.concat((r && r.sentKeys) || [])));
  const totalKeys = (r && typeof r.totalKeys === 'number') ? r.totalKeys : (p.totalKeys || 0);
  const captionSent = !!((resume && p.captionSent) || (r && r.captionSent));
  const noImages = !!(r && r.skipped === 'no_images');
  const done = noImages || (totalKeys > 0 && sentKeys.length >= totalKeys);
  return {
    title: (opts && opts.title) || p.title || '',
    sentKeys,
    totalKeys,
    captionSent,
    done,
    attempts: (resume ? (p.attempts || 0) : 0) + 1,
    last_error: done ? null : String((r && (r.error || r.skipped)) || ('partial ' + sentKeys.length + '/' + totalKeys)),
    running_since: null,
    first_at: p.first_at || new Date().toISOString(),
  };
}

/**
 * 기록을 남기며 보낸다. opts.resume = 이전에 못 간 것만.
 * sendFn 은 테스트에서 바꿔 끼우려고 받는다(기본: telegram.sendEditorialToTelegramSafe).
 */
async function trackedSend(ed, opts) {
  const o = opts || {};
  const send = o.sendFn || require('./telegram').sendEditorialToTelegramSafe;
  if (!ed || !ed.id) return { sent: 0, skipped: 'no_id' };
  const prev = await readState(ed.id);
  const resume = !!(o.resume && prev);
  /* 2026-12-21 — 시도 횟수는 **시작할 때** 올린다. 함수가 300초 상한에 걸려 죽으면 끝 기록이 안 남아서
     횟수가 영영 0 에 머물렀다(The Little Prince 첫 이어 보내기). 그러면 5회 포기 규칙이 안 듣는다. */
  const attempts = (resume ? (prev.attempts || 0) : 0) + 1;
  const skip = resume ? (prev.sentKeys || []) : [];
  const base = Object.assign({}, prev || {}, {
    title: ed.title || '', done: false, attempts, running_since: new Date().toISOString(),
    sentKeys: skip.slice(), first_at: (prev && prev.first_at) || new Date().toISOString(),
  });
  await writeState(ed.id, base);
  /* 묶음 하나가 갈 때마다 바로 적는다. 중간에 죽어도 이미 간 사진은 다음 회차에 다시 안 보낸다. */
  const onProgress = async (keys) => {
    base.sentKeys = Array.from(new Set(skip.concat(keys || [])));
    await writeState(ed.id, base);
  };
  // 캡션이 이미 갔으면 캡션 칸을 비운 사본을 넘긴다 — telegram.js 는 빈 캡션이면 안 보낸다.
  const edX = (resume && prev.captionSent) ? Object.assign({}, ed, { instagram_caption: '' }) : ed;
  let r;
  try {
    r = await send(edX, { skip, onProgress });
  } catch (e) {
    r = { sent: 0, error: String((e && e.message) || e) };
  }
  const next = mergeResult(prev, r, { resume, title: ed.title });
  await writeState(ed.id, next);
  console.log('[tg-state]', resume ? '이어 보내기' : '보내기', ed.title || ed.id,
    '→', next.sentKeys.length + '/' + next.totalKeys, next.done ? '완료' : '남음', '(시도 ' + next.attempts + ')');
  return Object.assign({}, r, { state: { done: next.done, sent: next.sentKeys.length, total: next.totalKeys, attempts: next.attempts } });
}

/** 다시 보낼 것 하나를 고른다. 순수 판정 함수(테스트용) + DB 조회. */
function isRetryable(row, nowMs) {
  const s = row && row.last_payload;
  if (!s || s.done) return false;
  if ((s.attempts || 0) >= MAX_ATTEMPTS) return false;
  const first = Date.parse(s.first_at || row.updated_at || 0) || 0;
  if (first && nowMs - first > GIVE_UP_MS) return false;
  const run = Date.parse(s.running_since || 0) || 0;
  if (run && nowMs - run < RUNNING_GRACE_MS) return false;   // 아직 다른 쪽이 보내는 중
  return true;
}

async function pickPending() {
  const { data, error } = await supabaseAdmin.from('ops_alert_state')
    .select('key, last_payload, updated_at')
    .like('key', KEY_PREFIX + '%')
    .gte('updated_at', new Date(Date.now() - GIVE_UP_MS).toISOString())
    .order('updated_at', { ascending: true })
    .limit(50);
  if (error) throw error;
  const now = Date.now();
  const row = (data || []).find((x) => isRetryable(x, now));
  return row ? { id: row.key.slice(KEY_PREFIX.length), state: row.last_payload } : null;
}

module.exports = { trackedSend, pickPending, mergeResult, isRetryable, readState, writeState, KEY_PREFIX, MAX_ATTEMPTS };
