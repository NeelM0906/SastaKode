// No model or scoring calls. Exercise production shell dispatch, offline, in
// clean copies of the real repository with the same command for both engines.
import {invoke} from './isolated.mjs';
import {mkdtempSync,realpathSync,cpSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
const command='cargo check --locked -p helix-cli';
async function check(engine,rep) {
  const root=realpathSync(mkdtempSync(join(tmpdir(),'sasta-cargo-')));
  try{
    cpSync('.build/real/sources/helix-db-cli-update-blocking',join(root,'work'),{recursive:true});
    cpSync('.build/real/'+engine,join(root,'src'),{recursive:true});
    cpSync('node_modules/diff',join(root,'node_modules/diff'),{recursive:true});
    cpSync('package.json',join(root,'package.json'));
    writeFileSync(join(root,'probe.mjs'),`import {execute} from './src/tools.js';
      const result=await execute({root:process.cwd(),signal:AbortSignal.timeout(68000),approve:async()=>true},
        {function:{name:'shell',arguments:JSON.stringify({command:process.argv[2]})}});
      console.log(result);`);
    const now=Date.now();
    const x=await invoke(root,process.execPath,['../probe.mjs',command],null,{},75000);
    const log=x.output+x.error;
    const data={engine,rep,ms:Date.now()-now,exit:x.code,expired:x.expired,result:log.split('\n')[0],offline:/offline mode|offline flag|offline \(/i.test(log),retry:/network error|failed to resolve|Could not resolve/i.test(log)};
    writeFileSync('.build/real/cargo-'+engine.replace('/','-')+'-'+rep+'.log',log);
    console.log(JSON.stringify(data));
    return data;
  }finally{rmSync(root,{recursive:true,force:true})}
}
const rows=[];
for(let i=1;i<=3;i++)rows.push(...await Promise.all(['control','offline-fix/src'].map(e=>check(e,i))));
writeFileSync('benchmarks/real/cargo.json',JSON.stringify({command,rows},null,2)+'\n');
