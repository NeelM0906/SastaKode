"""Collect Git changes with a fresh index. Do not use the agent's Git metadata."""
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
 git('add','-A','--','.')
 data=git('diff','--cached','--no-ext-diff','--no-textconv','-U5','HEAD')
 out.write_bytes(data)
 print(len(git('diff','--cached','--name-only','-z','HEAD').split(b'\0'))-1)
