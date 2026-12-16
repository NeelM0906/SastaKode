"""Create local one-commit baselines without remotes or any upstream solution."""
import subprocess, os,json
from pathlib import Path
env=dict(PATH='/usr/bin:/bin',HOME='/var/empty',GIT_CONFIG_NOSYSTEM='1',GIT_CONFIG_GLOBAL='/dev/null')
for t in json.load(open('tasks.json'))+json.load(open('extra.json')):
 d=Path('sources',t['id'])
 def git(*args):return subprocess.check_output(['git','-c','core.hooksPath=/dev/null','-c','gc.auto=0','-c','user.name=Benchmark','-c','user.email=benchmark@example.invalid',*args],cwd=d,env=env)
 if not (d/'.git').exists():
  git('init','--template=','-q')
  git('add','-f','--','.')
  git('commit','-qm','Source snapshot '+t['source']['from'])
  git('repack','-a','-d','--window=0')
 git('apply','--check','../../references/'+t['id']+'.diff')
 print(t['id'],git('rev-parse','HEAD^{tree}').decode().strip(),flush=True)
