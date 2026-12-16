#!/bin/bash
set -eu
stage=$1
base=.build/forge
shasum -a 256 -c benchmarks/forge/"$stage".sha256 > "$base/$stage-checks.log"
node benchmarks/forge/run.mjs "$stage" --paid >>"$base/$stage.log" 2>&1 &
runner=$!
sleep 4
export WORKERS=3
while kill -0 "$runner" 2>/dev/null; do
 python3 benchmarks/forge/check.py grade >>"$base/grades.log" 2>&1
 sleep 12
done
wait "$runner"
python3 benchmarks/forge/check.py grade >>"$base/grades.log" 2>&1
python3 benchmarks/forge/audit.py
python3 benchmarks/forge/review.py
