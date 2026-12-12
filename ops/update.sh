#!/bin/bash
# On the Mac Studio: pull and restart the site. From anywhere on the tailnet:
#   ssh ola@<the Studio> 'bash ~/casbs-agents/ops/update.sh'
set -euo pipefail
export PATH=/opt/homebrew/bin:/usr/local/bin:$PATH
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
git -C "$ROOT" pull -q --ff-only
launchctl kickstart -k "gui/$(id -u)/cx.casbs-agents.server" 2>/dev/null || { echo "not installed yet: run ops/install.sh"; exit 1; }
sleep 3
curl -s -o /dev/null -w "the site answers %{http_code}\n" -m 5 http://localhost:4810/
git -C "$ROOT" log --oneline -1
LAST=$(ls -t /Volumes/OlaBackup1/casbs-agents-backups/*.tar.age 2>/dev/null | head -1 || true)
echo "newest backup: ${LAST:-none yet}"
