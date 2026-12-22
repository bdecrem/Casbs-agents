#!/bin/bash
# Takes newsletters through the iPhone app with a finger (UITests/Reporter.swift): a Workshop with made-up newsletters at
# each step (check/stage.mjs) runs on this computer, the app and the test on the Mac mini, as in tools/taps-on-mini.sh.
#   tools/reporter-on-mini.sh [dir]     pictures and reporter.log go to dir/reporter: look at them
# Run it before an upload that changed Reporter's screens, after tools/launch-check.sh.
set -uo pipefail
W="$(cd "$(dirname "$0")/.." && pwd)"; OUT="${1:-$(mktemp -d "${TMPDIR:-/tmp}/workshop-reporter.XXXXXX")}/reporter"; MINI=${MINI:-admin@100.95.51.98}; PORT=${PORT:-4811}
rm -rf "$OUT"; mkdir -p "$OUT"; DATA="$(mktemp -d "${TMPDIR:-/tmp}/workshop-stage.XXXXXX")"
lsof -tiTCP:$PORT -sTCP:LISTEN >/dev/null 2>&1 && { echo "FAILED: port $PORT is taken"; exit 1; }
PORT=$PORT node --no-warnings "$W/../check/stage.mjs" "$DATA/data" > "$OUT/stage.log" 2>&1 & STAGE=$!
trap 'kill $STAGE 2>/dev/null; rm -rf "$DATA"' EXIT
for i in $(seq 1 60); do grep -q READY "$OUT/stage.log" && break; kill -0 $STAGE 2>/dev/null || break; sleep 1; done
grep -q READY "$OUT/stage.log" || { echo "FAILED: the made-up Workshop did not start"; cat "$OUT/stage.log"; exit 1; }
cd "$W" && xcodegen generate -q && rsync -a --delete --exclude brand --exclude 'out-*.xcarchive' ./ "$MINI:workshop-ship/"
ssh -R $PORT:localhost:$PORT "$MINI" "PORT=$PORT bash -s" <<'REMOTE'
set -uo pipefail
cd ~/workshop-ship; O=~/workshop-reporter-out; rm -rf $O; mkdir -p $O
xcodebuild -project Workshop.xcodeproj -scheme WorkshopPhone -configuration Release -derivedDataPath ~/workshop-sim-dd -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO build 2>&1 | grep -E 'error:|BUILD' | sort -u &
U=$(xcrun simctl create workshop-reporter "iPhone 17" 2>/dev/null); trap "xcrun simctl shutdown $U 2>/dev/null; xcrun simctl delete $U" EXIT
xcrun simctl boot $U; xcrun simctl bootstatus $U >/dev/null 2>&1; wait
xcrun simctl install $U ~/workshop-sim-dd/Build/Products/Release-iphonesimulator/Workshop.app; sleep 10
TEST_RUNNER_WORKSHOP_EMAIL=owner@example.org TEST_RUNNER_WORKSHOP_PASSWORD=made-up-pass-4811 TEST_RUNNER_WORKSHOP_BASE=http://localhost:$PORT TEST_RUNNER_WORKSHOP_OUT=$O \
  xcodebuild test -project Workshop.xcodeproj -scheme WorkshopTaps -only-testing:WorkshopTaps/Reporter -destination "platform=iOS Simulator,id=$U" -derivedDataPath ~/workshop-taps-dd > $O/reporter.log 2>&1
grep -E "XCTAssert|error:|TEST (SUCCEEDED|FAILED)" $O/reporter.log | cut -c1-260 | sort -u | head -20
REMOTE
rsync -a "$MINI:workshop-reporter-out/" "$OUT/"
grep -q "TEST SUCCEEDED" "$OUT/reporter.log" && echo "reporter passed: look at $OUT" || { echo "FAILED: the newsletter flow (see $OUT)"; exit 1; }
