"""Continue in fixed rank order, excluding every earlier issue and commit."""
from pathlib import Path
import json
old = Path('.build/forge')
root = Path('.build/range')
earlier = json.load(open('benchmarks/forge/sampling.json'))
used = {r['sha'] for r in earlier}
pool = [r for r in json.load(open(old/'pool.json')) if r['sha'] not in used]
assert not {r['task'] for r in pool}.intersection(r['task'] for r in earlier)
(root/'pool.json').write_text(json.dumps(pool,indent=1))
