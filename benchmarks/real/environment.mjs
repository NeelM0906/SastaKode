import {invoke} from './isolated.mjs';
import {mkdtempSync,realpathSync,cpSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
const root=realpathSync(mkdtempSync(join(tmpdir(),'sasta-env-')));
const results={};
try {
  cpSync('.build/real/sources/datadog-lambda-python',join(root,'work'),{recursive:true});
  for (const name of ['git status --short','rg --version','pytest --version','python3 --version','node --version','cargo --version','rustfmt --version','bun --version','npm --version']){
    const proc=await invoke(root,'/bin/sh',['-c',name],null,{},15000);
    results[name]={code:proc.code,timeout:proc.expired};
    console.log(name,proc.code,[proc.output,proc.error].join('').trim().slice(0,90));
  }
  writeFileSync('benchmarks/real/environment.json',JSON.stringify(results,null,2)+'\n');
} finally {rmSync(root,{recursive:true,force:true})}
