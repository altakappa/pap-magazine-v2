/**
 * GET /api/cron/competitor-watch — 경쟁사 실시간 선점 시스템 (30분 주기)
 *
 * 경쟁 매거진 5곳(@eyesmag @fastpapermag @dailyfashion_news @hipkr_
 * @newsourcemag)의 최근 게시물을 30분마다 공개 API로 스캔한다.
 *
 * 2026-08-05 추가 — 페퍼릿 경쟁 2곳(@celeb_fashion_magazine 셀패진 ·
 * @hypejackmag 하입잭)도 같이 스캔하되, 본지 브리핑과 섞지 않고
 * pepperit_watch_ig 테이블로 따로 적재한다 (아래 PEPPERIT_COMPETITORS 참조).
 *
 * 파이프라인 (전부 자동):
 *   1) 지난 24시간 게시물 중 반응 상위(팔로워 보정)를 추출
 *   2) 이미 브리핑된 게시물(최근 3일 trend_reports)은 제외 — 새 토픽이
 *      없으면 AI 호출 없이 종료 (비용·레이트리밋 절약)
 *   3) 새 토픽만 Claude 로 분류: PAP 정체성에 맞고 우리가 안 다룬 것 →
 *      선점 브리핑 아이템 생성, 오늘자 trend_reports 에 병합
 *   4) 재선점 핑: 토픽 키워드가 우리 기존 기사와 매칭되면 해당 기사
 *      URL 을 IndexNow 로 즉시 재제출 → 검색엔진 신선도 신호로 순위
 *      방어·선점 (경쟁 5곳은 웹 SEO 부재 — 검색 지면은 우리 것)
 *
 * 완전 자동 "기사 발행"은 의도적으로 하지 않는다: 경쟁사 이미지 사용
 * 불가·오보·중복콘텐츠 리스크. 발행 판단은 브리핑을 본 운영자가 한다.
 *
 * 수동: 관리자 토큰 GET ?dry=1 (저장·핑 없이 결과만)
 */

const { claudeModel, claudeText } = require('../_lib/claudeModel');
const { bearerOk } = require('../_lib/secretCompare');
const { supabaseAdmin } = require('../_lib/supabase');
const { requireAdmin } = require('../_lib/auth');
const { discoverAccount } = require('../_lib/igDiscovery');
// 2026-12-15: 계정 조회 실패를 '게시물 없음' 과 갈라 센다 (토큰 사망 4일간 ok=true 였다)
const { createTally, discoverTracked, allFailed, tallyNote } = require('../_lib/discoveryTally');
const { submitIndexNow, SITE } = require('../_lib/pingSearch');
// 2026-08-07 — 가드 추가. 그전까지 이 크론은 cron_runs 에 아무 기록도
// 남기지 않아 '도는지 안 도는지 알 수 없는' 상태였다(7일 로그 0건).
// 실패해도 아무도 몰랐다는 뜻이다.
const { withCronGuard } = require('../_lib/cronGuard');
const { parseJsonArray } = require('../_lib/jsonRepair');
// 2026-12-07: 끝이 잘린 브리핑 응답에서 온전한 항목만 건진다 (12/2 부터 하루 1~8회 500).
const { salvageBriefing } = require('../_lib/competitorBriefing');
// 2026-11-26: 경쟁사 광고주 알림. 7개 계정 게시물을 쌓고 새 #광고 를 하루 한 번 묶어 알린다.
const { runAdWatch } = require('../_lib/competitorAdWatch');
const { clipText } = require('../_lib/textClip');
const { sendTextToTelegramPersonalSafe } = require('../_lib/telegram');

const COMPETITORS = ['eyesmag', 'fastpapermag', 'dailyfashion_news', 'hipkr_', 'newsourcemag'];

/* 페퍼릿(@pepperitmag) 경쟁 계정 — 2026-08-05 도메니코 지시로 추가.
   핸들 근거: 40_Community/페퍼릿-경쟁사벤치마크-2026-07-17.md (2026-07-18 브라우저 실측)
     · 셀패진 @celeb_fashion_magazine (82.8만 · 뉴스 속보 물량형)
     · 하입잭 @hypejackmag (21.4만 · 페퍼릿과 성격·규모가 가장 가까운 피어)

   ⚠️ 위 COMPETITORS 와 **합치지 않는다.** 아래 파이프라인(Claude 분류 프롬프트가
   "PAP MAGAZINE 편집장 보좌" · IndexNow 재선점이 PAP articles 대상)은 전부 본지용이다.
   케이팝 속보를 여기 섞으면 PAP 브리핑이 오염된다. 그래서 스캔만 같이 하고
   결과는 `pepperit_watch_ig` 테이블로 따로 빼둔다 — 페퍼릿 예약작업이 소재로 읽는다. */
