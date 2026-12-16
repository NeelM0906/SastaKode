#!/bin/bash
# Never launches agents. Drain grading jobs after the paid runner closes.
set -euo pipefail
export WORKERS=3
while [ -e .build/issues/active.lock ];do
  python3 benchmarks/issues/check.py grade
  sleep 12
done
python3 benchmarks/issues/check.py grade
