"""Check the archived 0.2.7 release source, both studies and cost receipts without network."""
import csv
import hashlib
import json
import math
import subprocess
import sys
from collections import Counter, defaultdict
from pathlib import Path

project = Path(__file__).resolve().parents[1]
base = project / 'benchmarks'
def read(name):
    return json.loads((base/name).read_text())

def table(name):
    with (base/name).open() as f:
        return list(csv.DictReader(f))

if not __debug__:
    raise SystemExit("Use python3 without -O.")
out = {}
total = Counter(read('real/summary.json')['cumulative'])
total.update(read('issues/summary.json')['paid'])
prior = sum(total.values())
all_calls = set()
new_receipts = 0.0
all_tasks, all_shas = set(), set()
for study in ['forge', 'range']:
    directory = base/study
    for script in ['compare','sensitivity','verify']:
        subprocess.run([sys.executable, str(directory/(script+'.py'))], cwd=project, check=True)
    summary = read(study+'/summary.json')
    total.update(summary['paid'])
    for line in (directory/'main.sha256').read_text().splitlines():
        sha,path = line.split('  ', 1)
        if path.startswith('.build/forge/candidate/') or path.startswith('.build/range/stable/'):
            live = base/'forge'/'frozen'/Path(path).name
            assert hashlib.sha256(live.read_bytes()).hexdigest() == sha, live
    selected = [r for r in read(study+'/sampling.json') if r.get('stage')]
    for issue in selected:
        assert issue['task'] not in all_tasks and issue['sha'] not in all_shas
        all_tasks.add(issue['task'])
        all_shas.add(issue['sha'])
    missing = {}
    for call in table(study+'/calls.csv'):
        assert call['id'] not in all_calls
        all_calls.add(call['id'])
        new_receipts += float(call['cost'] or 0)
        if not call['cost']:
            missing[call['id']] = call
    actual = defaultdict(float)
    for item in read(study+'/receipts.json') if missing else []:
        call = missing.pop(item['id'])
        assert item['status'] == 200 and 0 <= item['billed'] <= item['held'] == float(call['hold'])
        assert all(item[k] == call[k] for k in ('agent','pair','provider'))
        actual[call['agent'],call['pair']] += item['billed']
        total[call['provider']] += item['billed']
        new_receipts += item['billed']
    assert not missing
    results = out[study] = {}
    episodes = [r for r in table(study+'/episodes.csv') if r['stage'] in ('main','confirm')]
    assert {r['attempt'] for r in table(study+'/review.csv')} == {
        r['pair']+'-'+r['agent'] for r in table(study+'/episodes.csv')}
    for agent in ('sastakode','opencode'):
        rows = [r for r in episodes if r['agent']==agent]
        def priced(row):
            return float(row['cost']) + actual[row['agent'],row['pair']]
        def describe(group):
            cost = sum(map(priced,group))
            passing = sum(r['passed']=='True' for r in group)
            clean = sum(r['clean']=='True' for r in group)
            return dict(attempts=len(group), passing=passing, clean=clean, charged=cost,
                        perAttempt=cost/len(group), perPass=cost/passing if passing else None,
                        perClean=cost/clean if clean else None)
        info = results[agent] = describe(rows)
        info['models'] = {name:describe([r for r in rows if r['alias']==name])
                          for name in sorted({r['alias'] for r in rows})}
        info['excludingQwen38'] = describe([r for r in rows if r['alias']!='qwen38'])
        info['inferenceFor100'] = {str(n):round(info['perAttempt']*n*100,2) for n in [50,200,500]}
    out[study]['engineeringCost'] = summary['engineeringCost']
bound = sum(summary['cumulativeBound'].values())
assert len(all_tasks)==176 and len(all_calls)==18183
assert math.isclose(sum(total.values())-prior,new_receipts,abs_tol=1e-7)
assert sum(total.values()) <= bound <= 100
out['budget'] = dict(priorPriced=prior, providerPriced=dict(total), totalPriced=sum(total.values()),
                     newCharges=sum(total.values())-prior, conservativeBound=bound,
                     uncommitted=100-bound, calls=len(all_calls), distinctTasks=len(all_tasks))
(base/'wider.json').write_text(json.dumps(out,indent=2)+'\n')
print(out['budget'])
