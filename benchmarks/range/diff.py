"""Collect a production-only patch against a trusted base and index."""
from pathlib import Path
import os,sys,subprocess,tempfile
work,base,out=map(lambda s: Path(s).absolute(),sys.argv[1:])
if work.is_symlink() or not work.is_dir():raise ValueError('missing workspace')
with tempfile.TemporaryDirectory() as temp:
 env=dict(PATH='/usr/bin:/bin',HOME='/var/empty',GIT_CONFIG_NOSYSTEM='1',GIT_CONFIG_GLOBAL='/dev/null',
  GIT_INDEX_FILE=temp+'/index',GIT_OBJECT_DIRECTORY=temp,GIT_ALTERNATE_OBJECT_DIRECTORIES=str(base/'.git/objects'))
 def git(*args):
  return subprocess.check_output(['/usr/bin/git','--git-dir='+str(base/'.git'),'--work-tree='+str(work),'-c','core.hooksPath=/dev/null','-c','core.fsmonitor=false',*args],env=env,cwd=work)
 git('read-tree','HEAD')
 pkg='src' if base.name.startswith('engine') else base.name.split('__')[1].split('-')[0]
 if (work/pkg).is_symlink():raise ValueError('package replaced')
 if base.name.startswith('engine'):git('add','-A','--','src','test')
 else:git('add','-A','--',pkg,':(exclude)**/tests/**',':(exclude)**/test_*.py',':(exclude)**/conftest.py',':(exclude)**/__pycache__/**')
 data=git('diff','--cached','--no-ext-diff','--no-textconv','-U5','HEAD')
 out.write_bytes(data)
 print(len(git('diff','--cached','--name-only','-z','HEAD').split(b'\0'))-1)
