#!/bin/bash
# Builds the Workshop's apps (the way hilma's apps/activist-ai/apple/tools/build.sh does for Ola's), without touching the screen.
#
#   tools/build.sh mac [shots]     the Mac app, signed with this Mac's Apple Development identity (a stable
#                                  signature, so macOS remembers it); with "shots", walks the app against a local
#                                  Workshop off screen (WORKSHOP_BASE, WORKSHOP_EMAIL, WORKSHOP_PASSWORD) and
#                                  prints where the pictures are
#   tools/build.sh install-mac     copies the built Mac app to /Applications/Workshop.app (does not open it;
#                                  refuses while Workshop is open)
#   tools/build.sh device          the iPhone app for a device (automatic signing, team 274T5WCVD2)
#   tools/build.sh install-phone <udid>   installs the device build on that phone (over Wi-Fi works)
set -euo pipefail
cd "$(dirname "$0")/.."
DD="${WORKSHOP_DERIVED:-$HOME/Library/Developer/Xcode/DerivedData/workshop}"
MACAPP="$DD/Build/Products/Debug/Workshop.app"
PHONEAPP="$DD/Build/Products/Debug-iphoneos/Workshop.app"
[ "${1:-}" = install-mac ] || [ "${1:-}" = install-phone ] || xcodegen generate >/dev/null
case "${1:-}" in
  mac)
    ID="$(security find-identity -v -p codesigning 2>/dev/null | sed -n 's/^ *[0-9]*) [0-9A-F]* "\(Apple Development: [^"]*\)"$/\1/p' | head -1)"
    if [ -n "$ID" ]; then SIGN=(CODE_SIGN_STYLE=Manual CODE_SIGN_IDENTITY="$ID" PROVISIONING_PROFILE_SPECIFIER="" OTHER_CODE_SIGN_FLAGS="--timestamp=none")
    else echo "no Apple Development identity: signing ad hoc"; SIGN=(CODE_SIGN_STYLE=Manual CODE_SIGN_IDENTITY="-" AD_HOC_CODE_SIGNING_ALLOWED=YES PROVISIONING_PROFILE_SPECIFIER="" DEVELOPMENT_TEAM=""); fi
    xcodebuild -project Workshop.xcodeproj -scheme WorkshopMac -configuration Debug -derivedDataPath "$DD" "${SIGN[@]}" build 2>&1 | grep -E "error:|BUILD" | sort -u
    if [ "${2:-}" = shots ]; then
      # under a name of its own, so the installed app does not remember the made-up account and its projects
      T="$DD/shots"; rm -rf "$T"; mkdir -p "$T"; cp -R "$MACAPP" "$T/"
      plutil -replace CFBundleIdentifier -string cx.ola.workshop.shots "$T/Workshop.app/Contents/Info.plist"
      codesign -f -s "${ID:--}" --timestamp=none --entitlements Mac/Workshop.entitlements "$T/Workshop.app" 2>/dev/null
      "$T/Workshop.app/Contents/MacOS/Workshop" -WorkshopSnapshot shots -WorkshopBase "${WORKSHOP_BASE:-http://localhost:4811}" ${WORKSHOP_SHOTS:-} 2>&1 | grep -v '^20[0-9][0-9]-'
    fi
    ;;
  install-mac)
    pgrep -xq Workshop && { echo "Workshop is open: not replaced (quit it first)"; exit 1; }
    rm -rf /Applications/Workshop.app && cp -R "$MACAPP" /Applications/Workshop.app && echo "installed /Applications/Workshop.app"
    ;;
  device)
    xcodebuild -project Workshop.xcodeproj -scheme WorkshopPhone -configuration Debug -derivedDataPath "$DD" -destination 'generic/platform=iOS' \
      -allowProvisioningUpdates ${WORKSHOP_DEVICE:+-allowProvisioningDeviceRegistration} build 2>&1 | grep -E "error:|BUILD" | sort -u
    ;;
  install-phone)
    xcrun devicectl device install app --device "${2:?give the phone UDID}" "$PHONEAPP"
    ;;
  *) sed -n 2,12p "$0"; exit 1 ;;
esac
