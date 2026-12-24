#!/bin/bash
# Takes made-up projects through the iPhone app with a finger: newsletters at each step (UITests/Reporter.swift), a
# Researcher's conversations (UITests/Conversation.swift), and a project given away and left, a Builder project's pages and
# an invitation (UITests/Members.swift). A Workshop with them (check/stage.mjs) runs on this computer; the app and the
# tests run on two simulators at the same time on the Mac mini, as in tools/taps-on-mini.sh: the newsletters on one, the
# other two after each other on the second (three at once, Dec 24, and pages came too late for the tests to see them).
#   tools/flows-on-mini.sh [dir]     pictures and logs go to dir/flows: look at them
#   ONLY=Reporter/testDraft tools/flows-on-mini.sh [dir]     one of them
# Run it before an upload that changed the conversation or Reporter's screens, after tools/launch-check.sh.
set -uo pipefail
W="$(cd "$(dirname "$0")/.." && pwd)"; OUT="${1:-$(mktemp -d "${TMPDIR:-/tmp}/workshop-flows.XXXXXX")}/flows"; MINI=${MINI:-admin@100.95.51.98}; PORT=${PORT:-4811}
rm -rf "$OUT"; mkdir -p "$OUT"
lsof -tiTCP:$PORT -sTCP:LISTEN >/dev/null 2>&1 && { echo "FAILED: port $PORT is taken"; exit 1; }
DATA="$(mktemp -d "${TMPDIR:-/tmp}/workshop-stage.XXXXXX")"
PORT=$PORT node --no-warnings "$W/../check/stage.mjs" "$DATA/data" > "$OUT/stage.log" 2>&1 & STAGE=$!
trap 'kill $STAGE 2>/dev/null; rm -rf "$DATA"' EXIT
(cd "$W" && xcodegen generate -q && rsync -a --delete --exclude brand --exclude 'out-*.xcarchive' ./ "$MINI:workshop-ship/")
for i in $(seq 1 60); do grep -q READY "$OUT/stage.log" && break; kill -0 $STAGE 2>/dev/null || break; sleep 1; done
grep -q READY "$OUT/stage.log" || { echo "FAILED: the made-up Workshop did not start"; cat "$OUT/stage.log"; exit 1; }
ssh -R $PORT:localhost:$PORT "$MINI" "PORT=$PORT ONLY='${ONLY:-Reporter Conversation+Members}' JOIN='$(sed -n 's/^JOIN //p' "$OUT/stage.log")' bash -s" <<'REMOTE'
set -uo pipefail
cd ~/workshop-ship; O=~/workshop-flows-out; rm -rf $O; mkdir -p $O; ALL=""
trap 'for u in $ALL; do xcrun simctl shutdown $u 2>/dev/null; xcrun simctl delete $u; done' EXIT
xcodebuild -project Workshop.xcodeproj -scheme WorkshopPhone -configuration Release -derivedDataPath ~/workshop-sim-dd -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO build 2>&1 | grep -E 'error:|BUILD' | sort -u &
xcodebuild build-for-testing -project Workshop.xcodeproj -scheme WorkshopTaps -derivedDataPath ~/workshop-taps-dd -destination 'generic/platform=iOS Simulator' 2>&1 | grep -E 'error:|BUILD' | sort -u &
for t in $ONLY; do U=$(xcrun simctl create workshop-${t%%[+/]*} "iPhone 17" 2>/dev/null); ALL="$ALL $U"; xcrun simctl boot $U; done
for u in $ALL; do xcrun simctl bootstatus $u >/dev/null 2>&1; done; wait
RUN=$(ls ~/workshop-taps-dd/Build/Products/*.xctestrun | head -1)
one() {
  xcrun simctl install $2 ~/workshop-sim-dd/Build/Products/Release-iphonesimulator/Workshop.app; sleep 8
  TEST_RUNNER_WORKSHOP_EMAIL=owner@example.org TEST_RUNNER_WORKSHOP_PASSWORD=made-up-pass-4811 TEST_RUNNER_WORKSHOP_BASE=http://localhost:$PORT TEST_RUNNER_WORKSHOP_OUT=$O TEST_RUNNER_WORKSHOP_JOIN=$JOIN \
    xcodebuild test-without-building -xctestrun "$RUN" -only-testing:WorkshopTaps/$1 -destination "platform=iOS Simulator,id=$2" > $O/${1%%/*}.log 2>&1
  grep -E "XCTAssert|error:|TEST EXECUTE|button was at" $O/${1%%/*}.log | cut -c1-260 | sort -u | head -20
}
set -- $ALL; for lane in $ONLY; do (for t in ${lane//+/ }; do one $t $1; done) & shift; done; wait
REMOTE
rsync -a "$MINI:workshop-flows-out/" "$OUT/"
bad=0; WHICH=${ONLY:-Reporter Conversation Members}; for t in ${WHICH//+/ }; do t=${t%%/*}; grep -q "TEST EXECUTE SUCCEEDED" "$OUT/$t.log" || { echo "FAILED: $t (see $OUT/$t.log)"; bad=1; }; done
[ $bad = 0 ] && echo "the flows passed: look at $OUT"; exit $bad
