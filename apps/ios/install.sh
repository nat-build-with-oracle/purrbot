#!/bin/zsh
# Build purrbot for iPhone/iPad and install it on a paired device over Wi-Fi (same pipeline as flood-cam's app).
#   ./install.sh <device-id>        # xcrun devicectl list devices
set -o pipefail
cd "${0:A:h}"
DEV=${1:?usage: install.sh <device-id>}
echo "== xcodegen"; xcodegen generate -q || exit 10
echo "== build"
xcodebuild -project Purrbot.xcodeproj -scheme Purrbot -configuration Debug -destination "id=$DEV" -derivedDataPath build/dd \
  -allowProvisioningUpdates build 2>&1 | grep -E '(error:|\*\* BUILD|Signing Identity|Provisioning Profile)' | tail -20
[ ${pipestatus[1]} -eq 0 ] || exit 20
APP=build/dd/Build/Products/Debug-iphoneos/Purrbot.app
echo "== install"; xcrun devicectl device install app --device $DEV "$APP" 2>&1 | tail -3 || exit 30
echo "== launch"; xcrun devicectl device process launch --terminate-existing --device $DEV co.laris.purrbot 2>&1 | tail -2
echo "== done"
