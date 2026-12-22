#!/bin/bash
# PAP 패션 필름 워커 설치 (2026-12-22) — scripts/필름워커-설치.command 를 더블클릭하면 이 파일이 돈다
# (.command 는 .gitignore 대상이라, 내용은 추적되는 이 파일에 둔다)
# 하는 일:
#   1) 맥미니와 서버가 서로 알아보는 비밀값을 만든다(이미 있으면 그대로 쓴다) → ~/.pap-film-worker.env
#   2) 10분마다 tools/pap-film-worker.sh 를 부르도록 launchd 에 등록한다
#   3) 비밀값을 클립보드에 복사한다 → Vercel 에 붙여 넣는 건 도메니코가 직접
# 다시 실행해도 안전하다(비밀값은 바뀌지 않고, 클립보드에 다시 복사된다).
# 해제: launchctl unload ~/Library/LaunchAgents/com.pap.filmworker.plist
REPO="/Users/pap/Documents/문서/PAP_Magazine_Deploy"
PLIST="$HOME/Library/LaunchAgents/com.pap.filmworker.plist"
ENVF="$HOME/.pap-film-worker.env"
mkdir -p "$HOME/Library/LaunchAgents" "$HOME/Library/Logs" "$HOME/PAP-film-work"
chmod +x "$REPO/tools/pap-film-worker.sh"

if ! grep -q '^FILM_WORKER_SECRET=..' "$ENVF" 2>/dev/null; then
  umask 077
  echo "FILM_WORKER_SECRET=$(openssl rand -hex 32)" > "$ENVF"
  NEW=1
fi
chmod 600 "$ENVF"

cat > "$PLIST" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.pap.filmworker</string>
  <key>ProgramArguments</key><array>
    <string>/bin/bash</string>
    <string>$REPO/tools/pap-film-worker.sh</string>
  </array>
  <key>StartInterval</key><integer>600</integer>
  <key>RunAtLoad</key><true/>
  <key>Nice</key><integer>5</integer>
  <key>EnvironmentVariables</key><dict>
    <key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
  </dict>
  <key>StandardErrorPath</key><string>$HOME/Library/Logs/pap-film-worker.err.log</string>
</dict></plist>
PL
launchctl unload "$PLIST" 2>/dev/null
launchctl load "$PLIST"
sleep 2

echo ""
if launchctl list | grep -q com.pap.filmworker; then
  echo "✅ 필름 워커 등록 완료 — 10분마다 서버에 일감을 묻습니다."
else
  echo "🚨 등록 실패 — 이 창 내용을 클로드에게 보여주세요."
fi
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
command -v ffmpeg >/dev/null 2>&1 || echo "⚠️ ffmpeg 이 없습니다. 터미널에서 'brew install ffmpeg' 를 먼저 하세요."

grep '^FILM_WORKER_SECRET=' "$ENVF" | cut -d= -f2- | tr -d '\n' | pbcopy
echo ""
echo "📋 비밀값을 클립보드에 복사했습니다. (화면에는 보이지 않습니다)"
echo ""
echo "이제 Vercel 에 넣어 주세요:"
echo "  1. vercel.com → pap-magazine-v2 → Settings → Environment Variables"
echo "  2. Key 에 FILM_WORKER_SECRET, Value 에 붙여넣기(⌘V), Environment 는 Production"
echo "  3. Save 누른 뒤, 클로드에게 '넣었어' 라고 말하기 (배포는 클로드가 다음 푸시 때 같이 합니다)"
[ -n "${NEW:-}" ] && echo "" && echo "(새 비밀값을 만들었습니다. Vercel 에 넣기 전까지 워커는 조용히 기다립니다.)"
echo ""
echo "   기록: ~/Library/Logs/pap-film-worker.log"
read -p "엔터를 누르면 창이 닫힙니다..."
