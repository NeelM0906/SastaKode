"""Issue-level paired comparisons from the exported audit. No paid calls."""
import csv,json,random,math
from collections import defaultdict,Counter
from pathlib import Path
from statistics import mean,median
folder=Path(__file__).parent
def read():
 rows=[]
 with (folder/'episodes.csv').open() as f:
  for row in csv.DictReader(f):
   for k in ['passed','clean','normal','timeout']:row[k]=row[k]=='True'
   for k in ['input','output','cached','wall','calls']:row[k]=int(row[k] or 0)
   row['max']=float(row['cost'])+float(row['reserved'])
   rows.append(row)
 return rows
def exchange(diffs):
 # Exact two-sided paired randomization. Flip whole issues, preserving repeats.
 counts=Counter({0:1})
 for n in diffs:
  next=Counter()
  for s,c in counts.items():
   next[s+n]+=c
   next[s-n]+=c
  counts=next
 return sum(c for s,c in counts.items() if abs(s)>=abs(sum(diffs)))/sum(counts.values())
def measures(a):
 spend=sum(r['max'] for r in a)
 clean=sum(r['clean'] for r in a)
 return dict(attempts=len(a),quality=sum(r['passed'] for r in a),clean=clean,normal=sum(r['normal'] for r in a),
   averageCalls=mean(r['calls'] for r in a),medianSeconds=median(r['wall']/1000 for r in a),
   p90Seconds=sorted(r['wall']/1000 for r in a)[math.ceil(.9*len(a))-1],
   spendUpper=spend,priced=sum(float(r['cost']) for r in a),
   costPerClean=spend/clean if clean else None,costPerAttempt=spend/len(a),
   inputTokens=sum(r['input'] for r in a),outputTokens=sum(r['output'] for r in a),
   cacheShare=sum(r['cached'] for r in a)/(sum(r['input'] for r in a) or 1))
def compare(a):
 agents=['sastakode','opencode']
 groups={x:defaultdict(list) for x in agents}
 for r in a:groups[r['agent']][r['task']].append(r)
 ids=sorted(groups[agents[0]])
 assert set(ids)==set(groups[agents[1]]) and all(len(rs)==2 for d in groups.values() for rs in d.values())
 def values(rows):
  return [sum(r['passed'] for r in rows),sum(r['normal'] for r in rows),int(all(r['clean'] for r in rows)),sum(r['clean'] for r in rows),sum(r['max'] for r in rows)]
 vectors=[[values(groups[x][t]) for t in ids] for x in agents]
 result={}
 for ag,vector in zip(agents,vectors):
  select=[r for r in a if r['agent']==ag]
  result[ag]=dict(measures(select),both=sum(v[2] for v in vector),
      byModel={k:measures([r for r in select if r['alias']==k]) for k in sorted({r['alias'] for r in select})},
      byProvider={k:measures([r for r in select if r['provider']==k]) for k in ['Vercel','OpenRouter']},
      per100People={str(n):round(mean(r['max'] for r in select)*100*n,2) for n in [50,200,500]})
 n=len(ids)
 differences=[[x-y for x,y in zip(l,r)] for l,r in zip(*vectors)]
 rng=random.Random(171982)
 def delta(index):
  s,o=[[sum(v[i][k] for i in index) for k in range(5)] for v in vectors]
  return [(s[k]-o[k])/(n if k==2 else 2*n) for k in range(5)]+[s[4]/s[3]-o[4]/o[3] if min(s[3],o[3]) else None]
 samples=list(zip(*(delta(rng.choices(range(n),k=n)) for _ in range(10000))))
 comp=result['difference']={}
 for k,(key,point,sample) in enumerate(zip(['quality','normal','both','clean','costPerAttempt','costPerClean'],delta(range(n)),samples)):
  entry=comp[key]=dict(estimate=point)
  if None not in sample:
   series=sorted(sample)
   entry.update(lo=series[250],hi=series[9749])
  if k<5:
   ds=[d[k] for d in differences]
   entry.update(higher=sum(v>0 for v in ds),lower=sum(v<0 for v in ds),ties=ds.count(0))
   if k!=4:entry.update(twoSidedP=exchange(ds))
 return result
rows=read()
idx=[x for x in rows if x['stage']=='recovery']
out={}
for stages in [('primary',),('confirmation',),('primary','confirmation'),('wide',)]:
 select=[x for x in rows if x['stage'] in stages]
 if len(select)!=96*len(stages):continue
 out['+'.join(stages)]=compare(select)
if len(idx)==192:
 for competitor in ['opencode','previous']:
  filtered=[dict(x,agent='sastakode' if x['agent']=='sastakode' else 'opencode') for x in idx if x['agent'] in ('sastakode',competitor)]
  comp=compare(filtered)
  if competitor=='previous':comp['previous']=comp.pop('opencode')
  out['recovery-'+competitor]=comp
(folder/'comparison.json').write_text(json.dumps(out,indent=2)+'\n')
for key,result in out.items():
 print(key, {k:round(v['estimate'],5) if v['estimate']!=None else None for k,v in result['difference'].items()})
