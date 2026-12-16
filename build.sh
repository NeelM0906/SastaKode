#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
case "${1:-}" in
    --smoke) name=Smoke; flags=(-D SMOKE -Onone) ;;
    "") name=Sastakode; flags=(-O) ;;
    *) echo "Usage: ./build.sh [--smoke]" >&2; exit 2 ;;
esac
if ! node --input-type=module -e "import 'diff'; import 'eventsource-parser';" >/dev/null 2>&1; then
    echo 'Node.js 22.13+ and the installed dependencies are required. Run npm ci --ignore-scripts.' >&2
    exit 1
fi
node dev/leaks.mjs
stage=$(mktemp -d "$PWD/.build-XXXXXXXX")
trap 'rm -rf "$stage"' EXIT
app="$stage/$name.app"
bin="$app/Contents/MacOS"
assets="$app/Contents/Resources"
mkdir -p "$bin" "$assets" .build/modules "$stage/Sastakode.iconset"
swiftc -target "$(uname -m)-apple-macosx13.5" -swift-version 5 -module-cache-path "$PWD/.build/modules" "${flags[@]}" native/{Main,Backend,Keychain}.swift -o "$bin/Sastakode"
swift -module-cache-path "$PWD/.build/modules" native/Icon.swift "$stage/Sastakode.iconset"
iconutil -c icns "$stage/Sastakode.iconset" -o "$assets/Sastakode.icns"
cp native/Info.plist "$app/Contents/Info.plist"
if [[ "$name" == Smoke ]]; then
    /usr/libexec/PlistBuddy -c 'Set :CFBundleIdentifier app.sastakode.smoke' "$app/Contents/Info.plist"
fi
test -f src/desktop.js && test -f ui/index.html || { echo 'Missing desktop entry or interface.' >&2; exit 1; }
if [[ -n "${SASTAKODE_BUNDLED_NODE:-}" ]]; then
    cp "$SASTAKODE_BUNDLED_NODE/bin/node" "$bin/node"
    cp "$SASTAKODE_BUNDLED_NODE/LICENSE" "$assets/Node-LICENSE"
fi
cp package.json "$assets/" 
ditto src "$assets/src"
ditto ui "$assets/ui"
for dep in diff eventsource-parser; do
    ditto "node_modules/$dep" "$assets/node_modules/$dep"
done
if [[ "$name" == Smoke ]]; then
    # The test build can use a loopback copy of the service.
    mkdir "$assets/dev"
    cp dev/desktop.js "$assets/dev/"
elif [[ -e "$assets/dev" ]]; then
    echo 'Developer tools must not ship.' >&2; exit 1
fi
# Check what was assembled, including the compiled binary.
node dev/leaks.mjs "$assets/src" "$assets/ui" "$assets/package.json" "$bin/Sastakode"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
if [[ -e ".build/$name.app" ]]; then mv ".build/$name.app" "$stage/previous.app"; fi
mv "$app" ".build/$name.app"
echo "Built $PWD/.build/$name.app"
