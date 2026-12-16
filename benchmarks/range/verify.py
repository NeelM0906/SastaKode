"""Check exported data and fixed release conditions without launch, network or keys."""
import csv
import hashlib
import json
from collections import Counter, defaultdict
from math import isclose
from pathlib import Path

folder = Path(__file__).resolve().parent
def read(name):
    return json.loads((folder / (name + '.json')).read_text())

def table(name):
    with (folder / (name + '.csv')).open() as file:
        return list(csv.DictReader(file))

def key(row):
    return (row['pair'], row.get('agent', 'sastakode'))

def close(a, b):
    assert isclose(float(a), float(b), abs_tol=1e-7), (a, b)

if not __debug__:
    raise SystemExit("Run without -O to enable integrity checks.")
stages = ['development', 'main', 'confirm']
engineering = ['design', 'refine']
jobs = [r for name in engineering + stages for r in read(name)]
assigned = {key(r): r for r in jobs}
episodes = table('episodes')
work = table('engineering')
by_key = {key(r): r for r in episodes + work}
assert len(episodes) == 408 and len(work) == 8
assert len(jobs) == len(assigned) == len(by_key) == len(episodes) + len(work)
assert assigned.keys() == by_key.keys()
prior = read('../forge/summary')['cumulativeBound']
before = read('../issues/snapshots') + read('../forge/sampling')
sample = [r for r in read('sampling') if r.get('stage')]
assert len(sample) == len(set(r['sha'] for r in sample)) == len(set(r['task'] for r in sample)) == 104
for field in ['task', 'sha']:
    assert not {r[field] for r in before}.intersection(r[field] for r in sample)
for name in stages:
    rows = read(name)
    selected = {r['task'] for r in sample if r['stage'] == name}
    n = 8 if name == 'development' else 48
    assert len(selected) == n and selected == {r['task'] for r in rows}
    routes = Counter()
    for issue in selected:
        attempts = [r for r in rows if r['task'] == issue]
        assert len({(r['promptSha256'], r['provider'], r['modelId']) for r in attempts}) == 1
        routes[attempts[0]['provider'], attempts[0]['modelId']] += 1
        a, b = [[r['agent'] for r in attempts if r['repeat'] == i] for i in (1, 2)]
        if n == 8:
            assert len(a) == 3 and set(a) == {'previous','opencode','sastakode'} and not b
        else:
            assert len(a) == 2 and set(a) == {'opencode','sastakode'} and a == b[::-1]
    assert len(routes) == 8 and set(routes.values()) == ({1} if n == 8 else {2, 10})
seals = []
for name in stages:
    digests = dict(line.split('  ', 1)[::-1] for line in (folder / (name + '.sha256')).read_text().splitlines())
    for path, sha in digests.items():
        if path.startswith('benchmarks/range/'):
            assert hashlib.sha256((folder / Path(path).relative_to('benchmarks/range')).read_bytes()).hexdigest() == sha, path
    seals.append({k:v for k,v in digests.items() if not k.endswith('/'+name+'.json')})
assert seals[0] == seals[1] == seals[2]
calls = defaultdict(list)
seen = set()
paid, held = Counter(), Counter()
for r in table('calls'):
    assert r['id'] not in seen
    seen.add(r['id'])
    j = assigned[key(r)]
    assert all(j[k] == r[k] for k in ['provider','modelId'])
    calls[key(r)].append(r)
    if r['cost']:
        assert 0 <= float(r['cost']) <= float(r['hold'])
        paid[r['provider']] += float(r['cost'])
    else:
        held[r['provider']] += float(r['hold'])
for k, r in by_key.items():
    entries = calls[k]
    assert len(entries) <= 48
    assert sum(x['status'] == '200' for x in entries) == int(r['calls'])
    assert all(assigned[k][field] == r[field] for field in ('stage','task','alias','provider'))
    close(sum(float(x['cost'] or 0) for x in entries), r['cost'])
    if r['stage'] in engineering:
        path = folder/'engineering-patches'/(r['pair']+'-sastakode.diff')
        assert hashlib.sha256(path.read_bytes()).hexdigest() == r['sha']
        continue
    assert len(entries) == int(r['requests'])
    close(sum(float(x['hold']) for x in entries if not x['cost']), r['reserved'])
    for field in ('input','cached','output'):
        assert sum(int(x[field] or 0) for x in entries) == int(r[field])
    assert (r['clean'] == 'True') == (r['passed'] == r['normal'] == 'True')
    if r['passed'] == 'True':
        assert r['testCode'] == '0' and int(r['bytes']) > 0
    if r['normal'] == 'True':
        assert r['code'] == '0' and r['timeout'] == 'False' and entries[-1]['finish'] == 'stop' and not float(r['reserved'])
summary = read('summary')
assert summary['started'] == summary['results'] == len(assigned)
for p, ceiling in [('OpenRouter', 60), ('Vercel', 40)]:
    close(paid[p], summary['paid'][p])
    close(prior[p]+paid[p]+held[p], summary['cumulativeBound'][p])
    assert summary['cumulativeBound'][p] <= ceiling
close(sum(held.values()), summary['unresolved'])
print(len(seen), 'requests accounted for, cumulative bound $%.5f' % sum(summary['cumulativeBound'].values()))
comparison = read('comparison')
def lead(result):
    s, o = result['sastakode'], result['opencode']
    return (s['quality'] > o['quality'] and s['both'] > o['both'] and
            s['costPerClean'] < o['costPerClean'] and s['normal'] >= o['normal'])
dev = summary['development']
pool = comparison['main+confirm']
release = dev['sastakode']['clean'] >= dev['previous']['clean'] and lead(pool)
d = pool['difference']
strong = (all(lead(comparison[k]) for k in ['main','confirm','main+confirm']) and
          d['quality']['lo'] > 0 and d['both']['lo'] > 0 and d['costPerClean']['hi'] < 0)
print('Quantitative release gates', release, 'Strong comparison', strong)
print('Local regression, safety and patch reviews also required.')
