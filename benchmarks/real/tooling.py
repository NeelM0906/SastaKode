from pathlib import Path
import json
d=Path('benchmarks/real')
s=(d/'offline.mjs').read_text()+'export async function attempt'+(d/'isolated.mjs').read_text().split('export async function attempt')[1]
s=s.replace('mkdirSync(join(engine, \'bin\'));',"""mkdirSync(join(engine, 'bin'));
cpSync(join(folder,'aux/node_modules/@oven/bun-darwin-aarch64/bin/bun'),join(engine,'bin','bun'));
writeFileSync(join(engine,'bin','git'), '#!/bin/sh\\nexport GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null\\nexec /Applications/Xcode.app/Contents/Developer/usr/bin/git "$@"\\n',{mode:0o755});
writeFileSync(join(engine,'bin','npm'), '#!/bin/sh\\nexec /opt/homebrew/bin/node /opt/homebrew/lib/node_modules/npm/bin/npm-cli.js "$@"\\n',{mode:0o755});""")
s=s.replace('(subpath "/Applications/Xcode.app/Contents/Developer/usr")','(subpath "/opt/homebrew/lib/node_modules/npm") (literal "/opt/homebrew/lib") (literal "/opt/homebrew/lib/node_modules") (subpath "/Applications/Xcode.app/Contents/Developer/usr")')
s=s.replace("  const baseURL =", """  if(row.task.startsWith('sentry-'))(await import('node:fs')).symlinkSync(join(folder,'deps',row.task,'node_modules'),join(work,'node_modules'));
  const baseURL =""")
s=s.replace("    const filename=row.pair", """    if(row.task.startsWith('sentry-')){
      const link=join(work,'node_modules');
      if(existsSync(link)&&lstatSync(link).isSymbolicLink())(await import('node:fs')).unlinkSync(link);
    }
    const filename=row.pair""")
(d/'restored.mjs').write_text(s)
(d/'probe.mjs').write_text((d/'environment.mjs').read_text().replace('isolated.mjs','restored.mjs').replace('environment.json','restored.json'))
s=(d/'run.mjs').read_text().replace('./isolated.mjs','./restored.mjs').replace("const list=schedule;", """if(records.filter(r=>r.kind==='result'&&r.stage!=='environment').length!==504)throw Error('Incomplete primary study');
const list=schedule.filter(r=>r.stage==='current'&&r.alias==='flash'&&r.agent!=='control'&&r.repeat===1)
 .map(r=>({...r,stage:'environment',pair:'env-'+r.pair}));
if(list.length!==28)throw Error('Environment schedule mismatch');""")
(d/'sensitivity.mjs').write_text(s)
