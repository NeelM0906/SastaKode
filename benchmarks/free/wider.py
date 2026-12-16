"""Generate the independent wider run from the frozen confirmation runner."""
from pathlib import Path
import difflib
here=Path('benchmarks/free')
base=Path('.build/free')
def adapt(name,target,changes):
 s=(here/name).read_text()
 for a,b in changes:
  assert a in s,a
  s=s.replace(a,b)
 with (base/target).open('x') as f:f.write(s)
adapt('confirm-agent.mjs','additional-agent.mjs',[('1198000','1498000')])
adapt('confirm-isolated.mjs','additional-isolated.mjs',[
 ('1200000','1500000'),("'confirmed'","'additional'"),('benchmarks/free/confirm-agent.mjs','.build/free/additional-agent.mjs')])
adapt('confirm.mjs','additional.mjs',[('./confirm-isolated.mjs','./additional-isolated.mjs'),
 ("['dev','confirm','additional']","['additional']"),('--paid required','--free required'),
 ('task.requests.length >= 24','task.requests.length >= 40'),('length:12','length:8')])
adapt('schedule.mjs','additional-schedule.mjs',[('24 inference requests','40 inference requests')])
