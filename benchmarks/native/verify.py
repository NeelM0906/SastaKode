"""Recount outcomes and check the run ledger without changing any scores."""
from pathlib import Path
import csv, json, re, hashlib
from collections import Counter
here=Path('benchmarks/native')
root=Path('.build/native')
read=lambda p:json.loads(p.read_text())
jobs=read(here/'assignments.json')
outcomes=list(csv.DictReader((here/'outcomes.csv').open()))
ledger=[json.loads(x) for x in (root/'ledger.jsonl').read_text().splitlines()]
def key(r):return r['pair'],r['agent']
for file,expected in read(here/'engine.json').items():
    assert hashlib.sha256((root/'engine'/file).read_bytes()).hexdigest()==expected
assert len(outcomes)==len(jobs)
assert [key(r) for r in ledger if r['kind']=='start']==[key(j) for j in jobs]
active=None
pending=set()
peak=0
for r in ledger:
    if r['kind']=='start':
        assert active is None
        active=key(r)
    assert active==key(r)
    if r['kind']=='reserve':
        pending.add(r['id'])
        peak=max(peak,len(pending))
    elif r['kind']=='call':
        pending.remove(r['id'])
        assert r['max']==32000
    elif r['kind']=='result':
        assert not pending
        active=None
    else: assert r['kind']=='start'
assert active is None
def suite(path,django):
    s=path.read_text()
    if django:
        n=int(re.search(r'^Ran (\d+) tests?',s,re.M)[1])
        # Capture test identities even where a docstring wraps the status line.
        ids=re.findall(r'^test\w+ \(([\w.]+)\)',s,re.M)
        assert len(ids)==n,(path,n,len(ids))
        return Counter(ids),bool(re.search(r'^OK(?: |$)',s,re.M))
    ids=re.findall(r'^PASSED (\S+\.py::.+)$',s,re.M)
    return Counter(ids),not re.search(r'^(FAILED|ERROR) ',s,re.M)
checks=[]
for job,row in zip(jobs,outcomes):
    assert (row['issue'],row['agent'],row['model'])==(job['task'],job['agent'],job['alias'])
    path=root/'validation'/(job['pair']+'-'+job['agent']+'.log')
    ref,ok=suite(root/'validation'/(job['task']+'-reference.log'),job['task'].startswith('django'))
    assert ref and ok
    actual,ok=suite(path,job['task'].startswith('django')) if path.exists() else ({},False)
    passed=bool(ok and actual==ref)
    assert passed==bool(int(row['passed'])),path
    checks.append(dict(pair=job['pair'],agent=job['agent'],reference_ids=sum(ref.values()),verified_pass=passed))
free=[r['at'] for r in ledger if r['kind']=='reserve' and r['alias']=='flint']
rpm=max(sum(t-60000<s<=t for s in free) for t in free)
assert rpm<=20
report=dict(starts=len(checks),peak_agents=1,peak_inflight=peak,peak_free_starts_per_minute=rpm,checks=checks)
(here/'verification.json').write_text(json.dumps(report,indent=2)+'\n')
print(len(checks),'verified, peak in flight',peak,'peak free RPM',rpm)
