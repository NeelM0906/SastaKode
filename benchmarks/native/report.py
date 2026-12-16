"""Offline reporting. Preserve failures and exclude only unstarted jobs from trial denominators."""
import json, csv, statistics, hashlib, math
from pathlib import Path
from collections import Counter
here=Path('benchmarks/native')
root=Path('.build/native')
jobs=json.loads((here/'assignments.json').read_text())
rows=[json.loads(line) for line in (root/'ledger.jsonl').read_text().splitlines()]
assert not (root/'active.lock').exists(), 'Wait for inference'
audit=json.loads((here/'audit-controls.json').read_text())
assert {r['task'] for r in audit if r['passes'] and r['base_fails']} == {j['task'] for j in jobs}
receipt_file=root/'receipts.json'
receipts=json.loads(receipt_file.read_text()) if receipt_file.exists() else {}
for r in rows:
    if r['kind']=='call':
        r['receipt']='stream' if r.get('cost') is not None else 'unpriced'
        if r.get('cost') is None and r['id'] in receipts:
            r['cost']=receipts[r['id']]
            r['receipt']='generation'
attempts=[]
trace=[]
missing=[]
for job in jobs:
    pair=job['pair']
    agent=job['agent']
    group=[r for r in rows if (r['pair'],r['agent'])==(pair,agent)]
    if not group:
        missing.append([pair,agent])
        continue
    assert sum(r['kind']=='start' for r in group)==1
    results=[r for r in group if r['kind']=='result']
    assert len(results)<=1
    result=results[0] if results else {}
    ids=[r['id'] for r in group if r['kind']=='reserve']
    charges={r['id']:r for r in group if r['kind']=='call'}
    sequence=[charges.get(i,{'error':'missing receipt'}) for i in ids]
    for index,r in enumerate(sequence,1):
        trace.append(dict(pair=pair,agent=agent,request=index,**{field:r.get(field) for field in
            ('status','provider','max','ms','wait','firstByte','done','finish','error','input','cache','output','cost','receipt')}))
    grade={}
    if result and not result.get('runnerError'):
        grade=json.loads((root/'grades'/(pair+'-'+agent+'.json')).read_text())
        patch=(root/'diffs'/result['filename']).read_bytes()
        assert hashlib.sha256(patch).hexdigest()==result['sha']
    last=sequence[-1] if sequence else {}
    local=[r['reason'] for r in group if r['kind']=='local']
    incidents=[r['error'] for r in sequence if r.get('error')]
    if local: stop=local[-1]
    elif result.get('runnerError') or not results: stop='runner'
    elif last.get('error'): stop=last['error']
    elif result['code']!=0 or result['agentError']: stop='client error'
    elif last.get('finish')=='stop' and result['answer']: stop='normal'
    else: stop='other '+str(last.get('finish'))
    solved=bool(grade.get('ok'))
    unknown=sum(c.get('cost') is None for c in sequence)
    tools=result.get('toolNames',[])
    seconds=lambda t:round(t/1000,3) if t is not None else None
    total=lambda k:sum(c.get(k) or 0 for c in sequence)
    attempts.append(dict(model=job['alias'],issue=job['task'],agent=agent,passed=int(solved),
        clean=int(solved and stop=='normal'),termination=stop,provider_incidents=len(incidents),
        provider_errors=' '.join(incidents),seconds=seconds(result.get('wall')),first_write_s=seconds(result.get('firstWrite')),
        wait_s=seconds(total('wait')),requests=len(ids),complete=sum(bool(c.get('done') and not c.get('error')) for c in sequence),
        input_tokens=total('input'),cached_tokens=total('cache'),output_tokens=total('output'),
        usd=round(total('cost'),10),unpriced=unknown,tools=len(tools),tool_errors=sum(t.endswith('!') for t in tools),
        failure_labels=' '.join(result.get('failures',[])),tool_sequence=' '.join(tools),
        bytes=result.get('bytes'),sha256=result.get('sha'),grade='pass' if solved else
        'no production patch' if result.get('bytes')==0 else 'grader error' if grade.get('error') else
        'tests failed' if grade else 'missing'))
def write(name,data):
    if data:
        with (here/name).open('w',newline='') as out:
            writer=csv.DictWriter(out,fieldnames=list(data[0]),lineterminator='\n')
            writer.writeheader()
            writer.writerows(data)
write('outcomes.csv',attempts)
write('calls.csv',trace)
def tally(group):
    count=lambda k:sum(t[k] for t in group)
    clean=count('clean')
    usd=count('usd')
    return dict(n=len(group),passed=count('passed'),clean=clean,normal=sum(t['termination']=='normal' for t in group),
        stops=dict(Counter(t['termination'] for t in group)),incident_free=sum(t['provider_incidents']==0 for t in group),
        incidents=count('provider_incidents'),requests=count('requests'),completed=count('complete'),
        tools=count('tools'),tool_errors=count('tool_errors'),input=count('input_tokens'),cached=count('cached_tokens'),
        output=count('output_tokens'),median_s=statistics.median(t['seconds'] for t in group if t['seconds'] is not None)
        if any(t['seconds'] is not None for t in group) else None,
        wait_s=round(count('wait_s'),3),reported_usd=round(usd,8),unpriced=count('unpriced'),
        usd_per_clean=round(usd/clean,8) if clean and not count('unpriced') else None)
summary={'unstarted':missing}
for model in ['flint','flash']:
    subset=[t for t in attempts if t['model']==model]
    a,b=({t['issue']:t for t in subset if t['agent']==g} for g in ['sastakode','opencode'])
    shared=a.keys()&b.keys()
    paired={}
    for label in ['passed','clean']:
        wins=sum(a[i][label]>b[i][label] for i in shared)
        losses=sum(a[i][label]<b[i][label] for i in shared)
        n=wins+losses
        p=min(1,2*sum(math.comb(n,k) for k in range(min(wins,losses)+1))/2**n)
        paired[label]=dict(both=sum(a[i][label]*b[i][label] for i in shared),sastakode_only=wins,
            opencode_only=losses,neither=sum(not(a[i][label] or b[i][label]) for i in shared),exact_p=p)
    summary[model]=dict(sastakode=tally(list(a.values())),opencode=tally(list(b.values())),pairs=len(shared),paired=paired)
(here/'summary.json').write_text(json.dumps(summary,indent=2)+'\n')
print(json.dumps(summary,indent=2))
