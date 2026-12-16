"""Reconcile every call, patch and test receipt. Bootstrap by independent issue."""
from collections import defaultdict,Counter
import json,csv,hashlib,statistics as stats,random,math,sys
from pathlib import Path
base=Path('.build/issues')
out=Path('benchmarks/issues')
ledger=list(map(json.loads,(base/'ledger.jsonl').read_text().splitlines()))
schedule=json.loads((base/'schedule.json').read_text())
schedule+=json.loads((base/'wide.json').read_text())
schedule+=json.loads((base/'recovery.json').read_text())
keys=lambda r:(r['pair'],r['agent'])
jobs={keys(x):x for x in schedule}
assert len(jobs)==len(schedule)
started=set()
results={}
holds={}
calls=defaultdict(list)
paid=Counter()
ids=set()
limit=25
for x in ledger:
 k=x['kind']
 if k=='allowance':
  assert x['limit']==limit+5<=100
  limit=x['limit']
 if k=='start':
  assert keys(x) in jobs and keys(x) not in started
  started.add(keys(x))
 if k=='reserve':
  assert x['id'] not in ids and keys(x) in started
  ids.add(x['id'])
  holds[x['id']]=x
 if k=='charge':
  r=holds.pop(x['id'])
  assert all(x[j]==v for j,v in r.items() if j!='kind') and 0<=x['cost']<=r['hold']
  calls[x['run']].append(x)
  paid[x['provider']]+=x['cost']
 if k=='result':
  j=keys(x)
  assert j in started and j not in results
  assert all(x[a]==jobs[j][a] for a in ('modelId','provider','stage','task','repeat'))
  assert abs(sum(a['cost'] for a in calls[x['run']])-x['cost'])<1e-7
  assert x['requests']<=(48 if x['stage'] in ('wide','recovery') else 24)
  results[j]=x
 total={p:prior+paid[p]+sum(r['hold'] for r in holds.values() if r['provider']==p) for p,prior in [('Vercel',10.601),('OpenRouter',9.947)]}
 assert sum(total.values())<=limit+1e-8 and total['OpenRouter']<=60 and total['Vercel']<=40
def write(name,rows):
 if not rows:return
 with (out/name).open('w') as f:
  w=csv.DictWriter(f,fieldnames=list(rows[0]))
  w.writeheader()
  w.writerows(rows)
receipts=[{k:r.get(k) for k in ['pair','agent','provider','modelId','status','cost','hold','input','cached','output','thinking','ms','first','finish','id']} for r in ledger if r['kind']=='charge'] 
receipts.extend({k:r.get(k) for k in receipts[0]} for r in holds.values())
write('calls.csv',receipts)
data=[]
for j,r in results.items():
 a=calls[r['run']]
 g=base/'grades'/(r['pair']+'-'+r['agent']+'.json')
 if not g.exists():continue
 g=json.loads(g.read_text())
 if r.get('sha'):
  assert hashlib.sha256((base/'diffs'/r['filename']).read_bytes()).hexdigest()==r['sha']
 reserve=sum(h['hold'] for h in holds.values() if h['run']==r['run'])
 normal=bool(r.get('code')==0 and not r.get('timeout') and r.get('answer') and not r.get('agentError') and a and a[-1].get('finish')=='stop' and not reserve)
 d={k:r.get(k) for k in ['stage','task','repeat','agent','provider','alias','pair','files','bytes','sha','code','timeout','wall','calls','requests','tools','errors','cost']}
 d.update(reserved=reserve,normal=normal,passed=g['ok'],clean=normal and g['ok'],testCode=g.get('code'),error=g.get('error','').splitlines()[0][:60] if g.get('error') else '',**{k:sum(x.get(k,0) or 0 for x in a) for k in ('input','cached','output')})
 data.append(d)
write('episodes.csv',data)
def metrics(rows):
 n=len(rows)
 cost=sum(r['cost']+r['reserved'] for r in rows)
 clean=sum(r['clean'] for r in rows)
 bytask=defaultdict(list)
 for r in rows:bytask[r['task']].append(r)
 both=sum(len(b)==2 and all(r['clean'] for r in b) for b in bytask.values())
 return dict(n=n,passed=sum(r['passed'] for r in rows),clean=clean,normal=sum(r['normal'] for r in rows),both=both,cost=cost,unit=cost/clean if clean else None,mean=cost/n)
def describe(rows):
 m=metrics(rows)
 wall=sorted((x['wall'] or 300000)/1000 for x in rows)
 return dict(m,issues=len(set(x['task'] for x in rows)),median=stats.median(wall),p90=wall[math.ceil(.9*len(rows))-1],**{k:sum(x[k] or 0 for x in rows) for k in ('input','cached','output','calls','errors','timeout','reserved')})
def compare(rows):
 groups=defaultdict(lambda:defaultdict(list))
 for r in rows:groups[r['agent']][r['task']].append(r)
 agents=['sastakode','opencode']
 def delta(ids):
  x,y=[metrics([r for i in ids for r in groups[a][i]]) for a in agents]
  result={k:(x[k]-y[k])/x['n'] for k in ['passed','clean','normal']}
  result['both']=(x['both']-y['both'])/len(ids)
  # Count duplicated clusters in the bootstrap with their full multiplicity.
  result['both']=sum(all(r['clean'] for r in groups[agents[0]][i])-all(r['clean'] for r in groups[agents[1]][i]) for i in ids)/len(ids)
  result['unit']=x['unit']-y['unit'] if x['unit']!=None and y['unit']!=None else None
  result['mean']=x['mean']-y['mean']
  return result
 ids=sorted(groups[agents[0]])
 rng=random.Random(47321)
 point=delta(ids)
 samples=[delta(rng.choices(ids,k=len(ids))) for _ in range(10000)]
 ans={}
 for k,v in point.items():
  vals=sorted(t[k] for t in samples if t[k]!=None)
  ans[k]=dict(estimate=v,lo=vals[250] if len(vals)==10000 else None,hi=vals[9749] if len(vals)==10000 else None)
 return ans
summary=dict(paid=dict(paid),unresolved=sum(x['hold'] for x in holds.values()),cumulativeBound=total,started=len(started),results=len(results),graded=len(data))
for stage in ['development','primary','confirmation','wide','recovery']:
 d=[x for x in data if x['stage']==stage]
 if not d:continue
 s=summary[stage]={a:describe([x for x in d if x['agent']==a]) for a in sorted(set(x['agent'] for x in d))}
 print(stage)
 for a,m in s.items():print(a,m['n'],'passed',m['passed'],'clean',m['clean'],'normal',m['normal'],'both',m['both'],'$',round(m['cost'],5),'unit',round(m['unit'] or 0,5))
 if stage in ('primary','confirmation','wide') and len(d)==96:s['differences']=compare(d)
if 'final' in sys.argv:
 assert len(data)==len(started)==len(results)==len(jobs)
 assert len(set(x['task'] for x in data))==112
 assert all(x['requests']==len(calls[x['run']])+sum(y['run']==x['run'] for y in holds.values()) for x in results.values())
(out/'summary.json').write_text(json.dumps(summary,indent=2)+'\n')
print(len(data),'grades /',len(results),'results /',len(started),'starts. Bound',round(sum(total.values()),5))
