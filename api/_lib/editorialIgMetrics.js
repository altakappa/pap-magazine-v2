/**
 * 화보 한 편의 인스타 게시물 숫자를 빠르게 찾는다 — api/_lib/editorialIgMetrics.js (2026-12-02 신설)
 *
 * 사건: 12/02 화보 성적표가 HER OWN COPPÉLIA 에 "도달 0" 으로 나갔다. 진짜 도달은 6,987.
 *   뷰 ig_post_latest 를 editorial_id 로 거르면 16초가 걸린다(EXPLAIN ANALYZE). API 상한은 8초라
 *   조회가 끊겼고(postgres "canceling statement due to statement timeout"), 호출부가 그 에러를
 *   안 봐서 인스타 숫자 없이 메일이 나갔다.
 *   뷰는 게시물 1,438개 전부에 대해 기사·화보 표를 ILIKE 로 훑은 뒤에야 editorial_id 를 거른다.
 *   게시물이 늘수록 더 느려진다.
 *
 * 그래서 반대 방향으로 찾는다: 화보의 source_instagram_url 에서 숏코드를 꺼내
 *   ig_post_metric 에서 그 게시물의 가장 최근 스냅숏 한 줄만 읽는다(약 0.13초).
 *   뷰와 같은 짝을 찾는지 12/02 에 확인했다: 숏코드 정확 일치 112편 = 뷰 방식 112편.
 *   화보 한 편에 인스타 주소는 하나다(주소 2개 이상인 화보 0편, 2,238편 중).
 *
 * 조회가 하나라도 실패하면 error 를 돌려준다. 숫자가 빈 채로 메일을 보내지 않게
 *   호출부가 판단한다(성적표는 다음 날 재시도).
 */
'use strict';

const SELECT = 'post_id, permalink, reach, like_count, saved, shares, captured_at';

/** 인스타 주소에서 숏코드. 없으면 null. */
function shortcodeOf(url) {
  const m = String(url || '').match(/\/(?:p|reel|reels|tv)\/([A-Za-z0-9_-]+)/);
  return m ? m[1] : null;
}

/** LIKE 와일드카드(_ %)와 역슬래시를 글자 그대로 쓰게 막는다. 숏코드에는 _ 가 흔하다. */
function likeEscape(s) {
  return String(s).replace(/[\\%_]/g, (c) => '\\' + c);
}

/**
 * @param {object} client supabase 클라이언트
 * @param {Array<{id:string, source_instagram_url?:string}>} editorials
 * @param {{concurrency?:number, asOf?:string}} [opts]
 *   asOf 를 주면 그 시각 이전의 마지막 스냅숏을 읽는다(2026-12-11 팀 성적표: 메일이 나간 시점의 숫자).
 * @returns {Promise<{rows:Array<object>, error:(string|null)}>}
 *   rows 는 ig_post_latest 와 같은 칸 이름(editorial_id, permalink, reach, like_count, saved, shares, captured_at).
 */
async function latestIgRowsForEditorials(client, editorials, opts) {
  const concurrency = Math.max(1, (opts && opts.concurrency) || 5);
  const asOf = (opts && opts.asOf) ? String(opts.asOf) : null;
  const jobs = [];
  for (const e of (editorials || [])) {
    const code = e && shortcodeOf(e.source_instagram_url);
    if (code) jobs.push({ id: e.id, code });
  }
  const rows = [];
  let error = null;
  for (let i = 0; i < jobs.length; i += concurrency) {
    const part = jobs.slice(i, i + concurrency);
    const results = await Promise.all(part.map((j) => {
      let q = client.from('ig_post_metric').select(SELECT)
        .ilike('permalink', '%/' + likeEscape(j.code) + '/%');
      if (asOf) q = q.lte('captured_at', asOf);
      return q.order('captured_at', { ascending: false })
        .limit(1)
        .then((r) => ({ j, r }), (err) => ({ j, r: { error: err } }));
    }));
    for (const { j, r } of results) {
      if (r && r.error) { error = error || String((r.error && r.error.message) || r.error); continue; }
      const row = r && Array.isArray(r.data) ? r.data[0] : null;
      if (row) rows.push(Object.assign({ editorial_id: j.id }, row));
    }
  }
  return { rows, error };
}

module.exports = { latestIgRowsForEditorials, shortcodeOf, likeEscape };
