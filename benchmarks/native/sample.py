from pathlib import Path
import json,re,shutil
root=Path('.build/native')
old=json.loads(Path('benchmarks/range/sampling.json').read_text())
old+=json.loads(Path('benchmarks/free/sampling.json').read_text())
blocked={r['sha'] for r in old}
prior={r['task'] for r in old}
pool=[]
for row in json.loads(Path('.build/range/pool.json').read_text()):
 if row['task'] in prior or row['sha'] in blocked:continue
 name=row['task']
 assert re.fullmatch('[a-z0-9_-]+',name)
 issue=Path('.build/forge/private',name+'.problem_statement').read_text()
 if re.search(r'CVE-|exploit|malware|ransomware|weapon|vulnerab|injection|remote code execution|csrf|XSS|security|attack|unsafe|unsafe_load|password',issue,re.I):continue
 blocked.add(row['sha'])
 pool.append(row)
 (root/'private').mkdir(exist_ok=True)
 for f in Path('.build/forge/private').glob(name+'.*'):shutil.copy(f,root/'private'/f.name)
 if len(pool)==16:break
(root/'pool.json').write_text(json.dumps(pool,indent=2))
print([r['task'] for r in pool])
