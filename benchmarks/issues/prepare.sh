#!/bin/bash
# Run from the project root. Downloads public data and local dependencies only.
set -euo pipefail
dir=.build/issues
mkdir -p "$dir"
uv venv --python 3.12 "$dir/venv"
uv pip install --python "$dir/venv/bin/python" pyarrow
uv venv --python 3.11 "$dir/runtime"
uv pip install --python "$dir/runtime/bin/python" --only-binary :all: -r benchmarks/issues/requirements.txt
base=$("$dir/runtime/bin/python" -c 'import sys,os;print(os.path.realpath(sys.base_prefix))')
cp -cR "$base" "$dir/runtime/stdlib"
ln -sfn ../stdlib/bin/python3.11 "$dir/runtime/bin/python"
sed -i '' "1c\\
home = $PWD/$dir/runtime/stdlib/bin
" "$dir/runtime/pyvenv.cfg"
curl --fail --location --retry 2 https://huggingface.co/datasets/princeton-nlp/SWE-bench_Verified/resolve/c104f840cc67f8b6eec6f759ebc8b2693d585d4a/data/test-00000-of-00001.parquet -o "$dir/test.parquet"
grep 'test.parquet$' benchmarks/issues/development.sha256 | shasum -a 256 -c -
"$dir/venv/bin/python" benchmarks/issues/sample.py
python3 benchmarks/issues/fetch.py 33 33 33
python3 benchmarks/issues/check.py
node benchmarks/issues/schedule.mjs
