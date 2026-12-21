#!/bin/bash
# Launches the iPhone app the way a person's phone does after an update, and fails if it does not come up.
# Run it before every upload to TestFlight (build 6 went out without it and froze on launch; Bart, Dec 18, 2026).
#
#   tools/launch-check.sh [dir]     pictures and sheet.png go to dir (default: a new folder in $TMPDIR)
#
# It builds the Release configuration (what TestFlight gets) for the simulator, starts a throwaway Workshop on this
# computer with a made-up account and three projects, boots its own simulator without the Simulator app (nothing on
# the screen), and launches the app three ways:
#   1  updated     signed in, a stored look and a last project from the build before, nothing remembered of /api/me
#   2  silent      the site never answers and nothing is remembered: the opening must be gone within 10 seconds
#   3  remembered  the site never answers but the list is remembered: the list must be there
# After each launch the app must still be running and idle (under 50% of a core).
#   4  touched     tools/taps-on-mini.sh: signed in, used, quit, started again, and a tap must open a project
set -euo pipefail
cd "$(dirname "$0")/.."
OUT="${1:-$(mktemp -d "${TMPDIR:-/tmp}/workshop-launch.XXXXXX")}"; mkdir -p "$OUT"
SITE="$(cd .. && pwd)"
PORT=4817; BASE="http://localhost:$PORT"; B=cx.ola.workshop; PW="made-up-pass-$PORT"
DD="$OUT/dd"; DATA="$OUT/data"; mkdir -p "$DATA"
fail() { echo "FAILED: $1"; exit 1; }

xcodegen generate >/dev/null
U=$(xcrun simctl create workshop-launch-check "iPhone 17")
cleanup() {
  [ -f "$OUT/server.pid" ] && kill "$(cat "$OUT/server.pid")" 2>/dev/null || true
  xcrun simctl shutdown "$U" 2>/dev/null || true; xcrun simctl delete "$U" 2>/dev/null || true
  rm -rf "$DD" "$DATA"
}
trap cleanup EXIT

if [ -n "${WORKSHOP_APP:-}" ]; then APP="$WORKSHOP_APP"; else
echo "building (Release, simulator)…"
xcodebuild -project Workshop.xcodeproj -scheme WorkshopPhone -configuration Release -derivedDataPath "$DD" \
  -destination "platform=iOS Simulator,id=$U" CODE_SIGNING_ALLOWED=NO build 2>&1 | grep -E "error:|BUILD" | sort -u
APP=$(find "$DD/Build/Products" -name Workshop.app -path "*iphonesimulator*" | head -1)
fi
[ -n "$APP" ] || fail "the app did not build"

# a throwaway Workshop with a made-up account and three projects
printf 'made-up-token\n' > "$DATA/claude-token"; chmod 600 "$DATA/claude-token"
lsof -tiTCP:$PORT -sTCP:LISTEN >/dev/null 2>&1 && fail "port $PORT is taken: something else is running there"
(cd "$SITE"; env -i PATH="$PATH" HOME="$HOME" PORT=$PORT CASBS_AGENTS_DATA="$DATA" CASBS_AGENTS_ORIGIN="$BASE" \
  CASBS_AGENTS_OWNERS=owner@example.org CASBS_AGENTS_CLAUDE_URL=http://127.0.0.1:9 CASBS_AGENTS_CLAUDE_TOKEN_FILE="$DATA/claude-token" \
  CASBS_AGENTS_BOX=stand-in nohup node --no-warnings server.mjs > "$OUT/server.log" 2>&1 & echo $! > "$OUT/server.pid")
J="$OUT/jar"; H="Origin: $BASE"; rm -f "$J"
for i in $(seq 1 20); do curl -s -o /dev/null "http://localhost:$PORT/signup" && break; sleep 0.5; done
CS=$(curl -s -c "$J" -b "$J" "http://localhost:$PORT/signup" | grep -o 'name="csrf" value="[^"]*"' | head -1 | sed 's/.*value="//;s/"//')
curl -s -c "$J" -b "$J" -H "$H" -o /dev/null "http://localhost:$PORT/signup" --data-urlencode "csrf=$CS" --data-urlencode "name=Bea Dale" \
  --data-urlencode "email=owner@example.org" --data-urlencode "password=$PW" --data-urlencode "fellowship_year=2026-27" --data-urlencode "affiliation=Somewhere"
CS=$(curl -s -b "$J" "http://localhost:$PORT/api/me" | python3 -c "import sys,json; print(json.load(sys.stdin)['csrf'])")
for n in "Bird songs:researcher" "Sleep and screens:reporter" "Tide pools:researcher"; do
  curl -s -c "$J" -b "$J" -H "$H" -o /dev/null "http://localhost:$PORT/new" --data-urlencode "csrf=$CS" --data-urlencode "type=${n#*:}" --data-urlencode "name=${n%:*}"
done
ME=$(curl -s -b "$J" "http://localhost:$PORT/api/me")
case "$ME" in *bird-songs*) ;; *) fail "the throwaway Workshop has no projects" ;; esac

