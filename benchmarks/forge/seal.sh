#!/bin/bash
set -eu
stage=$1
shasum -a 256 benchmarks/forge/{run.mjs,agent.mjs,isolated.mjs,DELIVERY.md,phase.sh,sample.py,schedule.mjs,check.py,diff.py,review.py,audit.py,compare.py,requirements.txt} benchmarks/forge/"$stage".json .build/forge/"$stage".json .build/forge/candidate/*.js .build/forge/stable/*.js .build/forge/test.parquet .build/baseline/node_modules/opencode-darwin-arm64/bin/opencode >benchmarks/forge/"$stage".sha256
