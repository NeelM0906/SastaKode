import {invoke} from './offline.mjs';
import {mkdtempSync,realpathSync,rmSync,appendFileSync,readFileSync,existsSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
const dir=resolve('.build/real');
const log=join(dir,'validation.jsonl');
const old=existsSync(log)?readFileSync(log,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse):[];
const rust=realpathSync(process.env.HOME+'/.rustup/toolchains/stable-aarch64-apple-darwin/bin/cargo');
const checks={
 'datadog-lambda-python':[['runtime/bin/python','-m','pytest','-vv'],['runtime/bin/python','-m','flake8','datadog_lambda/']],
 'helix-db-cli-update':[[rust,'fmt','--all','--','--check','--quiet']],
 'helix-db-cli-update-blocking':[[rust,'fmt','--all','--','--check','--quiet']],
};
async function check(task,id,patch) {
 if(old.some(c=>c.task===task&&c.id===id))return;
 const root=realpathSync(mkdtempSync(join(tmpdir(),'sasta-validation-')));
 try{
 const work=join(root,'work');
 execFileSync('/bin/cp',['-cR',join(dir,'sources',task),work]);
 const results=[];
 if(patch){
 const data=readFileSync(patch);
 writeFileSync(join(root,'patch.diff'),data);
 const x=await invoke(root,'/Applications/Xcode.app/Contents/Developer/usr/bin/git',['-c','core.hooksPath=/dev/null','apply','--whitespace=nowarn','../patch.diff'],null,{GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null'},20000);
 if(x.code!==0){console.log('apply failed',task,id,x.error.slice(-240));return}
 }
 for(const [cmd,...args] of checks[task]){
 const x=await invoke(root,resolve(dir,cmd),args,null,{DD_TRACE_ENABLED:'false',DD_INSTRUMENTATION_TELEMETRY_ENABLED:'false',CARGO_HOME:root},120000);
 const body=(x.output+'\n'+x.error);
 writeFileSync(join(dir,'checks',task+'-'+id+'-'+results.length+'.log'),body);
 results.push({code:x.code,timeout:x.expired,pass:Number(body.match(/(\d+) passed/)?.[1]||0)});
 }
 const item={task,id,results};
 appendFileSync(log,JSON.stringify(item)+'\n');old.push(item);console.log(task,id.slice(0,12),JSON.stringify(results));
 }finally{rmSync(root,{recursive:true,force:true})}
}
for(const task of Object.keys(checks)){
 await check(task,'base');
 await check(task,'upstream',join(dir,'references',task+'.diff'));
}
if(process.argv.includes('--patches')){
 const records=readFileSync(join(dir,'ledger.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
 for(const r of records.filter(r=>r.kind==='result'&&r.bytes>0&&checks[r.task]))await check(r.task,r.sha,join(dir,'diffs',r.filename));
}
