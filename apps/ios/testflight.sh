#!/bin/zsh
# Archive purrbot (Release, iOS) and upload it to App Store Connect for TestFlight. No Apple account in Xcode needed.
#   ./testflight.sh                    # archive + upload; build number from the Bangkok clock (YY DOY HHMM)
#   ARCHIVE_ONLY=1 ./testflight.sh     # archive + checks, no upload
#   UPLOAD_ARCHIVE=build/release/Purrbot-1.0-263410249.xcarchive ./testflight.sh   # upload an archive made before
#   BUILD_NUMBER=... / RELEASE_VERSION=... override the numbers.
#   bun asc.ts status                  # afterwards: processing state of the builds, TestFlight groups
# After the upload it runs `bun asc.ts internal` (internal group "purrbot", every build, Nat as tester).
# Needs (docs/ios-testflight.md): `pass apple/asc-api-nsm` (key_id, issuer_id) with its .p8 in
# ~/.appstoreconnect/private_keys/, the "Apple Distribution: Nat Weerawan" cert in the login keychain, and the
# App Store profile "purrbot m5 AppStore co.laris.purrbot". Nothing secret is stored in or printed by this script.
set -euo pipefail
export PATH=/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin:$PATH
cd "${0:A:h}"
BID=co.laris.purrbot

KEY_ID=$(pass show apple/asc-api-nsm | awk '$1 == "key_id:" {print $2}')
ISSUER=$(pass show apple/asc-api-nsm | awk '$1 == "issuer_id:" {print $2}')
P8=$HOME/.appstoreconnect/private_keys/AuthKey_$KEY_ID.p8
[[ -n $KEY_ID && -n $ISSUER && -f $P8 ]] || { print -u2 "need pass apple/asc-api-nsm (key_id, issuer_id) and its .p8"; exit 64; }
AUTH=(-allowProvisioningUpdates -authenticationKeyPath "$P8" -authenticationKeyID "$KEY_ID" -authenticationKeyIssuerID "$ISSUER")
# an upload needs the App Store Connect app record, which only a signed-in person can create
[[ ${ARCHIVE_ONLY:-0} == 1 ]] || bun asc.ts check || { print -u2 "stopped before archiving: see docs/ios-testflight.md"; exit 67; }

mkdir -p build/release
if [[ -n ${UPLOAD_ARCHIVE:-} ]]; then
  A=$UPLOAD_ARCHIVE; [[ -d $A ]] || { print -u2 "no archive: $A"; exit 66; }
else
  read -r YY DOY HH MI <<< "$(TZ=Asia/Bangkok date '+%y %j %H %M')"
  VERSION=${RELEASE_VERSION:-$(awk -F'"' '/^ *MARKETING_VERSION:/ {print $2; exit}' project.yml)}
  BUILD=${BUILD_NUMBER:-$((10#$YY * 10000000 + 10#$DOY * 10000 + 10#$HH * 100 + 10#$MI))}
  A=build/release/Purrbot-$VERSION-$BUILD.xcarchive
  [[ ! -e $A ]] || { print -u2 "exists: $A"; exit 65; }
  print "==> Archive purrbot $VERSION ($BUILD)"
  xcodegen generate --quiet
  # archive signs for development (automatic, Xcode-managed profile via the API key); export re-signs for the store
  xcodebuild -project Purrbot.xcodeproj -scheme Purrbot -configuration Release -destination 'generic/platform=iOS' \
    -derivedDataPath build/release-derived -archivePath "$A" "${AUTH[@]}" -quiet \
    MARKETING_VERSION="$VERSION" CURRENT_PROJECT_VERSION="$BUILD" archive
fi

APP=$A/Products/Applications/Purrbot.app
INFO=$(python3 - "$APP" "$BID" <<'PY'
import plistlib, sys
from pathlib import Path
app = Path(sys.argv[1]); i = plistlib.loads((app / 'Info.plist').read_bytes())
assert i['CFBundleIdentifier'] == sys.argv[2], i['CFBundleIdentifier']
assert i.get('ITSAppUsesNonExemptEncryption') is False, 'ITSAppUsesNonExemptEncryption must be false'
assert (app / 'PrivacyInfo.xcprivacy').exists(), 'PrivacyInfo.xcprivacy missing'
print(i['CFBundleShortVersionString'], i['CFBundleVersion'])
PY
)
read -r VERSION BUILD <<< "$INFO"
codesign --verify --deep --strict "$APP"
print "Verified $BID $VERSION ($BUILD)"
[[ ${ARCHIVE_ONLY:-0} == 1 ]] && { print "ARCHIVE-DONE $A"; exit 0; }

print "==> Export + upload"
xcodebuild -exportArchive -archivePath "$A" -exportPath "build/release/export-$BUILD" \
  -exportOptionsPlist ExportOptions.plist "${AUTH[@]}"
print "UPLOAD-DONE purrbot $VERSION ($BUILD)"
# internal testers need no Beta App Review: the group gets the build as soon as Apple has processed it
bun asc.ts internal || print -u2 "TestFlight internal group not set up; run: bun asc.ts internal"
