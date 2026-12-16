"""Offline only. Check real upstream changes through both the collector and grader."""
import json, subprocess, tempfile, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
here = Path(__file__).resolve().parent
import check  # enters the local .build/native data directory
root = Path.cwd()

def run(task):
    env = check.env
    original = root / 'sources' / task
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp).resolve() / 'work'
        diff = work.parent / 'collected.diff'
        subprocess.run(['/bin/cp','-cR',original,work],check=True)
        subprocess.run(['/usr/bin/git','-c','core.hooksPath=/dev/null','apply',
                        '--whitespace=nowarn',root/'private'/(task+'.patch')],cwd=work,env=env,check=True)
        subprocess.run([sys.executable,here.parent/'free'/'diff.py',work,original,diff],env=env,check=True,stdout=subprocess.PIPE)
        row = {'task':task}
        base = check.suite(row,'audit-'+task+'-base')
        fixed = check.suite(row,'audit-'+task+'-collected',diff)
        result = dict(task=task,base_fails=bool(base['fail']) and base['code']==1,
                      patch_bytes=diff.stat().st_size,passes=fixed['ok'])
        print(result,flush=True)
        return result

issues = sorted({r['task'] for r in json.loads((here/'assignments.json').read_text())})
with ThreadPoolExecutor(max_workers=1) as pool:
    results=list(pool.map(run,issues))
(here/'audit-controls.json').write_text(json.dumps(results,indent=2)+'\n')
assert len(results)==len(issues) and all(r['base_fails'] and r['patch_bytes'] and r['passes'] for r in results)
