#!/bin/bash
# On the Mac Studio: pull and restart the site. From anywhere on the tailnet:
#   ssh ola@<the Studio> 'bash ~/casbs-agents/ops/update.sh'
set -euo pipefail
export PATH=/opt/homebrew/bin:/usr/local/bin:$PATH
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
git -C "$ROOT" fetch -q
NEW=$(git -C "$ROOT" rev-parse '@{u}')
# the Workshop's two hard rules (check/rules.mjs), in the version about to run and on it, before anything changes here
if git -C "$ROOT" cat-file -e "$NEW:check/rules.mjs" 2>/dev/null; then
  RULES=$(mktemp -d)
  git -C "$ROOT" show "$NEW:check/rules.mjs" > "$RULES/rules.mjs"
  node --no-warnings "$RULES/rules.mjs" --root "$ROOT" --ref "$NEW" || { rm -rf "$RULES"; echo "not deployed: the commit breaks a hard rule (above); the site runs on as it was"; exit 1; }
  rm -rf "$RULES"
fi
git -C "$ROOT" merge -q --ff-only "$NEW"
launchctl kickstart -k "gui/$(id -u)/cx.casbs-agents.server" 2>/dev/null || { echo "not installed yet: run ops/install.sh"; exit 1; }
sleep 3
curl -s -o /dev/null -w "the site answers %{http_code}\n" -m 5 http://localhost:4810/
git -C "$ROOT" log --oneline -1
LAST=$(ls -t /Volumes/OlaBackup1/casbs-agents-backups/*.tar.age 2>/dev/null | head -1 || true)
echo "newest backup: ${LAST:-none yet}"
