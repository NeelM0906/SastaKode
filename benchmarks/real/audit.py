"""Recompute scores and paired intervals from the redacted exports, using Python 3.10+."""
import csv,json,statistics as st,random,math
from pathlib import Path
from collections import Counter,defaultdict
from decimal import Decimal
root=Path(__file__).parent
def read(name):
    with (root/name).open(newline='') as f:return list(csv.DictReader(f))
def group(xs,k):
    data=defaultdict(list)
    for x in xs:data[x[k]].append(x)
    return data
def qtile(xs,p):
    v=sorted(xs)
    if not v:return None
    at=(len(v)-1)*p
    return v[math.floor(at)]*(1-at%1)+v[math.ceil(at)]*(at%1)
def div(a,b):
    return a/b if b else None
tasks=json.loads((root/'tasks.json').read_text())
panel=[r['model'] for r in json.loads((root/'panel.json').read_text())]
episodes=read('episodes.csv')
receipts=read('receipts.csv')
execution=read('executable.csv')
tests={(r['task'],r['id']):r for r in execution}
assert len(tests)==len(execution)
assert len(episodes)==532 and len(tasks)==14
assert not any(r['expired']=='True' and r['ok']=='True' for r in execution)
assert all(x['status']=='200' or Decimal(x['usd'])==0 for x in receipts)
ids=[x['generation_hash'] for x in receipts if x['status']=='200']
assert all(ids) and len(set(ids))==len(ids)
traces=group([x for x in receipts if x['phase']=='agent'],'episode')
votes={x['episode']:x['scores'] for x in receipts if x['phase']=='grade' and x['scores']}
prior={'OpenRouter':1.028641206959184,'Vercel':2.417508487}
spend={k:sum(float(x['usd']) for x in v) for k,v in group(receipts,'phase').items()}
billed={k:sum(float(x['usd']) for x in v)+prior[k] for k,v in group(receipts,'provider').items()}
holds=json.loads((root/'unresolved.json').read_text())
lost={(x['pair'],x['agent']):x['hold'] for x in holds}
assert all(x['provider']=='OpenRouter' for x in holds)
assert billed['OpenRouter']+sum(lost.values())<=60 and billed['Vercel']<=40
assert abs(sum(spend.values())+sum(prior.values())-sum(billed.values()))<1e-7
missing=[]
for r in episodes:
    task=r['task']
    for k in ['repeat','normal','bytes','files','calls','requests','input','cached','output','timeout']:
        r[k]=int(r[k])
    r['usd']=float(r['usd'])
    r['sec']=float(r['wall_ms'])/1000 if r['wall_ms'] else 300
    calls=traces.pop(r['pair']+'-'+r['agent'],[])
    assert abs(sum(float(c['usd']) for c in calls)-r['usd'])<1e-8
    r['maxExtra']=float(r['unresolved_max'])
    assert r['maxExtra']==lost.get((r['pair'],r['agent']),0)
    assert len(calls)+int(r['maxExtra']>0)==r['requests']
    if r['maxExtra']:assert r['normal']==0 and r['provider']=='OpenRouter'
    calls=[c for c in calls if c['status']=='200']
    assert len(calls)==r['calls']<=24
    for k in ['input','cached','output']:assert sum(int(c[k]) for c in calls)==r[k]
    normal=bool(calls and not r['timeout'] and r['code']=='0' and r['requests']==len(calls) and calls[-1]['finish']=='stop')
    assert normal==bool(r['normal'])
    r['graded']=bool(r['bytes'] and normal)
    r['hasPatch']=int(bool(r['bytes']))
    r['exec']=None
    if (task,'upstream') in tests:
        ref=tests[task,'upstream']
        assert ref['ok']=='True' and tests[task,'base']['ok']=='False'
        passed=False
        if r['bytes']:
            test=tests[task,r['sha256']]
            passed=test['status']=='0' and int(test['passed'])>=int(ref['passed'])
            assert passed==(test['ok']=='True')
        assert int(r['upstream_pass'])==int(passed)
        r['exec']=int(passed and normal)
    elif r['upstream_pass']:raise ValueError('Unexpected test row')
    r['score']=r['strict']=r['disagree']=0
    r['votes']=[0.0]*3
    if r['graded']:
        a=[]
        for i,m in enumerate(panel):
            vote=votes.get(task+'/'+r['sha256']+'/'+m,'')
            assert vote==r['judge'+str(i+1)]
            if vote:
                assert len(vote)==4 and set(vote)<=set('01')
                a.append([int(v) for v in vote])
        if len(a)!=3:
            missing.append(r['pair']+'-'+r['agent'])
            r['score']=None
            continue
        w=tasks[task]['weights']
        weights=[x/sum(w) for x in w]
        r['votes']=[sum(i*j for i,j in zip(v,weights)) for v in a]
        dims=list(zip(*a))
        r['disagree']=int(any(len(set(x))>1 for x in dims))
        r['score']=max(0,sum(weight*(st.mean(x)-.5*st.pvariance(x)) for x,weight in zip(dims,weights)))
        r['strict']=int(all(sum(x)>=2 for x in dims))
