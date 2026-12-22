#!/bin/bash
#
# PAP 패션 필름 워커 (맥미니용) — 2026-12-22
# ─────────────────────────────────────────────────────────────
# 도메니코: "에디토리얼 발행을 누르면 너가 비디오를 다운받아서 비디오의 가장 앞에 PAP 로고를 2초간
#           떴다가 사라지게 삽입하고 유튜브에 크레딧과 설명과 함께 올린다음에 다시 그걸 미러링해서
#           웹사이트 필름페이지에 올려주면돼"   (처리: 맥미니 · 로고: 영상 위 겹치기 · 바로 공개)
#
# launchd 가 10분마다 부른다(scripts/필름워커-설치.command 가 등록). 한 번에 한 편만.
#   1) 서버에 일감 묻기        GET  /api/films/worker?action=next     (서버가 제출자 링크를 받을 수 있는 주소로 풀어 줌)
#   2) 내려받기                curl (이어받기 가능). zip 이면 풀어서 가장 큰 영상 파일
#   3) 처음 2초에 로고 겹치기  ffmpeg — 흰 PAP 로고가 가운데에 0.4초 동안 나타나고, 1.6초부터 0.4초 동안 사라진다
#   4) 업로드 세션 받기        POST action=session (유튜브 열쇠는 서버에만 있다. 여기엔 이번 한 편짜리 주소만 온다)
#   5) 유튜브로 밀어 넣기      curl PUT (끊기면 이어서)
#   6) 끝 알리기               POST action=done  → 서버가 필름 페이지에 공개 등록 + 텔레그램
#   실패하면 action=fail (서버가 3번까지 다시 내준다)
#
# 설정: ~/.pap-film-worker.env   (설치 파일이 만든다. FILM_WORKER_SECRET=...)
# 로그: ~/Library/Logs/pap-film-worker.log
# 작업 폴더: ~/PAP-film-work/<일감 id>/   (성공하면 비운다)
#
# 손으로 한 번 돌리기:  bash tools/pap-film-worker.sh

set -uo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:$PATH"

API="${PAP_FILM_API:-https://www.pap-magazine.com/api/films/worker}"
LOG="${PAP_FILM_LOG:-$HOME/Library/Logs/pap-film-worker.log}"
WORK="${PAP_FILM_WORK:-$HOME/PAP-film-work}"
LOCK="$HOME/.pap-film-worker.lock"
ENVF="${PAP_FILM_ENV:-$HOME/.pap-film-worker.env}"
LOGO_URL="${PAP_FILM_LOGO_URL:-https://www.pap-magazine.com/pap-logo-white.png}"
CRF="${PAP_FILM_CRF:-17}"
# 2026-12-22 20 → 8. 첫날 맥미니 여유가 18GB 라 20GB 기준에 걸려 서버에 한 번도 묻지 못했다.
# 필름 한 편은 보통 원본 1~3GB + 결과 1~3GB 다. 8GB 면 한 편은 처리된다. (디스크는 도메니코에게 정리 요청)
MIN_FREE_GB="${PAP_FILM_MIN_FREE_GB:-8}"

mkdir -p "$(dirname "$LOG")" "$WORK"
log() { echo "[$(date '+%F %T')] $*" >> "$LOG"; [ -t 1 ] && echo "$*"; return 0; }

# ── JSON 한 칸 읽기 (맥: osascript JXA / 그 밖: node) ──
jget() {
  local json="$1" path="$2"
  if command -v osascript >/dev/null 2>&1; then
    osascript -l JavaScript -e 'function run(a){var o;try{o=JSON.parse(a[0])}catch(e){return ""};var v=a[1].split(".").reduce(function(x,k){return x==null?x:x[k]},o);return v==null?"":String(v)}' "$json" "$path" 2>/dev/null
  else
    node -e 'let o;try{o=JSON.parse(process.argv[1])}catch(e){process.exit(0)};const v=process.argv[2].split(".").reduce((x,k)=>x==null?x:x[k],o);if(v!=null)process.stdout.write(String(v))' "$json" "$path" 2>/dev/null
  fi
}
jstr() { # 문자열을 JSON 따옴표 문자열로
  printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' | tr '\n\r\t' '   ' | sed -e 's/^/"/' -e 's/$/"/'
}

