#!/bin/bash
# The Workshop to TestFlight: testflight/ship.sh ios|mac
# The archive is built unsigned on the Mac mini (a release Xcode; App Store Connect refuses this Mac's beta one), copied
# back, signed here with the profiles asc-setup.mjs made, uploaded, then asc-submit.mjs puts it in the public beta.
# Raise CURRENT_PROJECT_VERSION in project.yml and commit first. One platform at a time.
set -euo pipefail
cd "$(dirname "$0")/.."
P=${1:?ios or mac}
MINI=${MINI:-admin@171.66.240.175}
KEY_ID=${ASC_KEY_ID:-748UX45NAP}; ISSUER=69a6de80-eb13-47e3-e053-5b8c7c11a4d1
KEY="$HOME/.appstoreconnect/private_keys/AuthKey_$KEY_ID.p8"
case "$P" in
  ios) SCHEME=WorkshopPhone; DEST='generic/platform=iOS'; ASC=IOS; EXTRA='' ;;
  mac) SCHEME=WorkshopMac; DEST='generic/platform=macOS'; ASC=MAC_OS
       INSTALLER=$(security find-identity -v | grep '3rd Party Mac Developer Installer' | grep -v REVOKED | head -1 | awk '{print $2}')
       EXTRA="<key>installerSigningCertificate</key><string>$INSTALLER</string>" ;;
  *) echo "ios or mac" >&2; exit 2 ;;
esac
[ -z "$(git status --porcelain -uno .)" ] || { echo "commit apps/workshop first" >&2; exit 1; }
BUILD=$(sed -n 's/^ *CURRENT_PROJECT_VERSION: *"\([0-9]*\)".*/\1/p' project.yml)
OUT=$(mktemp -d "${TMPDIR:-/tmp}/workshop-ship.XXXXXX"); trap 'rm -rf "$OUT"/*.xcarchive "$OUT"/export' EXIT
xcodegen generate -q
echo "== archiving build $BUILD for $P on the mini"
rsync -a --delete --exclude brand ./ "$MINI:workshop-ship/"
ssh "$MINI" "cd ~/workshop-ship && rm -rf out-$P.xcarchive && xcodebuild archive -project Workshop.xcodeproj -scheme $SCHEME -destination '$DEST' \
  -archivePath ~/workshop-ship/out-$P.xcarchive -derivedDataPath ~/workshop-ship-dd-$P -configuration Release \
  CODE_SIGN_IDENTITY='' CODE_SIGNING_REQUIRED=NO CODE_SIGNING_ALLOWED=NO > /tmp/workshop-$P.log 2>&1 || { grep -E 'error:' /tmp/workshop-$P.log | head; exit 1; }"
rsync -a "$MINI:workshop-ship/out-$P.xcarchive" "$OUT/"
A="$OUT/out-$P.xcarchive"; APP="$A/Products/Applications/Workshop.app"
# an unsigned archive carries no entitlements: an ad-hoc signature puts the sandbox in, and the export keeps it
[ "$P" = mac ] && codesign -f -s - --entitlements Mac/Workshop.entitlements "$APP"
cat > "$OUT/export.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>method</key><string>app-store-connect</string><key>destination</key><string>upload</string>
<key>signingStyle</key><string>manual</string><key>signingCertificate</key><string>Apple Distribution</string>$EXTRA
<key>teamID</key><string>274T5WCVD2</string><key>provisioningProfiles</key><dict><key>cx.ola.workshop</key><string>workshop $P ${PROFILE_TAG:-m4}</string></dict></dict></plist>
PLIST
echo "== signing and uploading"
xcodebuild -exportArchive -archivePath "$A" -exportOptionsPlist "$OUT/export.plist" -exportPath "$OUT/export" \
  -authenticationKeyPath "$KEY" -authenticationKeyID "$KEY_ID" -authenticationKeyIssuerID "$ISSUER" > "$OUT/export.log" 2>&1 \
  || { grep -iE 'error' "$OUT/export.log" | head -20; echo "log: $OUT/export.log"; exit 1; }
node testflight/asc-submit.mjs "$BUILD" "$ASC"
