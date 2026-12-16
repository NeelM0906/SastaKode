#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
base=.build/free
while [[ -e "$base/active.lock" ]]; do sleep 5; done
test "$(grep -c '"kind":"result","stage":"confirm"' "$base/ledger.jsonl")" = 12
node .build/free/additional.mjs additional --free >"$base/additional.log" 2>&1 &
runner=$!
while kill -0 "$runner" 2>/dev/null; do
 sleep 12
 WORKERS=2 python3 benchmarks/free/check.py grade >>"$base/grades.log" 2>&1
done
wait "$runner"
WORKERS=2 python3 benchmarks/free/check.py grade >>"$base/grades.log" 2>&1
