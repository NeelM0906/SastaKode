#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
test "$(uname -m)" = arm64
: "${NOTARY_PROFILE:?Set NOTARY_PROFILE to your Apple notarytool profile}"
export SASTAKODE_BUNDLED_NODE="${SASTAKODE_BUNDLED_NODE:-$PWD/.build/founding/node-v24.24.0-darwin-arm64}"
export PATH="$SASTAKODE_BUNDLED_NODE/bin:$PATH"
identity="${SIGNING_IDENTITY:-$(security find-identity -v -p codesigning | awk '/Developer ID Application/{print $2;exit}')}"
test -n "$identity"
version=$(node -p 'require("./package.json").version')
test "$version" = "$(plutil -extract CFBundleShortVersionString raw native/Info.plist)"
mkdir -p .build/releases .build/founding
app=.build/Sastakode.app
archive=".build/releases/Sastakode-$version-arm64.zip"
./build.sh
codesign --force --timestamp --sign "$identity" --options runtime --entitlements native/Node.entitlements "$app/Contents/MacOS/node"
codesign --force --timestamp --sign "$identity" --options runtime "$app"
codesign --verify --strict --deep "$app"
"$app/Contents/MacOS/node" --input-type=module -e "import './$app/Contents/Resources/src/desktop.js'; console.log(process.version)"
ditto -c -k --keepParent "$app" .build/founding/notary.zip
xcrun notarytool submit .build/founding/notary.zip --keychain-profile "$NOTARY_PROFILE" --wait --output-format plist >.build/founding/notary.plist
test "$(plutil -extract status raw .build/founding/notary.plist)" = Accepted
xcrun stapler staple "$app"
xcrun stapler validate "$app"
spctl --assess --type execute -vv "$app"
ditto -c -k --keepParent "$app" "$archive"
shasum -a 256 "$archive"