[ -f "$ENVF" ] && . "$ENVF"
if [ -z "${FILM_WORKER_SECRET:-}" ]; then log "⚠️ $ENVF 에 FILM_WORKER_SECRET 없음 — 설치 파일을 다시 실행하세요."; exit 0; fi

# ── 한 번에 하나 (mkdir 은 원자적) ──
if ! mkdir "$LOCK" 2>/dev/null; then
  if [ -n "$(find "$LOCK" -maxdepth 0 -mmin +360 2>/dev/null)" ]; then
    log "⚠️ 6시간 넘은 잠금 — 앞선 실행이 죽은 것으로 보고 풀었다"; rmdir "$LOCK" 2>/dev/null; mkdir "$LOCK" 2>/dev/null || exit 0
  else
    exit 0
  fi
fi
trap 'rmdir "$LOCK" 2>/dev/null' EXIT

api() { # api <action> [json-body]
  local action="$1" body="${2:-}"
  if [ -z "$body" ]; then
    curl -sS --max-time 60 -H "Authorization: Bearer $FILM_WORKER_SECRET" \
      "$API?action=$action&worker=$(hostname -s 2>/dev/null || echo mac)" 2>>"$LOG"
  else
    curl -sS --max-time 60 -X POST -H "Authorization: Bearer $FILM_WORKER_SECRET" -H 'Content-Type: application/json' \
      --data "$body" "$API?action=$action" 2>>"$LOG"
  fi
}

JOB_ID=""
fail() { # fail <stage> <message>
  log "❌ [$1] $2"
  [ -n "$JOB_ID" ] && api fail "{\"id\":\"$JOB_ID\",\"stage\":$(jstr "$1"),\"error\":$(jstr "$2")}" >/dev/null
  exit 1
}

command -v ffmpeg >/dev/null 2>&1 || { log "❌ ffmpeg 없음 — 'brew install ffmpeg'"; exit 1; }
command -v ffprobe >/dev/null 2>&1 || { log "❌ ffprobe 없음 — 'brew install ffmpeg'"; exit 1; }

FREE_GB=$(df -g "$WORK" 2>/dev/null | awk 'NR==2{print $4}')
[ -z "$FREE_GB" ] && FREE_GB=$(df -BG "$WORK" 2>/dev/null | awk 'NR==2{gsub("G","",$4);print $4}')
if [ -n "$FREE_GB" ] && [ "$FREE_GB" -lt "$MIN_FREE_GB" ]; then log "⚠️ 디스크 여유 ${FREE_GB}GB < ${MIN_FREE_GB}GB — 이번 회차 쉼"; exit 0; fi

# ── 1) 일감 ──
RESP="$(api next)"
if [ -z "$RESP" ]; then log "⚠️ 서버 응답 없음"; exit 0; fi
if [ -n "$(jget "$RESP" error)" ]; then log "⚠️ 서버: $(jget "$RESP" error)"; exit 0; fi
JOB_ID="$(jget "$RESP" job.id)"
[ -z "$JOB_ID" ] && exit 0   # 할 일 없음 (조용히)
TITLE="$(jget "$RESP" job.title)"
URL="$(jget "$RESP" job.url)"
PROVIDER="$(jget "$RESP" job.provider)"
log "▶ 시작: $TITLE ($PROVIDER) job=$JOB_ID"

D="$WORK/$JOB_ID"; mkdir -p "$D"

