"""Run inside .build/real after extracting the pinned opencode-bench archive to upstream."""
import json,subprocess,concurrent.futures,pathlib,tarfile
from pathlib import Path
import hashlib
base=Path('upstream/src/tasks')
def load(f):
 return json.loads(subprocess.check_output(['ruby','-ryaml','-rjson','-e','puts JSON.generate(YAML.safe_load(STDIN.read,[Time]))'],input=f.read_bytes()))
tasks=[]
for f in sorted(base.glob('*/definition.yml')):
 t=load(f)
 t.update(id=f.parent.name,turns=load(f.parent/'prompt.yml')['prompts'])
 tasks.append(t)
Path('tasks.json').write_text(json.dumps(tasks,indent=2,ensure_ascii=False)+'\n')
def pull(t):
 id=t['id']
 f=f'archives/{id}.tgz'
 url='https://codeload.github.com/'+t['source']['repo']+'/tar.gz/'+t['source']['from']
 if not Path(f).exists():
  subprocess.run(['curl','-fsSL','--max-time','200','--retry','2',url,'-o',f+'.part'],check=True)
  Path(f+'.part').rename(f)
 with tarfile.open(f) as tf:
  assert tf.pax_headers.get('comment')==t['source']['from'],tf.pax_headers
  for m in tf:
   if not (m.isdir() or m.isfile()):continue
   if '/' not in m.name:continue
   m.name=m.name.split('/',1)[1];tf.extract(m,'sources/'+id,filter='data')
 print(id,pathlib.Path(f).stat().st_size,flush=True)
with concurrent.futures.ThreadPoolExecutor(3) as pool:
 list(pool.map(pull,[t for t in tasks if not Path('sources',t['id']).is_dir()]))
# Historical production commits are replayed individually from their predecessor.
history=Path('historic')
extra=[]
for item in load(history/'dataset.yaml'):
 if item['repo'].split('/')[-1] not in ('algorithm-visualizer','course-fizzi-next'): continue
 prev=item['from']
 for i,p in enumerate(load(history/item['prompts'])['prompts']):
  if 'course-fizzi' in item['repo'] and i<3:
   prev=['42d06c7b458da6adc0ccade4631033d954a78630','15037446358508e153e765da49f8f5defa7fbbf6','fad135f959e66497da7264b39e3b12f80fbd46fd'][i]
  extra.append(dict(id='archive-'+item['repo'].split('/')[-1]+'-'+str(i+1),
    source=dict(repo=item['repo'],**{'from':prev,'to':p['commit']}),turns=[p],
    metrics=[dict(name=k,**v) for k,v in item['scores'].items()]))
  prev=p['commit']
 assert prev==item['to']
Path('extra.json').write_text(json.dumps(extra,indent=2,ensure_ascii=False)+'\n')
def archive(t):
 if not Path('sources',t['id']).is_dir():pull(t)
 name=t['id']
 if Path(name+'.diff').is_file(): return
 s=t['source']
 url='https://github.com/'+s['repo']+'/commit/'+s['to']+'.diff'
 subprocess.run(['curl','-fsSL','--retry','2',url,'-o',name+'.diff'],check=True)
with concurrent.futures.ThreadPoolExecutor(3) as pool:
 list(pool.map(archive,extra))
