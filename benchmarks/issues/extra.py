"""Continue sampling unused Verified issues, including older Python releases."""
import pyarrow.parquet as pq,os,hashlib,json,re
from pathlib import Path
os.chdir('.build/issues')
existing=json.load(open('pool.json'))
eligible=set(t['task'] for t in json.load(open('../../benchmarks/issues/wide-sampling.json')))
rows=pq.read_table('test.parquet').to_pylist()
tasks=[]
for repo in ['django/django','sympy/sympy']:
 selected=sorted([r for r in rows if r['repo']==repo and r['instance_id'] not in eligible],key=lambda r:hashlib.sha256(('sastakode-recovery-v1/'+r['instance_id']).encode()).digest())
 for rank,r in enumerate(selected):
  name=r['instance_id']
  assert re.fullmatch('[a-z0-9_-]+',name) and re.fullmatch('[a-f0-9]{40}',r['base_commit'])
  tasks.append(dict(task=name,rank=rank,repo=repo,sha=r['base_commit'],version=r['version']))
  for k in ['patch','test_patch','problem_statement','FAIL_TO_PASS','PASS_TO_PASS']:
   path=Path('private',name+'.'+k)
   if path.exists():assert path.read_text()==r[k] or path.read_bytes()==r[k].encode()
   else:path.write_text(r[k])
Path('extra-pool.json').write_text(json.dumps(tasks))
print(len(tasks))
