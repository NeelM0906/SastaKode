"""Inference-only exposure for a beta. Uses receipts for current upstream tasks only."""
import csv,random,json,statistics
from pathlib import Path
folder=Path(__file__).parent
with (folder/'episodes.csv').open() as f:
    current=[r for r in csv.DictReader(f) if r['stage']=='current']
sample={}
for agent in ('sastakode','opencode','control'):
    sample[agent]=[r for r in current if r['agent']==agent]
def demand(data,n):
    costs=[float(r['usd']) for r in data]
    return round(n*statistics.mean(costs),3)
summary={}
for agent,rows in sample.items():
    plan={'episodes':len(rows),'per100Attempts':demand(rows,100),
          'per100AttemptsByModel':{m:demand([r for r in rows if r['model']==m],100)
                                   for m in sorted({r['model'] for r in rows})}}
    by_task={}
    for r in rows:by_task.setdefault(r['task'],[]).append(float(r['usd']))
    plan['per100AttemptsByTask']={task:round(sum(x)*100/len(x),3) for task,x in by_task.items()}
    plan['cohorts']={}
    for n in [50,200,500]:
        # Pick the same task and model mix as the study. No synthetic model calls,
        # assumed cache savings, trial revenue, self-selection or retry discount.
        rng=random.Random(20261215+n)
        costs=[float(r['usd']) for r in rows]
        per_person=[sum(rng.choices(costs,k=n)) for _ in range(5000)]
        plan['cohorts'][n]=dict(
          meanPerPerson=round(demand(rows,n),3),
          mean100People=round(demand(rows,n*100),2),
          upper100People=round(n*100*statistics.mean(float(r['usd'])+float(r['unresolved_max']) for r in rows),2),
          personP90=round(sorted(per_person)[4500],3),
          pctOverFive=round(100*sum(cost>5 for cost in per_person)/len(per_person),1))
    summary[agent]=plan
(folder/'pilot.json').write_text(json.dumps(summary,indent=2)+'\n')
