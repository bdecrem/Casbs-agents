#!/bin/bash
# On the Mac Studio, once: the site (port 4810), its tunnel (casbs-agents.tunn3l.sh) and the daily backup.
#   git clone https://github.com/bdecrem/Casbs-agents.git ~/casbs-agents && bash ~/casbs-agents/ops/install.sh
# Settings live in ~/.casbs-agents.env (chmod 600), written here the first time. The data lives in
# ~/casbs-agents-data, outside the checkout, so a fresh clone never touches it.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PORT=4810
DATA="$HOME/casbs-agents-data"
ENVF="$HOME/.casbs-agents.env"
LOGS="$HOME/Library/Logs/casbs-agents"
NODE=/opt/homebrew/bin/node
mkdir -p "$LOGS" "$DATA" "$HOME/Library/LaunchAgents" "$HOME/Library/Logs/tunn3l"
chmod 700 "$DATA"
test -x "$NODE" || { echo "missing $NODE"; exit 1; }
test -x "$HOME/.tunn3l/bin/tunn3l" || { echo "missing ~/.tunn3l/bin/tunn3l"; exit 1; }

if [ ! -f "$ENVF" ]; then
  umask 077
  cat > "$ENVF" <<ENV
PORT=$PORT
CASBS_AGENTS_DATA=$DATA
CASBS_AGENTS_ORIGIN=https://casbs-agents.tunn3l.sh
CASBS_AGENTS_TRUST_PROXY=1
ENV
fi

plist() { # label, then the <dict> body
  cat > "$HOME/Library/LaunchAgents/$1.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$1</string>
$2
  <key>EnvironmentVariables</key><dict>
    <key>HOME</key><string>$HOME</string>
    <key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string>
  </dict>
</dict></plist>
PLIST
}

plist cx.casbs-agents.server "
  <key>ProgramArguments</key><array>
    <string>/bin/bash</string><string>-c</string>
    <string>set -a; . $ENVF; set +a; exec $NODE --no-warnings $ROOT/server.mjs</string>
  </array>
  <key>WorkingDirectory</key><string>$ROOT</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>StandardOutPath</key><string>$LOGS/server.out.log</string>
  <key>StandardErrorPath</key><string>$LOGS/server.err.log</string>"

plist sh.tunn3l.casbs-agents "
  <key>ProgramArguments</key><array>
    <string>$HOME/.tunn3l/bin/tunn3l</string><string>http</string><string>$PORT</string><string>--subdomain</string><string>casbs-agents</string>
  </array>
  <key>WorkingDirectory</key><string>$HOME</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>StandardOutPath</key><string>$HOME/Library/Logs/tunn3l/tunnel-casbs-agents.out.log</string>
  <key>StandardErrorPath</key><string>$HOME/Library/Logs/tunn3l/tunnel-casbs-agents.err.log</string>"

plist cx.casbs-agents.backup "
  <key>ProgramArguments</key><array>
    <string>/bin/bash</string><string>$ROOT/ops/backup.sh</string>
  </array>
  <key>StartCalendarInterval</key><dict><key>Hour</key><integer>4</integer><key>Minute</key><integer>10</integer></dict>
  <key>StandardOutPath</key><string>$LOGS/backup.log</string>
  <key>StandardErrorPath</key><string>$LOGS/backup.log</string>"

for job in cx.casbs-agents.server sh.tunn3l.casbs-agents cx.casbs-agents.backup; do
  launchctl bootout "gui/$(id -u)/$job" 2>/dev/null || true
  launchctl bootstrap "gui/$(id -u)" "$HOME/Library/LaunchAgents/$job.plist"
done
sleep 4
curl -s -o /dev/null -w "the site answers %{http_code} on $PORT\n" -m 5 "http://localhost:$PORT/"