const PEPPERIT_COMPETITORS = ['celeb_fashion_magazine', 'hypejackmag'];

/* 페퍼릿 경쟁 계정 최근 게시물 수집 → pepperit_watch_ig 적재.
   실패해도 본지 파이프라인을 막지 않는다(전부 try 안에서 조용히 넘어간다). */
async function collectPepperitFeed(cutoff, dry, adAccs, tally) {
  const rows = [];
  for (const u of PEPPERIT_COMPETITORS) {
    try {
      const acc = await discoverTracked(discoverAccount, tally || createTally(), u, 15);
      if (!acc) continue;
      if (adAccs) adAccs.push({ handle: u, acc });
      (acc.media || []).forEach((m) => {
        if (!m.ts || new Date(m.ts).getTime() < cutoff) return;
        const score = (m.likes || 0) + (m.comments || 0) * 3;
        rows.push({
          handle: u,
          permalink: m.permalink,
          caption_head: clipText(m.caption_head, 500),
          likes: m.likes || 0,
          comments: m.comments || 0,
          followers: acc.followers || null,
          // 팔로워 보정 참여도 — 계정 규모가 4배 차이라(82.8만 vs 21.4만) 원점수로는 비교가 안 된다
          norm_score: acc.followers ? +(score / acc.followers * 1000).toFixed(3) : 0,
          posted_at: new Date(m.ts).toISOString(),
        });
      });
    } catch (_) {}
  }
  if (!rows.length || dry) return rows.length;
  try {
    // permalink 유니크 — 같은 게시물을 30분마다 다시 넣지 않는다
    const up = await supabaseAdmin.from('pepperit_watch_ig')
      .upsert(rows, { onConflict: 'permalink', ignoreDuplicates: true });
    // supabase-js 는 던지지 않고 error 를 돌려준다 — 12/07~12/08 이 경로가 조용히 0건이었다
    if (up && up.error) console.warn('[competitor-watch] pepperit_watch_ig 적재 실패:', up.error.message || up.error.code);
  } catch (e) {
    console.warn('[competitor-watch] pepperit_watch_ig 적재 실패:', (e && e.message) || e);
  }
  return rows.length;
}

// 한국어/영어 토큰화 — 제목·키워드 매칭용 (2글자 이상)
function tokens(s) {
  return String(s || '').toLowerCase().match(/[a-z0-9가-힣]{2,}/g) || [];
}

