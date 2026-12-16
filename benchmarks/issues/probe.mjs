import {invoke} from './isolated.mjs';
import {mkdtempSync,realpathSync,rmSync,mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
const root=realpathSync(mkdtempSync(join(tmpdir(),'sasta-probe-')));
try {
  mkdirSync(join(root,'work'));
  for(const cmd of ['git --version','rg --version','python -c "import pytest, asgiref, zoneinfo, os; print(os.stat(\'/usr/share/zoneinfo\').st_mode)"','pytest --version','test ! -r "'+resolve('.build/issues/test.parquet')+'"']){
    const proc=await invoke(root,'/bin/sh',['-c',cmd],null,{},15000);
    console.log(cmd,proc.code,(proc.output+proc.error).trim().slice(-170));
    if(proc.code!==0)process.exitCode=1;
  }
}finally{rmSync(root,{recursive:true,force:true})}
