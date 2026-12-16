#!/bin/bash
set -eu
cd "$(dirname "$0")"
runtime="$HOME/Applications/Sastakode.app/Contents/MacOS/node"
if [[ ! -x "$runtime" ]]; then runtime=$(command -v node); fi
exec "$runtime" scripts/pilot.mjs dashboard
