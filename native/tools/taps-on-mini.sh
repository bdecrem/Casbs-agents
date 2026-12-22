#!/bin/bash
# Uses the iPhone app with a finger, the way Bart did when builds 6 to 8 froze (Dec 18, 2026): sign in, open a project,
# type, go back, leave, quit, start again, open a project. A made-up Workshop runs on this computer; the app, its
# simulator and the test (UITests/Taps.swift) run on the Mac mini, with the Xcode that builds the TestFlight archive
# (the test runner cannot reach a simulator under this Mac's beta Xcode). tools/launch-check.sh runs it as its case 4.
#   tools/taps-on-mini.sh [dir]     pictures and taps.log go to dir/taps
set -uo pipefail
W="$(cd "$(dirname "$0")/.." && pwd)"; OUT="${1:-$(mktemp -d "${TMPDIR:-/tmp}/workshop-taps.XXXXXX")}/mini"; MINI=${MINI:-admin@100.95.51.98}
SITE="$(cd "$W/.." && pwd)"; PORT=4817; BASE=http://localhost:$PORT; PW=made-up-pass-$PORT
rm -rf "$OUT"; mkdir -p $OUT/data; DATA=$OUT/data
printf 'made-up-token\n' > $DATA/claude-token; chmod 600 $DATA/claude-token
(cd "$SITE"; env -i PATH="$PATH" HOME="$HOME" PORT=$PORT CASBS_AGENTS_DATA="$DATA" CASBS_AGENTS_ORIGIN="$BASE" CASBS_AGENTS_OWNERS=owner@example.org CASBS_AGENTS_CLAUDE_URL=http://127.0.0.1:9 CASBS_AGENTS_CLAUDE_TOKEN_FILE="$DATA/claude-token" CASBS_AGENTS_BOX=stand-in nohup node --no-warnings server.mjs > $OUT/server.log 2>&1 & echo $! > $OUT/server.pid)
trap 'kill $(cat $OUT/server.pid) 2>/dev/null; rm -rf $DATA' EXIT
J=$OUT/jar; H="Origin: $BASE"
for i in $(seq 1 20); do curl -s -o /dev/null http://localhost:$PORT/signup && break; sleep 0.5; done
CS=$(curl -s -c $J -b $J http://localhost:$PORT/signup | grep -o 'name="csrf" value="[^"]*"' | head -1 | sed 's/.*value="//;s/"//')
curl -s -c $J -b $J -H "$H" -o /dev/null http://localhost:$PORT/signup --data-urlencode "csrf=$CS" --data-urlencode "name=Bea Dale" --data-urlencode "email=owner@example.org" --data-urlencode "password=$PW" --data-urlencode "fellowship_year=2026-27" --data-urlencode "affiliation=Somewhere"
CS=$(curl -s -b $J http://localhost:$PORT/api/me | python3 -c "import sys,json; print(json.load(sys.stdin)['csrf'])")
for n in "Bird songs:researcher" "Sleep and screens:reporter" "Tide pools:researcher"; do curl -s -c $J -b $J -H "$H" -o /dev/null http://localhost:$PORT/new --data-urlencode "csrf=$CS" --data-urlencode "type=${n#*:}" --data-urlencode "name=${n%:*}"; done
cd $W && xcodegen generate -q && rsync -a --delete --exclude brand --exclude 'out-*.xcarchive' ./ $MINI:workshop-ship/
ssh -R $PORT:localhost:$PORT $MINI "bash -s" <<REMOTE
set -uo pipefail
cd ~/workshop-ship; B=cx.ola.workshop; O=~/workshop-taps-out; rm -rf \$O; mkdir -p \$O
xcodebuild -project Workshop.xcodeproj -scheme WorkshopPhone -configuration Release -derivedDataPath ~/workshop-sim-dd -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO build 2>&1 | grep -E 'error:|BUILD' | sort -u
U=\$(xcrun simctl create workshop-taps "iPhone 17"); trap "xcrun simctl shutdown \$U 2>/dev/null; xcrun simctl delete \$U" EXIT
xcrun simctl boot \$U; xcrun simctl bootstatus \$U >/dev/null 2>&1
xcrun simctl install \$U ~/workshop-sim-dd/Build/Products/Release-iphonesimulator/Workshop.app; sleep 15
for try in 1 2 3; do
  xcrun simctl launch \$U \$B -WorkshopBase $BASE -WorkshopEmail owner@example.org -WorkshopPassword $PW >/dev/null
  for i in \$(seq 1 15); do sleep 2; P=\$(xcrun simctl get_app_container \$U \$B data)/Library/Preferences/\$B; xcrun simctl spawn \$U defaults read "\$P" me.cache >/dev/null 2>&1 && break 2; done
  xcrun simctl terminate \$U \$B; sleep 1
done
xcrun simctl spawn \$U defaults read "\$P" me.cache >/dev/null 2>&1 && echo "signed in" || echo "SIGN-IN FAILED"
sleep 6
xcrun simctl terminate \$U \$B; sleep 1
for k in WorkshopEmail WorkshopPassword WorkshopBase; do xcrun simctl spawn \$U defaults delete "\$P" \$k 2>/dev/null; done
TEST_RUNNER_WORKSHOP_EMAIL=owner@example.org TEST_RUNNER_WORKSHOP_PASSWORD=$PW TEST_RUNNER_WORKSHOP_BASE=$BASE TEST_RUNNER_WORKSHOP_OUT=\$O xcodebuild test -project Workshop.xcodeproj -scheme WorkshopTaps -only-testing:WorkshopTaps/Taps -destination "platform=iOS Simulator,id=\$U" -derivedDataPath ~/workshop-taps-dd > \$O/taps.log 2>&1
grep -E "TAPS|XCTAssert|error:|Test Case|TEST (SUCCEEDED|FAILED)|hung" \$O/taps.log | cut -c1-260 | head -30
REMOTE
rsync -a $MINI:workshop-taps-out/ $OUT/taps/ 2>/dev/null; ls $OUT/taps
grep -q "TEST SUCCEEDED" $OUT/taps/taps.log && echo "taps passed" || { echo "FAILED: used, quit, restarted: the app did not answer a finger (see $OUT/taps)"; exit 1; }
