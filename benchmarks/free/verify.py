"""Offline consistency checks for exported results. No model calls or credentials."""
import csv,json,hashlib,sys
from pathlib import Path
from decimal import Decimal
from collections import Counter

here=Path(__file__).parent
load=lambda path:json.loads((here/path).read_text())
phases=sys.argv[1:] or ['dev','confirm']+(['additional'] if (here/'additional.json').exists() else [])+(['muse'] if (here/'muse.json').exists() else [])
schedules=[row for phase in phases for row in load(phase+'.json')]
old=[r for prior in ['range','forge'] for r in load('../'+prior+'/sampling.json')]
assert not {r['sha'] for r in schedules}.intersection(r['sha'] for r in old)
assert not {r['task'] for r in schedules}.intersection(r['task'] for r in old)
admitted=[r['task'] for r in load('sampling.json') if r['eligible']]
assert [r['task'] for r in schedules[::2]]==admitted[:len(schedules)//2]
for left,right in zip(schedules[::2],schedules[1::2]):
    assert {left['agent'],right['agent']}=={'sastakode','opencode'}
    assert {**left,'agent':''}=={**right,'agent':''} and left['modelId'].endswith(':free')
for phase in phases:
    for line in (here/(phase+'.sha256')).read_text().splitlines():
        digest,path=line.split('  ',1)
        if path.startswith('benchmarks/free/'):
            assert hashlib.sha256((here/Path(path).relative_to('benchmarks/free')).read_bytes()).hexdigest()==digest,path
rows=list(csv.DictReader((here/'outcomes.csv').open()))
calls=list(csv.DictReader((here/'calls.csv').open()))
assert len(rows)==len(schedules)
assert len(set(c['request_hash'] for c in calls))==len(calls)
assert len([c for c in calls if c['phase'] in phases])==sum(int(row['requests']) for row in rows)
for row,job in zip(rows,schedules):
    assert (row['issue'],row['agent'],row['model'],row['phase'])==(job['task'],job['agent'],job['modelId'],job['stage'])
    match=[c for c in calls if c['phase']==row['phase'] and c['pair']==job['pair'] and c['agent']==job['agent']]
    assert len(match)==int(row['requests'])<=(40 if row['phase']=='additional' else 24) and all(c['model']==row['model'] for c in match)
    ok=[c for c in match if c['status']=='200']
    assert len(ok)==int(row['success'])
    assert all(Decimal(c['cost'])==0 for c in ok)
    assert sum(c['status']=='unconfirmed' for c in match)==int(row['unconfirmed'])
    for field in ('input_tokens','cached_tokens','output_tokens'):
        assert sum(int(c[field]) for c in ok)==int(row[field])
    assert (row['passed']=='1')==(row['grade']=='pass')
    if row['passed']=='1':assert int(row['bytes'])>0
    if row['grade']=='no source diff':assert row['sha256']==hashlib.sha256(b'').hexdigest()
    if row['grade']=='grading error':print('Check grading error',row['issue'],row['agent'])
for phase in phases:
    for agent in ('sastakode','opencode'):
        cohort=[r for r in rows if r['phase']==phase and r['agent']==agent]
        print(phase,agent,len(cohort),dict(Counter(r['grade'] for r in cohort)))
paid=[c for c in calls if c['phase'] in ('design','refine')]
print('Self-development',len(paid),'requests, USD',sum(Decimal(c['cost']) for c in paid))
print('Verified',len(schedules)//2,'paired assignments')

interrupted={r['request_hash'] for r in calls if r['phase'] in phases and r['status']=='unconfirmed'}
receipts=[r for r in load('receipts.json') if r['phase'] in phases]
assert len(receipts)==len(interrupted) and {r['request_hash'] for r in receipts}==interrupted
print('Interrupted requests with verified zero billing',sum(r.get('billed')==0 for r in receipts),'of',len(interrupted))
