"""Descriptive secondary metrics, without changes to the frozen endpoints."""
from pathlib import Path
from collections import Counter, defaultdict
import csv, json, statistics

folder = Path(__file__).resolve().parent
with (folder/'episodes.csv').open() as f:
    rows = [r for r in csv.DictReader(f) if r['stage'] in ('main', 'confirm')]
for row in rows:
    row['repo'] = row['task'].split('__')[0]
    row['route'] = row['provider']+' '+row['alias']
    row['price'] = float(row['cost'])+float(row['reserved'])
    row['pass'] = row['passed']=='True'
    row['solved'] = row['clean']=='True'

def summarize(attempts):
    tasks = defaultdict(list)
    for r in attempts:
        tasks[r['task']].append(r)
    assert all(len(a)==2 for a in tasks.values())
    cost = sum(r['price'] for r in attempts)
    passed = sum(r['pass'] for r in attempts)
    solved = sum(r['solved'] for r in attempts)
    return dict(issues=len(tasks), passed=passed, clean=solved,
        rawTwice=sum(all(r['pass'] for r in a) for a in tasks.values()),
        cleanTwice=sum(all(r['solved'] for r in a) for a in tasks.values()),
        rawAtLeastOnce=sum(any(r['pass'] for r in a) for a in tasks.values()),
        cost=cost, costPerPassingPatch=cost/passed if passed else None,
        costPerClean=cost/solved if solved else None,
        medianAttemptCost=statistics.median(r['price'] for r in attempts),
        timedOut=sum(r['timeout']=='True' for r in attempts),
        noPatch=sum(r['bytes']=='0' for r in attempts),
        over24=sum(int(r['calls'])>24 for r in attempts),
        over24Passed=sum(int(r['calls'])>24 and r['pass'] for r in attempts),
        multiFile=sum(int(r['files'])>1 for r in attempts),
        multiFilePassed=sum(int(r['files'])>1 and r['pass'] for r in attempts))
report={}
for name in ['main','confirm','pooled']:
    group=[r for r in rows if name=='pooled' or r['stage']==name]
    if len(group)!=(256 if name=='pooled' else 128):
        continue
    results=report[name]={}
    for agent in ['sastakode','opencode']:
        a=[r for r in group if r['agent']==agent]
        info=results[agent]=summarize(a)
        for k in ['repo','route']:
            values=sorted(set(r[k] for r in a))
            info[k]={v:summarize([r for r in a if r[k]==v]) for v in values}
            info['omit_'+k]={v:summarize([r for r in a if r[k]!=v]) for v in values}
        info['byAttempt']={}
        for i in ('1','2'):
            runs=[r for r in a if r['repeat']==i]
            info['byAttempt'][i]=dict(passed=sum(r['pass'] for r in runs),
                clean=sum(r['solved'] for r in runs),
                medianSeconds=statistics.median(int(r['wall'])/1000 for r in runs),
                cost=sum(r['price'] for r in runs),
                cacheFraction=sum(int(r['cached']) for r in runs)/sum(int(r['input']) for r in runs))
        print(name,agent,'raw twice',info['rawTwice'],'raw $/pass',round(info['costPerPassingPatch'],5),
              'no patch',info['noPatch'],'timeout',info['timedOut'])
    matched=defaultdict(dict)
    for r in group:matched[r['pair']][r['agent']]=r['pass']
    results['pairedPatches']=dict(Counter('both' if s and o else 'sastakode' if s else 'opencode' if o else 'neither'
        for s,o in ((d['sastakode'],d['opencode']) for d in matched.values())))
(folder/'sensitivity.json').write_text(json.dumps(report,indent=2)+'\n')