module.exports = withCronGuard('competitor-watch', async function handler(req, res) {
  const auth = (req.headers && req.headers['authorization']) || '';
  const cronOk = bearerOk(auth, process.env.CRON_SECRET); // 2026-09-04 timing-safe
  if (!cronOk) {
    const user = await requireAdmin(req, res);
    if (!user) return;
  }
  const dry = !!(req.query && req.query.dry === '1');

  try {
    // 1) 경쟁 5곳 최근 게시물 (24시간 창)
    const cutoff = Date.now() - 24 * 3600000;
    const hot = [];
    const adAccs = [];
    const tally = createTally();
    for (const u of COMPETITORS) {
      try {
        const acc = await discoverTracked(discoverAccount, tally, u, 15);
        if (!acc) continue;
        adAccs.push({ handle: u, acc });
        (acc.media || []).forEach((m) => {
          if (!m.ts || new Date(m.ts).getTime() < cutoff) return;
          const score = (m.likes || 0) + (m.comments || 0) * 3;
          hot.push({ source: u, followers: acc.followers, score, likes: m.likes, comments: m.comments, permalink: m.permalink, caption: m.caption_head });
        });
      } catch (_) {}
    }
    // 페퍼릿 경쟁 계정은 본지 파이프라인과 분리해 따로 적재한다 (2026-08-05)
    const pepCollected = await collectPepperitFeed(cutoff, dry, adAccs, tally);

    /* 광고주 알림 (2026-11-26). 본지 브리핑과 별개로 돈다. 실패해도 아래를 막지 않는다.
       '24시간 내 게시물 없음' 으로 일찍 끝나는 경로보다 앞에 둔다. 거기 뒤에 두면 조용한 날엔 안 돈다. */
    let adWatch = { stored: 0, paid_seen: 0, pending: 0, sent: false, skipped: 'error' };
    try {
      adWatch = await runAdWatch({
        db: supabaseAdmin, accounts: adAccs, nowMs: Date.now(), dry,
        apiKey: process.env.ANTHROPIC_API_KEY, model: claudeModel(process.env.ANTHROPIC_MODEL),
        send: sendTextToTelegramPersonalSafe,
      });
    } catch (e) {
      console.warn('[competitor-watch] 광고주 알림 실패:', (e && e.message) || e);
    }
    const adWatchNote = ' · 광고감시 저장 ' + adWatch.stored + ' 대기 ' + adWatch.pending
      + (adWatch.sent ? ' 알림보냄' : (adWatch.skipped ? ' (' + adWatch.skipped + (adWatch.store_error ? ': ' + adWatch.store_error : '') + ')' : ''));
    const adNote = adWatchNote + tallyNote(tally);

    /* 계정 조회가 전부 실패했으면 '게시물 없음' 이 아니다 — 아무것도 못 본 것이다.
       5xx 로 끝내 cron_runs.ok=false 로 남긴다(본문 error 를 cronGuard 가 사유로 싣는다). */
    if (allFailed(tally)) {
      const why = '계정조회 전부 실패 ' + tally.failed.length + '/' + tally.total + ' — ' + tally.failed[0].handle + ': ' + tally.failed[0].reason;
      note('실패: ' + why.slice(0, 200) + adWatchNote);
      return res.status(502).json({ error: 'discovery failed', detail: why.slice(0, 300), ad_watch: adWatch });
    }

    if (!hot.length) return res.status(200).json({ message: '24시간 내 경쟁사 게시물 없음.', new_items: 0, pepperit_collected: pepCollected,
      note: note('24시간 내 경쟁사 게시물 없음 · 페퍼릿 수집 ' + pepCollected + '건' + adNote), ad_watch: adWatch });
    hot.forEach((h) => { h.norm = h.followers ? +(h.score / h.followers * 1000).toFixed(2) : 0; });
    hot.sort((a, b) => b.norm - a.norm);

    // 2) 중복 제거 — 최근 3일 브리핑에 이미 등재된 permalink 는 스킵
    const since = new Date(Date.now() - 3 * 86400000).toISOString().slice(0, 10);
    const { data: recentReports } = await supabaseAdmin
      .from('trend_reports').select('items').gte('report_date', since);
    const seen = new Set();
    (recentReports || []).forEach((r) => (r.items || []).forEach((it) => { if (it.link) seen.add(it.link); if (it.src_link) seen.add(it.src_link); }));
    const fresh = hot.filter((h) => !seen.has(h.permalink)).slice(0, 12);

    // 우리 최근 기사 (갭 판단 + 재선점 핑 대상)
    const { data: ours } = await supabaseAdmin
      .from('articles').select('title, custom_url, slug, id, tags')
      .eq('status', 'published')
      .order('published_date', { ascending: false }).limit(80);
    const ourArts = ours || [];

    /* 2026-08-18 — 이 크론은 384회를 돌면서 note 를 한 번도 안 남겼다.
       ok=true·빈칸이면 대시보드에서 '매번 성공' 으로 보인다. 무엇을 했는지 적는다. */
    function note(msg) { res.locals = res.locals || {}; res.locals.cronNote = msg; return msg; }
    let repairedNote = '';
    let items = [];
    if (fresh.length && process.env.ANTHROPIC_API_KEY) {
      // 3) 새 토픽만 Claude 분류
      const model = claudeModel(process.env.ANTHROPIC_MODEL);
      const prompt = [
        '너는 PAP MAGAZINE(아트 기반 패션·뷰티·컬쳐 매거진)의 편집장 보좌 AI다.',
        '아래는 경쟁 인스타 매거진들의 최근 24시간 신규 인기 게시물과, 우리 최근 기사 제목들이다.',
        '경쟁사 토픽 중 (a) 반응이 검증됐고 (b) 우리가 아직 다루지 않았으며 (c) PAP 정체성(패션·뷰티·아트·컬쳐)에 맞는 것을 0~5개 골라라. 맞는 것이 없으면 빈 배열.',
        '각 토픽에 PAP만의 차별화 각도와 검색 선점용 한국어 키워드를 제시하라.',
        '',
        '경쟁사 신규 인기 게시물:',
        JSON.stringify(fresh.map((t) => ({ src: t.source, norm: t.norm, likes: t.likes, cmt: t.comments, link: t.permalink, cap: t.caption.slice(0, 120) }))),
        '',
        '우리 최근 기사 제목:',
        JSON.stringify(ourArts.map((a) => a.title)),
        '',
        '다음 JSON 배열로만 응답하라 (없으면 []):',
        '[{"title":"토픽 요약","angle":"PAP 각도 (1-2문장)","keywords":["키워드",...],"source":"계정","link":"게시물 permalink","score":팔로워보정점수,"reason":"선정 이유 한 줄"}]',
      ].join('\n');

      const apiRes = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': process.env.ANTHROPIC_API_KEY,
          'anthropic-version': '2023-06-01',
        },
        /* 1800 → 3500 (2026-12-07). 모델을 바꾼 12/2 부터 답이 길어져 배열이 닫히기 전에 끊겼다.
           trend-scout 과 같은 값이다. */
        body: JSON.stringify({ model, max_tokens: 3500, messages: [{ role: 'user', content: prompt }] }),
        signal: AbortSignal.timeout(90000),
      });
      if (apiRes.ok) {
        const j = await apiRes.json();
        const text = claudeText(j);
        /* 2026-08-18 — JSON.parse 한 번이 전부라 08-16 에 통째로 죽었다
           ('Unexpected non-whitespace character after JSON at position 502').
           번역·뉴스레터가 이미 만들어 둔 복구 계단을 여기서도 쓴다 —
           규칙이 두 벌이면 한쪽만 고쳐진다. 복구했으면 조용히 넘기지 않는다. */
        if (text.indexOf('[') === -1) {
          items = [];   // 모델이 '없음' 을 산문으로 답한 경우 — 종전과 같이 빈 목록
        } else {
          let parsed;
          try {
            parsed = parseJsonArray(text, 'competitor-watch');
          } catch (e) {
            /* 2026-12-07: 바깥 배열이 안 닫힌 응답. 온전한 항목만 건지고, 하나도 없으면 그대로 실패한다.
               건진 사실과 stop_reason 은 note 에 남긴다. 조용히 넘기지 않는다. */
            const saved = salvageBriefing(text);
            if (!saved) throw e;
            parsed = { value: saved, repaired: '잘림·' + saved.length + '건만 살림·stop=' + ((j && j.stop_reason) || '?') };
          }
          if (parsed.repaired !== 'none') {
            console.warn('[competitor-watch] \u26a0\ufe0f JSON \ubcf5\uad6c\ud568(' + parsed.repaired + ')');
            repairedNote = ' \u00b7 \u26a0\ufe0fJSON\ubcf5\uad6c(' + parsed.repaired + ')';
          }
          items = parsed.value;
        }
        items.forEach((it) => { it.kind = 'competitor'; it.detected_at = new Date().toISOString(); });
      }
    }

    // 4) 재선점 핑 — 핫토픽(신규 + 기존 브리핑 무관)과 매칭되는 우리 기사 재제출.
    //    hot 상위 토큰 vs 기사 제목·태그 토큰 겹침 2개 이상이면 매칭.
    const pinged = [];
    if (!dry) {
      const hotTokens = hot.slice(0, 15).map((h) => ({ h, tk: new Set(tokens(h.caption)) }));
      const already = new Set();
      for (const a of ourArts) {
        const artTk = tokens(a.title).concat((a.tags || []).flatMap((t) => tokens(t)));
        for (const { tk } of hotTokens) {
          const overlap = artTk.filter((t) => tk.has(t));
          if (overlap.length >= 2) {
            const handle = a.custom_url || a.slug || a.id;
            const url = SITE + '/article/' + encodeURIComponent(handle);
            if (!already.has(url)) { already.add(url); pinged.push({ url, matched: overlap.slice(0, 4) }); }
            break;
          }
        }
        if (pinged.length >= 5) break; // 실행당 최대 5건 (핑 스팸 방지)
      }
      if (pinged.length) {
        try { await submitIndexNow(pinged.map((p) => p.url)); } catch (_) {}
      }
    }

    // 5) 브리핑 저장 (오늘자 trend_reports 에 병합 append)
    let saved = false;
    if (!dry && items.length) {
      const today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10); // KST
      const { data: existing } = await supabaseAdmin
        .from('trend_reports').select('id, items').eq('report_date', today).maybeSingle();
      if (existing) {
        const { error } = await supabaseAdmin.from('trend_reports')
          .update({ items: (existing.items || []).concat(items) }).eq('id', existing.id);
        saved = !error;
      } else {
        const { error } = await supabaseAdmin.from('trend_reports')
          .insert({ report_date: today, items, model: 'competitor-watch' });
        saved = !error;
      }
    }

    note('스캔 ' + hot.length + ' · 신규 ' + fresh.length + ' · 브리핑 ' + items.length + '건'
      + (pinged.length ? ' · 재핑 ' + pinged.length : '')
      + (saved ? ' · 저장' : (items.length ? ' · 저장실패' : ''))
      + (dry ? ' · dry' : '') + repairedNote + adNote);
    return res.status(200).json({
      scanned: hot.length, fresh: fresh.length, new_items: items.length,
      briefing: items, repinged: pinged, saved, dry,
      pepperit_collected: pepCollected,
      ad_watch: adWatch,
      note: res.locals.cronNote,
    });
  } catch (e) {
    console.error('[competitor-watch] error:', e);
    res.locals = res.locals || {};
    res.locals.cronNote = '실패: ' + String(e && e.message || e).slice(0, 180);
    return res.status(500).json({ error: String(e && e.message || e).slice(0, 300) });
  }
});
