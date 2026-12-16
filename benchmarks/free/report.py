"""Export assignment-level outcomes without tokens, private prompts or raw provider logs."""
from collections import Counter
from pathlib import Path
import csv,hashlib,json,statistics,sys

here=Path(__file__).parent
base=Path('.build/free')
ledger=[json.loads(line) for line in (base/'ledger.jsonl').read_text().splitlines()]
load=lambda p:json.loads(p.read_text())
rows=[]
for phase in sys.argv[1:] or ['dev','confirm','additional','muse']:
    schedule=load(here/(phase+'.json'))
    for job in schedule:
        pair,engine=job['pair'],job['agent']
        def matches(r):
            return r.get('pair')==pair and r.get('agent')==engine
        items=[r for r in ledger if matches(r)]
        results=[r for r in items if r['kind']=='result']
        if len(results)!=1 or sum(r['kind']=='start' for r in items)!=1:
            sys.exit('Missing or duplicate result for '+pair+' '+engine)
        result=results[0]
        assert result['stage']==phase and result['modelId']==job['modelId']
        grade=load(base/'grades'/(pair+'-'+engine+'.json'))
        if 'filename' in result:
            data=(base/'diffs'/result['filename']).read_bytes()
            assert len(data)==result['bytes'] and hashlib.sha256(data).hexdigest()==result['sha']
        reserves=[r for r in items if r['kind']=='reserve']
        receipts=[r for r in items if r['kind']=='charge']
        ok=[r for r in receipts if r['status']==200]
        assert len(reserves)==result['requests']<=(40 if phase=='additional' else 24) and len(ok)==result['calls']
        assert len({r['id'] for r in receipts})==len(receipts)
        assert all(r['modelId']==job['modelId'] and r['hold']==0 for r in reserves)
        total=lambda field:sum(r.get(field) or 0 for r in ok)
        normal=result.get('code')==0 and not result.get('agentError') and not result.get('timeout') and bool(result.get('answer'))
        rows.append(dict(phase=phase,issue=job['task'],agent=engine,model=job['modelId'],
            passed=int(grade['ok']),clean_exit=int(normal),timeout=int(bool(result.get('timeout'))),
            seconds=round(result.get('wall',0)/1000,2),requests=len(reserves),success=len(ok),
            rejected=len(receipts)-len(ok),unconfirmed=len(reserves)-len(receipts),reported_usd=total('cost'),
            input_tokens=total('input'),cached_tokens=total('cached'),output_tokens=total('output'),
            tool_count=result.get('tools',0),tool_errors=result.get('errors',0),
            tool_types=json.dumps(Counter(result.get('toolNames',[])),sort_keys=True),
            bytes=result.get('bytes',0),sha256=result.get('sha',''),
            grade='pass' if grade['ok'] else ('no source diff' if grade.get('error')=='no change' else
            'grading error' if grade.get('error') else 'test failure')))
    for engine in ['sastakode','opencode']:
        sub=[r for r in rows if r['phase']==phase and r['agent']==engine]
        print(phase,engine,len(sub),{k:sum(r[k] for r in sub) for k in ('passed','clean_exit','timeout','requests','success','unconfirmed','reported_usd','input_tokens','cached_tokens','output_tokens')},'median s',statistics.median(r['seconds'] for r in sub))
    pairs=Counter()
    for key in sorted(set(r['issue'] for r in rows if r['phase']==phase)):
        a,b=sorted([r for r in rows if r['issue']==key and r['phase']==phase],key=lambda r:r['agent'])
        assert a['agent']=='opencode' and b['agent']=='sastakode' and a['model']==b['model']
        pairs[b['passed']-a['passed']]+=1
    print('Sastakode wins/ties/losses',pairs[1],pairs[0],pairs[-1])
with (here/'outcomes.csv').open('w',newline='') as f:
    writer=csv.DictWriter(f,fieldnames=rows[0].keys(),lineterminator='\n')
    writer.writeheader()
    writer.writerows(rows)
probes=[list(load(base/(name+'.json')).values()) for name in ['probe','probe2','probe3']]
(here/'screen.json').write_text(json.dumps(probes,indent=2)+'\n')

# Hash provider-specific identifiers. Retain non-content telemetry for every call,
# including the self-development attempts and any missing upstream receipts.
charges={r['id']:r for r in ledger if r['kind']=='charge'}
calls=[]
for r in ledger:
    if r['kind']!='reserve':continue
    c=charges.get(r['id'],{})
    calls.append(dict(phase=r['phase'],pair=r['pair'],agent=r['agent'],model=r['modelId'],
        request_hash=hashlib.sha256(r['id'].encode()).hexdigest(),started_ms=r['started'],
        status=c.get('status','unconfirmed'),elapsed_ms=c.get('ms'),input_tokens=c.get('input'),
        cached_tokens=c.get('cached'),output_tokens=c.get('output'),cost=c.get('cost')))
with (here/'calls.csv').open('w',newline='') as f:
    writer=csv.DictWriter(f,fieldnames=calls[0].keys(),lineterminator='\n')
    writer.writeheader()
    writer.writerows(calls)
