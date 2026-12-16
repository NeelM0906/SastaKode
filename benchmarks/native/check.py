"""Local execution of upstream regression suites in isolated copies. No service credentials."""
from pathlib import Path
import os,sys,re,subprocess as sp,json,tempfile,concurrent.futures as cf,hashlib,signal
os.chdir('.build/native')
root=Path.cwd()
runtime=root.parent/'forge'/'runtime'
py=runtime/'bin/python'
installation=py.resolve().parent.parent
env=dict(PATH='/usr/bin:/bin',HOME='/var/empty',GIT_CONFIG_NOSYSTEM='1',GIT_CONFIG_GLOBAL='/dev/null')
def suite(t,kind,patch=None):
 name=t['task']
 test=Path('private',name+'.test_patch')
 changed=re.findall(r'^\+\+\+ b/(.*)$',test.read_text(),re.M)
 django=name.startswith('django')
 files=[f for f in changed if f.endswith('.py') and ('/test' in f or f.startswith('tests/')) and Path(f).name.startswith('test')]
 if not files:raise ValueError('no test modules')
 ids=json.loads(Path('private',name+'.FAIL_TO_PASS').read_text())
 if django:
  labels=[x[6:-3].replace('/','.') for x in files if x.startswith('tests/')]
  if not labels:raise ValueError('no labels')
  args=['tests/runtests.py','--parallel','1','-v','2',*labels]
  ids=[re.sub(r' \(.*','',i) for i in ids if i.startswith('test')]
 else:
  args=['-m','pytest','-o','addopts=','--disable-warnings','-rA','-vv','--tb=short',*files]
 if not ids:raise ValueError('no test ids')
 with tempfile.TemporaryDirectory() as tmp:
  home=Path(tmp).resolve()
  work=home/'work'
  sp.run(['/bin/cp','-cR',str(root/'sources'/name),str(work)],check=True)
  for diff in [patch,test]:
   if diff and diff.stat().st_size:
    sp.run(['/usr/bin/git','-c','core.hooksPath=/dev/null','apply','--whitespace=nowarn',str(diff.resolve())],cwd=work,env=env,check=True,stderr=sp.PIPE)
  profile=f"""(version 1)
(deny default)
(allow process-fork process-exec sysctl-read mach-lookup file-map-executable) (allow signal (target self))
(allow file-read-metadata {' '.join('(literal "'+str(p)+'")' for p in [*runtime.parents,*installation.parents,*home.parents])})
(allow file-read* (literal "/var") (literal "/private/var/db") (literal "/private/var") (literal "/private") (subpath "/private/var/db/timezone") (subpath "/usr") (subpath "/bin") (subpath "/System") (subpath "/Library/Apple") (literal "/private/var/select/sh") (subpath "/private/etc") (subpath "/dev") (literal "/") (subpath "{runtime}") (subpath "{installation}") (subpath "{home}"))
(allow file-write* (subpath "{home}") (literal "/dev/null"))"""
  proc=sp.Popen(['/usr/bin/sandbox-exec','-p',profile,str(py),*args],env=dict(env,HOME=str(home),TMPDIR=str(home),PYTHONPATH=str(work),PYTHONDONTWRITEBYTECODE='1',PYTHONHASHSEED='0',LANG='en_US.UTF-8',OPENBLAS_NUM_THREADS='1'),cwd=work,stdout=sp.PIPE,stderr=sp.STDOUT,start_new_session=True)
  try:out=proc.communicate(timeout=150)[0].decode(errors='replace')
  finally:
   try:os.killpg(proc.pid,signal.SIGKILL)
   except ProcessLookupError:pass
  Path('validation',kind+'.log').write_text(out)
  if django:
   fail=set(re.findall(r'^(?:ERROR|FAIL): (test\w*)\b',out,re.M))
   passed=set(re.findall(r'^(test\w*) \(.*?\).*?\.\.\. ok\s*$',out,re.M))
  else:
   def names(status):
    a=re.findall('^(?:'+status+r') (\S+\.py::[^\n]+?)(?: - .*|$)',out,re.M)
    return set(a+[i.split('::')[-1] for i in a])
   fail=names('FAILED|ERROR')
   passed=names('PASSED')
  observed=sorted(passed)
  if kind.endswith('-reference'):
   Path('validation',name+'.targets').write_text(json.dumps(observed))
  elif not kind.endswith('-base'):
   expected=set(json.loads(Path('validation',name+'.targets').read_text()))
   if not expected<=passed:
    return dict(code=proc.returncode,ok=False,regressions=len(expected-passed),passCount=len(passed))
  return dict(code=proc.returncode,fail=sorted(set(ids)&fail),passCount=len(passed),targets=len(ids),missing=sorted(set(ids)-passed),ok=proc.returncode==0 and set(ids)<=passed)
def validate(t):
 name=t['task']
 path=Path('validation',name+'.json')
 if not Path('sources',name,'.git/ready').exists() or path.exists():return
 r=dict(eligible=False)
 try:
  r['base']=suite(t,name+'-base')
  if r['base']['fail'] and r['base']['code']==1:
   r['reference']=suite(t,name+'-reference',Path('private',name+'.patch'))
   r['eligible']=r['reference']['ok']
 except Exception as e:r['error']=str(e)[:300]
 path.write_text(json.dumps(r))
 print(name,r['eligible'],str(r.get('error',''))[:80],flush=True)
def grade(job):
 out=Path('grades',job['pair']+'-'+job['agent']+'.json')
 if out.exists():return
 result={'ok':False}
 try:
  path=Path('diffs',job['filename'])
  assert hashlib.sha256(path.read_bytes()).hexdigest()==job['sha']
  if job['bytes']:result=suite(job,out.stem,path)
  else:result['error']='no change'
 except Exception as e:result['error']=str(e)[:300]
 out.write_text(json.dumps(result))
 print(out.stem,result['ok'],flush=True)
if __name__=='__main__':
 with cf.ThreadPoolExecutor(int(os.environ.get('WORKERS','4'))) as pool:
  if 'grade' in sys.argv:list(pool.map(grade,[r for r in map(json.loads,open('ledger.jsonl')) if r['kind']=='result' and not r['task'].startswith('engine')]))
  else:list(pool.map(validate,sorted(json.load(open('pool.json')),key=lambda t:t['rank'])))
