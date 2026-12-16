from pathlib import Path
import json,random,hashlib
root=Path('.build/native')
here=Path('benchmarks/native')
pool=json.loads((root/'pool.json').read_text())
byrepo={'sympy':[],'django':[]}
for row in pool:
    valid=json.loads((root/'validation'/(row['task']+'.json')).read_text())
    row['eligible']=valid['eligible']
    if row['eligible']: byrepo[row['repo'].split('/')[0]].append(row)
jobs=[]
randomizer=random.Random(20261216)
for alias,model,context,n in [('flint','recursive/flint-v1.1:free',262144,1),('flash','deepseek/deepseek-v4.1-flash-1214',1000000,4)]:
    first=randomizer.randrange(2)
    for i,t in enumerate([rows[k] for k in range(n) for rows in byrepo.values()]):
        task=t['task']
        prompt='Please resolve the following issue in this checkout. Implement the fix and check for regressions. Use the existing local environment. Network access is unavailable. Python 3.11 and dependencies are provisioned, with the checkout on the Python path. Run focused checks with '+('python tests/runtests.py --parallel 1 <label>.' if task.startswith('django') else 'python -m pytest <path>.')+'\n\n'+(root/'private'/(task+'.problem_statement')).read_text()
        for agent in (['opencode','sastakode'] if (first+i)%2 else ['sastakode','opencode']):
            jobs.append(dict(task=task,commit=t['sha'],modelId=model,alias=alias,context=context,agent=agent,pair=task+'-'+alias,prompt=prompt))
assert not (root/'ledger.jsonl').exists()
(root/'jobs.json').write_text(json.dumps(jobs))
for job in jobs: job['promptSha256']=hashlib.sha256(job.pop('prompt').encode()).hexdigest()
(here/'assignments.json').write_text(json.dumps(jobs,indent=2)+'\n')
(here/'sampling.json').write_text(json.dumps(pool,indent=2)+'\n')
print(len(jobs),jobs[0]['agent'])