xcrun simctl boot "$U"; xcrun simctl bootstatus "$U" >/dev/null 2>&1
xcrun simctl install "$U" "$APP"
shot() { xcrun simctl io "$U" screenshot "$OUT/$1.png" >/dev/null 2>&1; }
# the colour of one point of a picture, as rrggbb (x y in pixels)
pixel() { ffmpeg -loglevel error -i "$OUT/$1.png" -vf "crop=1:1:$2:$3" -frames:v 1 -f rawvideo -pix_fmt rgb24 - | xxd -p; }
# how red that point is, 0 to 255. On a 1206-pixel-wide screenshot in Night: the page is 11, the opening's wall above
# the house 58 (at 600, 300), the copper new-project button at the bottom of the list 243 (at 1030, 2400)
red() { echo $((16#$(pixel "$1" "$2" "$3" | cut -c1-2))); }
opening_gone() { [ "$(red "$1" 600 300)" -lt 30 ]; }
list_there() { [ "$(red "$1" 1030 2400)" -gt 200 ]; }
# the app has stored the site's answer (it is signed in and has its list)
remembered() { xcrun simctl spawn "$U" defaults read "$P" me.cache >/dev/null 2>&1; }
alive() {
  local pid; pid=$(pgrep -f "$U.*Workshop.app/Workshop" | head -1 || true)
  [ -n "$pid" ] || fail "$1: the app is not running (it crashed or was stopped by the system)"
  local cpu; cpu=$(ps -o %cpu= -p "$pid" | tr -d ' ' | cut -d. -f1)
  [ "${cpu:-0}" -lt 50 ] || fail "$1: the app is busy at ${cpu}% of a core when it should sit still"
}
prefs() { echo "$(xcrun simctl get_app_container "$U" $B data)/Library/Preferences/$B"; }
stop() { xcrun simctl terminate "$U" $B 2>/dev/null || true; sleep 1; }

# sign in once and open a project, so the device has a session and a last project
# (a simulator booted for the first time takes a while to bring an app to the front: wait until the app has stored the
# site's answer, launching it a second time if the first launch stayed behind the home screen)
sleep 15
P=""
for try in 1 2 3; do
  xcrun simctl launch "$U" $B -WorkshopBase "$BASE" -WorkshopEmail owner@example.org -WorkshopPassword "$PW" -WorkshopOpen /bea/bird-songs >/dev/null
  for i in $(seq 1 20); do
    sleep 2; P=$(prefs)
    xcrun simctl spawn "$U" defaults read "$P" me.cache >/dev/null 2>&1 && break 2
  done
  stop
done
xcrun simctl spawn "$U" defaults read "$P" me.cache >/dev/null 2>&1 || fail "signing in: the app never stored the site's answer"
sleep 3; shot 0-signed-in; alive "signing in"; stop
for k in WorkshopEmail WorkshopPassword WorkshopOpen WorkshopBase; do xcrun simctl spawn "$U" defaults delete "$P" $k 2>/dev/null || true; done

echo "1 updated…"
xcrun simctl spawn "$U" defaults delete "$P" me.cache; xcrun simctl spawn "$U" defaults delete "$P" look.movedToNight 2>/dev/null || true
xcrun simctl spawn "$U" defaults write "$P" look light
xcrun simctl launch "$U" $B -WorkshopBase "$BASE" >/dev/null; sleep 8; shot 1-updated; alive "updated"
[ "$(xcrun simctl spawn "$U" defaults read "$P" look)" = night ] || fail "updated: the look is not Night after the first launch"
opening_gone 1-updated && list_there 1-updated || fail "updated: the list is not on the screen after 8 seconds (see 1-updated.png)"
stop

echo "2 silent…"
xcrun simctl spawn "$U" defaults delete "$P" me.cache
xcrun simctl launch "$U" $B -WorkshopBase http://10.255.255.1 >/dev/null; sleep 10; shot 2-silent; alive "silent"
opening_gone 2-silent || fail "silent: the opening is still on the screen after 10 seconds (see 2-silent.png)"
stop

echo "3 remembered…"
xcrun simctl launch "$U" $B -WorkshopBase "$BASE" >/dev/null
for i in $(seq 1 20); do sleep 2; remembered && break; done
remembered || fail "remembered: the app did not store the site's answer"
stop
xcrun simctl launch "$U" $B -WorkshopBase http://10.255.255.1 >/dev/null; sleep 8; shot 3-remembered; alive "remembered"
opening_gone 3-remembered && list_there 3-remembered || fail "remembered: the list is not on the screen after 8 seconds (see 3-remembered.png)"
stop

echo "4 used, quit, restarted, touched (on the mini)…"
kill "$(cat "$OUT/server.pid")" 2>/dev/null || true; rm -f "$OUT/server.pid"
tools/taps-on-mini.sh "$OUT" | grep -E "TAPS|taps passed|FAILED|error:" | cut -c1-240
[ "${PIPESTATUS[0]}" = 0 ] || fail "used, quit, restarted: the app did not answer a finger"

ffmpeg -loglevel error -y -i "$OUT/1-updated.png" -i "$OUT/2-silent.png" -i "$OUT/3-remembered.png" \
  -filter_complex "[0]scale=400:-1[a];[1]scale=400:-1[b];[2]scale=400:-1[c];[a][b][c]hstack=inputs=3" "$OUT/sheet.png"
echo "launch check passed: look at $OUT/sheet.png (updated, silent, remembered)"
