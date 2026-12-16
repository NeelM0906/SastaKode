#!/bin/bash
set -eu
stage=$1
shasum -a 256 benchmarks/range/{run.mjs,agent.mjs,isolated.mjs,DELIVERY.md,phase.sh,sample.py,schedule.mjs,check.py,diff.py,review.py,audit.py,compare.py,requirements.txt,../forge/summary.json} benchmarks/range/"$stage".json .build/range/"$stage".json .build/range/candidate/*.js .build/range/stable/*.js .build/range/test.parquet .build/baseline/node_modules/opencode-darwin-arm64/bin/opencode >benchmarks/range/"$stage".sha256
