#!/bin/bash
set -eu
stage=$1
base=.build/range
shasum -a 256 -c benchmarks/range/"$stage".sha256 > "$base/$stage-checks.log"
node benchmarks/range/run.mjs "$stage" --paid >>"$base/$stage.log" 2>&1 &
runner=$!
sleep 4
export WORKERS=3
while kill -0 "$runner" 2>/dev/null; do
 python3 benchmarks/range/check.py grade >>"$base/grades.log" 2>&1
 sleep 12
done
wait "$runner"
python3 benchmarks/range/check.py grade >>"$base/grades.log" 2>&1
python3 benchmarks/range/audit.py
python3 benchmarks/range/review.py
