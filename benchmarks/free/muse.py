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
adapt('confirm-isolated.mjs','muse-isolated.mjs',[("'confirmed'","'muse'")])
adapt('confirm.mjs','muse.mjs',[('./confirm-isolated.mjs','./muse-isolated.mjs'),
 ("['dev','confirm','additional']","['muse']"),('--paid required','--free required'),('length:12','length:4')])
adapt('schedule.mjs','muse-schedule.mjs',[("['dev','confirm','additional']","['muse']"),("[10,4]","[14,2]"),("root+'probe2.json'","here+'recheck.json'")])