assert not traces
pairs=group(episodes,'pair')
assert len(pairs)==238
for pair,xs in pairs.items():
    assert {r['agent'] for r in xs}==({'opencode','sastakode','control'} if len(xs)==3 else {'opencode','sastakode'})
    assert len({(r['task'],r['model'],r['provider'],r['repeat']) for r in xs})==1
    assert all(pair==('env-' if r['stage']=='environment' else '')+'-'.join([r['task'],r['model'],r['provider'],str(r['repeat'])]) for r in xs)
def metrics(xs):
    scored=[r for r in xs if r['score'] is not None]
    costs=sum(r['usd'] for r in xs)
    upper=costs+sum(r['maxExtra'] for r in xs)
    points=sum(r['score'] for r in scored)
    funcs=[r for r in xs if r['exec'] is not None]
    groups=group(xs,'task')
    return dict(n=len(xs),missing=len(xs)-len(scored),normal=sum(r['normal'] for r in xs),
        patches=sum(r['hasPatch'] for r in xs),finishedPatches=sum(r['graded'] for r in xs),
        strict=sum(r['strict'] for r in xs),dissent=sum(r['disagree'] for r in xs),
        score=div(points,len(scored)),bounds=[points/len(xs),(points+len(xs)-len(scored))/len(xs)],
        usdUpper=upper,upperPerPoint=div(upper,points) if len(scored)==len(xs) else None,
        usd=costs,usdPerAttempt=costs/len(xs),usdPerPoint=div(costs,points) if len(scored)==len(xs) else None,
        p50=qtile([r['sec'] for r in xs],.5),p90=qtile([r['sec'] for r in xs],.9),
        input=sum(r['input'] for r in xs),cached=sum(r['cached'] for r in xs),
        cache=div(sum(r['cached'] for r in xs),sum(r['input'] for r in xs)),
        output=sum(r['output'] for r in xs),calls=sum(r['calls'] for r in xs),
        timeouts=sum(r['timeout'] for r in xs),limit=sum(r['calls']==24 and not r['normal'] for r in xs),
        execN=len(funcs),execPass=sum(x['exec'] for x in funcs),rawPass=sum(int(x['upstream_pass']) for x in funcs),
        judges=[div(sum(r['votes'][i] for r in scored),len(scored)) for i in range(3)])
