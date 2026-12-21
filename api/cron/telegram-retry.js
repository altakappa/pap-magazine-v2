/**
 * GET /api/cron/telegram-retry — 텔레그램에 못 간 에디토리얼 사진을 다시 보낸다 (2026-12-21)
 *
 * 도메니코 2026-12-21: "최근 발행한 에디토리얼이 텔레그램으로 안왔어"
 *   'HER THOUSAND FACES' 발행 때 서울→텔레그램 연결이 멈춰(TimeoutError, UND_ERR_SOCKET) 캡션만 가고 사진 0장.
 *   전송은 발행 순간 한 번뿐이었다. 그래서 실패가 그대로 묻혔다.
 *
 * 매시 11분(하루 24회):
 *   15분마다로 하면 하루 96회 → tests/vercel-cost-guard 의 크론 예산(2610)을 넘는다. 한 시간 늦게 도착하는 쪽이 싸다.
 *   1) ops_alert_state 'tg_send:*' 중 덜 간 것(done:false) 하나를 고른다 — 5번 넘게 했거나 48시간 지난 것은 포기.
 *   2) 사진 작업 워커(api/editorials/telegram-send, 메모리 3008·300초)를 ?resume=1 로 깨운다.
 *      워커가 **못 간 사진만** 보내고 결과를 다시 적는다. 이 크론은 합성을 직접 하지 않는다(메모리를 키울 이유가 없다).
 *   3) 한 회차에 하나만. 사진 25장 합성·전송은 수 분 걸린다.
 *
 * 보안: Vercel 크론이 Bearer <CRON_SECRET> 로 서명한다. 비교는 timing-safe.
 */
'use strict';

const { safeEqual } = require('../_lib/secretCompare');
const { handleCors } = require('../_lib/cors');
const { withCronGuard } = require('../_lib/cronGuard');
const { pickPending } = require('../_lib/editorialTelegramState');

const WORKER_URL = () => (process.env.TELEGRAM_EDITORIAL_WORKER_URL || 'https://www.pap-magazine.com/api/editorials/telegram-send');
const WAIT_MS = 280000;   // 워커 상한 300초 안쪽. 넘으면 워커는 계속 돌고, 다음 회차가 기록을 본다

module.exports = withCronGuard('telegram-retry', async function handler(req, res) {
  if (handleCors(req, res)) return;
  res.locals = res.locals || {};

  const expected = process.env.CRON_SECRET;
  const got = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!expected) {
    console.error('[cron/telegram-retry] CRON_SECRET env not set');
    return res.status(500).json({ message: 'CRON_SECRET not configured' });
  }
  if (!safeEqual(got, expected)) {
    return res.status(401).json({ message: 'Unauthorized' });
  }

  const pick = await pickPending();
  if (!pick) {
    res.locals.cronNote = '다시 보낼 것 없음';
    return res.status(200).json({ ok: true, retried: 0 });
  }
  const s = pick.state || {};
  console.log('[cron/telegram-retry] 이어 보내기:', s.title || pick.id, (s.sentKeys || []).length + '/' + (s.totalKeys || '?'), '시도', (s.attempts || 0) + 1);

  const url = WORKER_URL() + '?resume=1&id=' + encodeURIComponent(pick.id);
  try {
    const r = await fetch(url, { method: 'GET', headers: { Authorization: 'Bearer ' + expected }, signal: AbortSignal.timeout(WAIT_MS) });
    const j = await r.json().catch(() => ({}));
    const st = (j && j.result && j.result.state) || {};
    res.locals.cronNote = (s.title || pick.id) + ' → ' + (st.sent != null ? st.sent + '/' + st.total : 'HTTP ' + r.status) + (st.done ? ' 완료' : '');
    return res.status(200).json({ ok: r.ok, id: pick.id, worker: r.status, state: st });
  } catch (e) {
    const name = e && e.name;
    if (name === 'TimeoutError' || name === 'AbortError') {
      res.locals.cronNote = (s.title || pick.id) + ' → 워커가 아직 보내는 중';
      return res.status(200).json({ ok: true, id: pick.id, worker: 'still-running' });
    }
    console.warn('[cron/telegram-retry] 워커 깨우기 실패:', (e && e.message) || e);
    return res.status(502).json({ ok: false, id: pick.id, error: 'wake failed' });
  }
});
