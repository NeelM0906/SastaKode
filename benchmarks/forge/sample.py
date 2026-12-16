"""Select issues without exposing solutions. Run with .build/issues/venv/bin/python."""
import os,re,json,hashlib
from pathlib import Path
import pyarrow.parquet as p
os.chdir('.build/forge')
a=p.read_table('test.parquet').to_pylist()
v=p.read_table('../issues/test.parquet').to_pylist()
assert len(a)==2294 and len(v)==500
blocked={r['instance_id'] for r in v}|{r['task'] for r in json.load(open('../../benchmarks/issues/snapshots.json'))}
commits={r['base_commit'] for r in v}
pool=[]
for repo,minimum in [('django/django',(3,2)),('sympy/sympy',(1,4)),('sphinx-doc/sphinx',(4,1)),('pydata/xarray',(2022,3))]:
 rows=[x for x in a if x['repo']==repo and x['instance_id'] not in blocked and x['base_commit'] not in commits and tuple(map(int,x['version'].split('.')))>=minimum]
 rows.sort(key=lambda x:hashlib.sha256(('sastakode-forge-01/'+x['instance_id']).encode()).digest())
 print(repo,len(rows))
 for rank,r in enumerate(rows):
  name=r['instance_id']
  assert re.fullmatch('[a-z0-9_-]+',name) and re.fullmatch('[a-f0-9]{40}',r['base_commit'])
  pool.append(dict(task=name,rank=rank,repo=repo,sha=r['base_commit'],version=r['version']))
  for k in ['patch','test_patch','problem_statement','FAIL_TO_PASS','PASS_TO_PASS']:
   Path('private',name+'.'+k).write_text(r[k])
Path('pool.json').write_text(json.dumps(sorted(pool,key=lambda r:r['rank']),indent=1))