process_and_upload() {
# ── 2) 내려받기 ──
api progress "{\"id\":\"$JOB_ID\",\"stage\":\"download\"}" >/dev/null
SRC="$D/source.bin"
if ! curl -fsSL --retry 3 --retry-delay 15 --connect-timeout 30 -C - -A 'Mozilla/5.0 (Macintosh) PAP-film-worker' -o "$SRC" "$URL" 2>>"$LOG"; then
  # 이어받기가 안 되는 서버는 처음부터 한 번 더
  rm -f "$SRC"
  curl -fsSL --retry 2 --retry-delay 15 --connect-timeout 30 -A 'Mozilla/5.0 (Macintosh) PAP-film-worker' -o "$SRC" "$URL" 2>>"$LOG" || fail download "내려받기 실패 ($PROVIDER)"
fi
[ "$(wc -c < "$SRC" | tr -d ' ')" -gt 100000 ] || fail download "받은 파일이 너무 작음 (링크 만료·로그인 화면일 수 있음)"

VIDEO="$SRC"
MIME="$(file -b --mime-type "$SRC" 2>/dev/null || echo)"
if [ "$MIME" = "application/zip" ]; then
  mkdir -p "$D/unzip" && unzip -q -o "$SRC" -d "$D/unzip" 2>>"$LOG" || fail unzip "zip 풀기 실패"
  VIDEO="$(find "$D/unzip" -type f \( -iname '*.mp4' -o -iname '*.mov' -o -iname '*.m4v' -o -iname '*.mxf' -o -iname '*.mkv' -o -iname '*.avi' -o -iname '*.webm' \) ! -name '._*' -print0 2>/dev/null \
    | xargs -0 ls -S 2>/dev/null | head -1)"
  [ -n "$VIDEO" ] || fail unzip "zip 안에 영상 파일이 없음"
  log "  zip 안에서 고른 파일: $(basename "$VIDEO")"
fi

# ── 3) 로고 겹치기 ──
api progress "{\"id\":\"$JOB_ID\",\"stage\":\"encode\"}" >/dev/null
DIM="$(ffprobe -v error -select_streams v:0 -show_entries stream=width,height -of csv=s=x:p=0 "$VIDEO" 2>>"$LOG" | head -1)"
W="${DIM%x*}"; H="${DIM#*x}"
[[ "$W" =~ ^[0-9]+$ ]] && [[ "$H" =~ ^[0-9]+$ ]] || fail probe "영상으로 열 수 없는 파일 (ffprobe)"
LOGO="$WORK/pap-logo-white.png"
if [ ! -s "$LOGO" ] || [ -n "$(find "$LOGO" -mtime +7 2>/dev/null)" ]; then
  curl -fsS --max-time 30 -o "$LOGO.tmp" "$LOGO_URL" 2>>"$LOG" && mv "$LOGO.tmp" "$LOGO"
fi
[ -s "$LOGO" ] || fail encode "로고 파일을 받지 못함"
# 로고 폭: 가로 영상은 화면 폭의 22%, 세로 영상은 40%. 짝수로.
if [ "$H" -gt "$W" ]; then LW=$(( W * 40 / 100 )); else LW=$(( W * 22 / 100 )); fi
LW=$(( LW / 2 * 2 )); [ "$LW" -lt 64 ] && LW=64
OUT="$D/final.mp4"
FILTER="[1:v]scale=${LW}:-2,format=rgba,fade=t=in:st=0:d=0.4:alpha=1,fade=t=out:st=1.6:d=0.4:alpha=1[lg];[0:v][lg]overlay=(W-w)/2:(H-h)/2:eof_action=pass:format=auto,format=yuv420p[v]"
if ! ERR=$(ffmpeg -nostdin -y -loglevel error -i "$VIDEO" -loop 1 -t 2 -i "$LOGO" \
      -filter_complex "$FILTER" -map "[v]" -map '0:a?' \
      -c:v libx264 -preset slow -crf "$CRF" -c:a aac -b:a 320k -movflags +faststart "$OUT" 2>&1); then
  fail encode "ffmpeg 실패: $(echo "$ERR" | tail -3 | tr '\n' ' ')"
fi
BYTES="$(wc -c < "$OUT" | tr -d ' ')"
[ "$BYTES" -gt 100000 ] || fail encode "결과 파일이 비정상적으로 작음"
log "  로고 겹치기 완료: ${W}x${H}, $((BYTES/1048576))MB"

# ── 4) 업로드 세션 ──
S="$(api session "{\"id\":\"$JOB_ID\",\"bytes\":$BYTES}")"
SESSION="$(jget "$S" session_url)"
[ -n "$SESSION" ] || fail session "업로드 세션 실패: $(jget "$S" error) $(jget "$S" status)"

# ── 5) 업로드 (끊기면 이어서, 최대 6번) ──
RESPF="$D/yt.json"
for TRY in 1 2 3 4 5 6; do
  if [ "$TRY" = "1" ]; then
    CODE=$(curl -sS -o "$RESPF" -w '%{http_code}' -X PUT -H 'Content-Type: video/mp4' --upload-file "$OUT" "$SESSION" 2>>"$LOG")
  else
    # 어디까지 받았는지 묻는다
    RANGE=$(curl -sS -o /dev/null -D - -X PUT -H 'Content-Length: 0' -H "Content-Range: bytes */$BYTES" "$SESSION" 2>>"$LOG" | tr -d '\r' | awk -F': ' 'tolower($1)=="range"{print $2}')
    DONE_TO=$(echo "$RANGE" | sed -n 's/^bytes=0-\([0-9]*\)$/\1/p')
    START=$(( ${DONE_TO:--1} + 1 ))
    tail -c +$(( START + 1 )) "$OUT" > "$D/rest.bin"
    CODE=$(curl -sS -o "$RESPF" -w '%{http_code}' -X PUT -H 'Content-Type: video/mp4' \
      -H "Content-Range: bytes $START-$(( BYTES - 1 ))/$BYTES" --upload-file "$D/rest.bin" "$SESSION" 2>>"$LOG")
    rm -f "$D/rest.bin"
  fi
  if [ "$CODE" = "200" ] || [ "$CODE" = "201" ]; then VID="$(jget "$(cat "$RESPF")" id)"; break; fi
  log "  업로드 끊김 (HTTP $CODE) — $TRY 번째, 30초 뒤 이어서"
  sleep 30
done
[ -n "$VID" ] || fail upload "유튜브 업로드 실패 (마지막 HTTP $CODE)"
# 올린 영상 번호를 먼저 적어 둔다. 끝 알림이 실패해도 다음 회차에 **다시 올리지 않고** 등록만 다시 한다(중복 업로드 방지).
echo "$VID" > "$D/youtube_id"
log "  유튜브: https://youtu.be/$VID"
}

VID=""
if [ -s "$D/youtube_id" ]; then
  VID="$(cat "$D/youtube_id")"
  log "  이 일감은 이미 유튜브에 올렸음($VID) — 다시 올리지 않고 등록만 다시 한다"
else
  process_and_upload
fi

# ── 6) 끝 (3번까지) ──
R=""
for TRY in 1 2 3; do
  R="$(api done "{\"id\":\"$JOB_ID\",\"youtube_id\":\"$VID\"}")"
  [ "$(jget "$R" ok)" = "true" ] && break
  sleep 20
done
if [ "$(jget "$R" ok)" != "true" ]; then
  log "⚠️ 유튜브는 올라갔는데 서버 등록 실패: $R (영상 $VID). 작업 폴더에 번호를 남겨 두었으니 다음 회차에 등록만 다시 시도한다"
  exit 1
fi
log "✅ 완료: $TITLE → $VID (필름 $(jget "$R" film_id))"
rm -rf "$D"
exit 0
