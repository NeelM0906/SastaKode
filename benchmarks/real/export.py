"""Export an anonymized cost and quality audit. No keys and no calls."""
import hashlib, json, csv, sys
from pathlib import Path
from collections import defaultdict, Counter
root = Path('.build/real')
out = Path('benchmarks/real')
partial = '--partial' in sys.argv
def load(file):
    return json.loads((root/file).read_bytes())
def journal(file):
    return [json.loads(line) for line in (root/file).read_bytes().splitlines() if line]
def digest(data):
    return hashlib.sha256(data).hexdigest()
def write(file, rs):
    if partial: return
    with (out/file).open('w', newline='') as f:
        w=csv.DictWriter(f,fieldnames=rs[0].keys())
        w.writeheader()
        w.writerows(rs)
def receipt_key(gen):
    return digest(gen.encode()) if gen else ''
schedule=load('schedule.json')
schedule += [{**r,'stage':'environment','pair':'env-'+r['pair']} for r in schedule
             if r['stage']=='current' and r['repeat']==1 and r['alias']=='flash' and r['agent']!='control']
tasks={t['id']:t for t in load('tasks.json')+load('extra.json')}
agents=journal('ledger.jsonl')
judges=journal('judges.jsonl')
panel=[j['model'] for j in json.loads((out/'panel.json').read_text())]
runs={}
calls=defaultdict(list)
charges=[]
ratings={}
seen=set()
holds=json.loads((out/'unresolved.json').read_text())
lost={(x['pair'],x['agent']):x['hold'] for x in holds}
for log in [agents,judges]:
    pending={}
    for r in log:
        if r['kind']=='reserve':
            assert r['id'] not in pending
            pending[r['id']]=r
        if r['kind']=='result':
            key=r['pair'],r['agent']
            assert key not in runs
            runs[key]=r
        if r['kind']!='charge':continue
        assert pending.pop(r['id'])['provider']==r['provider']
        assert 0 <= r['cost'] <= r['hold']
        g=receipt_key(r.get('generation'))
        if r['status']==200:
            assert g and g not in seen
            seen.add(g)
        client='run' in r
        key=r.get('key','')
        if client:calls[r['run']].append(r)
        elif r['mode']=='grade' and r.get('scores'):
            assert key not in ratings
            ratings[key]=r['scores']
        charges.append(dict(phase=r.get('mode','agent'),provider=r['provider'],
            model=r.get('modelId',r.get('model')),episode=r['pair']+'-'+r['agent'] if client else key,
            generation_hash=g,status=r['status'],usd=r['cost'],input=r.get('input'),
            cached=r.get('cached'),output=r.get('output'),finish=r.get('finish'),
            ms=r.get('ms'),first_ms=r.get('first'),scores=''.join(map(str,r.get('scores') or []))))
    if not partial:
        expected={h['id']:h['hold'] for h in holds} if log is agents else {}
        assert {k:r['hold'] for k,r in pending.items()}==expected
        if log is agents:
            assert len([r for r in agents if r['kind']=='start'])==len(runs)

tests={(r['task'],r['id']):r for r in journal('acceptance/results.jsonl')}
eligible={t for t in tasks if tests.get((t,'upstream'),{}).get('ok') and not tests.get((t,'base'),{'ok':True})['ok']}
rows=[]
missing=[]
unverified=[]
for row in schedule:
    r=runs.get((row['pair'],row['agent']))
    if not r:
        if not partial:raise ValueError('Incomplete schedule')
        continue
    assert all(row[x]==r[x] for x in ['stage','task','agent','provider','modelId','repeat'])
    trace=calls[r['run']]
    ok=[c for c in trace if c['status']==200]
    assert len(ok)==r['calls']
    assert abs(sum(c['cost'] for c in trace)-r['cost'])<1e-9
    sha=r.get('sha','')
    if sha:assert digest((root/'diffs'/r['filename']).read_bytes())==sha
    task=r['task']
    finished=bool(r['code']==0 and not r.get('timeout') and r['requests']==r['calls'] and ok and ok[-1]['finish']=='stop')
    patch=bool(r.get('bytes',0))
    wants=patch and finished
    votes=[ratings.get('/'.join((task,sha,m))) for m in panel] if wants else []
    if None in votes:missing.append(row['pair']+'-'+row['agent'])
    functions=None
    if task in eligible:
        test=tests.get((task,sha))
        if patch and not test:unverified.append((task,sha))
        functions=int(bool(test and test['ok']))
    rows.append(dict(stage=row['stage'],pair=row['pair'],task=task,model=row['alias'],
        provider=row['provider'],repeat=row['repeat'],agent=row['agent'],sha256=sha,
        files=r.get('files',0),bytes=r.get('bytes',0),normal=int(finished),code=r['code'],
        timeout=int(bool(r.get('timeout'))),last=ok[-1]['finish'] if ok else None,
        calls=r['calls'],requests=r['requests'],tools=r.get('tools'),errors=r.get('errors'),
        wall_ms=r.get('wall'),input=sum(c['input'] for c in ok),cached=sum(c['cached'] for c in ok),
        output=sum(c['output'] for c in ok),usd=r['cost'],unresolved_max=lost.get((r['pair'],r['agent']),0),upstream_pass=functions,
        **{'judge'+str(i+1):''.join(map(str,v or [])) for i,v in enumerate(votes or [None]*3)}))
print('completed',len(rows),'of',len(schedule),'judge assessments outstanding',len(missing),
      'distinct executable checks outstanding',len(set(unverified)), 'enabled tasks',len(eligible))
print('usd', {k:sum(c['usd'] for c in charges if c['phase']==k) for k in ['agent','calibrate','grade']})
if partial: sys.exit()
assert len(runs)==len(schedule)==532
assert len(eligible)==3
assert not unverified
assert not any(t.get('infra') for t in tests.values())
assert sum(r['calls'] for r in rows)==sum(c['phase']=='agent' and c['status']==200 for c in charges)
write('episodes.csv',rows)
write('receipts.csv',charges)
write('executable.csv',[{k:t.get(k) for k in ('task','id','status','expired','passed','ok')} for t in tests.values()])
info={}
for k,t in tasks.items():
    names=['api-signature','logic-equivalence','integration-points','test-coverage']
    weights={x['name']:x['weight'] for x in t['metrics']}
    info[k]=dict(**t['source'],weights=[weights[n] for n in names],
        prompt_sha256=digest(t['turns'][0]['prompt'].encode()),
        reference_sha256=digest((root/'references'/(k+'.diff')).read_bytes()))
(out/'tasks.json').write_text(json.dumps(info,indent=2)+'\n')
