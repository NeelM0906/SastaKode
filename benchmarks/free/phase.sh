#!/bin/bash
set -euo pipefail
stage=$1
cd "$(dirname "$0")/../.."
base=.build/free
while [[ ! -e "$base/validation/django__django-12821.json" ]]; do sleep 4; done
node benchmarks/free/schedule.mjs "$stage" "$2"
shasum -a 256 "$base"/candidate/* benchmarks/free/{agent.mjs,isolated.mjs,run.mjs,check.py,diff.py,"$stage".json} .build/baseline/node_modules/opencode-darwin-arm64/bin/opencode > "benchmarks/free/$stage.sha256"
node benchmarks/free/run.mjs "$stage" --free >"$base/$stage.log" 2>&1 &
runner=$!
while kill -0 "$runner" 2>/dev/null; do
 sleep 12
 WORKERS=2 python3 benchmarks/free/check.py grade >>"$base/grades.log" 2>&1
done
wait "$runner"
WORKERS=2 python3 benchmarks/free/check.py grade >>"$base/grades.log" 2>&1