def summarize(rows):return {k:metrics(xs) for k,xs in group(rows,'agent').items()}
def comparison(rows,other):
    g=group(rows,'agent')
    a={x['pair']:x for x in g['sastakode']}
    b={x['pair']:x for x in g[other]}
    assert a.keys()==b.keys()
    ids=sorted(a)
    if any(a[i]['score'] is None or b[i]['score'] is None for i in ids):
        return {'incomplete':True}
    clusters=defaultdict(list)
    for i in ids:clusters[a[i]['task']].append(i)
    data=[]
    for batch in clusters.values():
        data.append(tuple(sum(r[i][k] for i in batch) for r in (a,b) for k in ['score','usd'])+(len(batch),))
    rng=random.Random(414101)
    def effect(sub):
        qa,ca,qb,cb,n=map(sum,zip(*sub))
        return 100*(qa-qb)/n,100*(1-ca*qb/(cb*qa)) if qa*cb*qb else None
    delta,saving=effect(data)
    draws=[effect(rng.choices(data,k=len(data))) for _ in range(10000)]
    ci=lambda k:[qtile([x[k] for x in draws if x[k] is not None],p) for p in [.025,.975]]
    p90a=qtile([a[i]['sec'] for i in ids],.9)
    p90b=qtile([b[i]['sec'] for i in ids],.9)
    aStats,bStats=metrics(list(a.values())),metrics(list(b.values()))
    if aStats['usdPerPoint'] is not None and bStats['usdPerPoint']:
        bounds=[100*(1-aStats['upperPerPoint']/bStats['usdPerPoint']),100*(1-aStats['usdPerPoint']/bStats['upperPerPoint'])]
    else:bounds=None
    return dict(savingsBounds=bounds,pairs=len(ids),clusters=len(data),delta=delta,deltaCI=ci(0),saving=saving,savingCI=ci(1),
        cheaper=sum(a[i]['usd']<b[i]['usd'] for i in ids),faster=sum(a[i]['sec']<b[i]['sec'] for i in ids),
        better=sum(a[i]['score']>b[i]['score'] for i in ids),worse=sum(a[i]['score']<b[i]['score'] for i in ids),
        target=bool(delta>=-1e-10 and saving is not None and (saving>=30 and p90a<=p90b if other=='opencode' else saving>0)))
result=dict(unresolvedMax=sum(lost.values()),spend=spend,cumulative=billed,requests=len(receipts),missing=missing,
            calibration=[{k:r[k] for k in ['episode','scores','finish','usd']} for r in receipts if r['phase']=='calibrate'])
for stage,stageRows in group(episodes,'stage').items():
    main=[r for r in stageRows if r['agent']!='control']
    controls=[r for r in stageRows if len(pairs[r['pair']])==3 and r['agent']!='opencode']
    area=dict(main=summarize(main),effect=comparison(main,'opencode'))
    if stage=='environment':
        original=[r for r in episodes if r['stage']=='current' and r['repeat']==1 and r['model']=='flash' and r['agent']!='control']
        assert len(main)==len(original)==28
        assert {'env-'+r['pair']+r['agent'] for r in original}=={r['pair']+r['agent'] for r in main}
        area['original']=summarize(original)
        area['effect'].pop('target',None)
    else:
        area.update(control=summarize(controls),upgrade=comparison(controls,'control'))
    for label in ('task','model','provider','repeat'):
        area[label]={k:summarize(xs) for k,xs in group(main,label).items()}
    if stage=='current':
        area['reliability']={}
        for agent,rows in group(main,'agent').items():
            groups=defaultdict(list)
            for r in rows:groups[(r['task'],r['model'],r['provider'])].append(r)
            assert len(groups)==56 and all(len(v)==3 for v in groups.values())
            area['reliability'][agent]=dict(strictPasses=Counter(sum(x['strict'] for x in v) for v in groups.values()),
                sameDiff=sum(len({r['sha256'] for r in v})==1 and all(r['bytes'] for r in v) for v in groups.values()))
    result[stage]=area
    print(stage,area['effect'],area.get('upgrade',''))
(root/'summary.json').write_text(json.dumps(result,indent=2)+'\n')
print('Verified',len(episodes),'episodes,',len(ids),'priced generations, cumulative USD',sum(billed.values()))
