#!/bin/bash
set -eu
d=.build/real
while test -e "$d/active.lock"; do sleep 4; done
shasum -a 256 -c benchmarks/real/frozen.sha256 > "$d/recheck.log"
shasum -a 256 -c benchmarks/real/restored.sha256 >> "$d/recheck.log"
node benchmarks/real/sensitivity.mjs real --paid > "$d/extra.log" 2>&1
tail -1 "$d/extra.log"
