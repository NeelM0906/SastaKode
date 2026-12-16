"""Run from repo root with .build/issues/venv/bin/python. Never copy private to agents."""
from pathlib import Path
import json,hashlib,os,re
import pyarrow.parquet as pq
os.chdir('.build/issues')
for d in ('sources','private','tar','validation','diffs','grades'):
 Path(d).mkdir(exist_ok=True)
data=pq.read_table('test.parquet').to_pylist()
assert len(data)==500
pool=[]
for repo in ['django/django','sympy/sympy','sphinx-doc/sphinx']:
 rows=[x for x in data if x['repo']==repo and tuple(map(int,x['version'].split('.'))) >= {'django/django':(3,2),'sympy/sympy':(1,4),'sphinx-doc/sphinx':(3,0)}[repo]]
 rows.sort(key=lambda x:hashlib.sha256(('sastakode-issue-v1/'+x['instance_id']).encode()).digest())
 for rank,r in enumerate(rows):
  name=r['instance_id']
  assert re.fullmatch('[a-z0-9_-]+',name) and re.fullmatch('[a-f0-9]{40}',r['base_commit'])
  info=dict(task=name,rank=rank,repo=repo,sha=r['base_commit'],version=r['version'])
  pool.append(info)
  for k in ['patch','test_patch','problem_statement','FAIL_TO_PASS','PASS_TO_PASS']:
   Path('private',name+'.'+k).write_text(r[k])
Path('pool.json').write_text(json.dumps(pool,indent=1))
