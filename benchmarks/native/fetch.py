import os,subprocess,tarfile,concurrent.futures as cf,json,sys
from pathlib import Path
os.chdir('.build/native')
limits=dict(zip(['django','sympy','sphinx-doc','pydata'],map(int,sys.argv[1:])))
env=dict(PATH='/usr/bin:/bin',HOME='/var/empty',GIT_CONFIG_NOSYSTEM='1',GIT_CONFIG_GLOBAL='/dev/null')
def pull(t):
 name=t['task']
 d=Path('sources',name)
 f=Path('tar',name+'.tgz')
 try:
  if (d/'.git/ready').exists():return
  if not f.exists():
   subprocess.run(['curl','-fsSL','--max-time','180','--retry','2','https://codeload.github.com/'+t['repo']+'/tar.gz/'+t['sha'],'-o',str(f)+'.part'],check=True)
   Path(str(f)+'.part').rename(f)
  if d.exists():raise ValueError('partial, review')
  with tarfile.open(f) as tf:
   assert tf.pax_headers.get('comment')==t['sha']
   for m in tf:
    if not (m.isdir() or m.isfile()) or '/' not in m.name:continue
    m.name=m.name.split('/',1)[1]
    if m.name:tf.extract(m,d,filter='data')
  def git(*args):return subprocess.check_output(['git','-c','core.hooksPath=/dev/null','-c','gc.auto=0','-c','user.name=Benchmark','-c','user.email=benchmark@example.invalid',*args],cwd=d,env=env)
  git('init','--template=','-q')
  git('add','-f','--','.')
  git('commit','-qm','Source snapshot '+t['sha'])
  git('repack','-a','-d','--window=0')
  (d/'.git/ready').write_bytes(git('rev-parse','HEAD^{tree}'))
  print(name,'ready',flush=True)
 except Exception as e:print(name,str(e)[:160],flush=True)
with cf.ThreadPoolExecutor(4) as pool:
 list(pool.map(pull,sorted([t for t in json.load(open('pool.json')) if t['rank']<limits[t['repo'].split('/')[0]]],key=lambda t:t['rank'])))
