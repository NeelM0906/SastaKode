// Run the test hunks from actual production commits on fresh snapshots.
// Never carry across a model's tests or its test configuration.
import {invoke} from './offline.mjs';
import {mkdtempSync,realpathSync,symlinkSync,appendFileSync,readFileSync,existsSync,writeFileSync,mkdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {rm} from 'node:fs/promises';
const exec=promisify(execFile);
const dir=resolve('.build/real');
const logs=join(dir,'acceptance');
mkdirSync(logs,{recursive:true});
const journal=join(logs,'results.jsonl');
const tasks=['datadog-lambda-python','sentry-product-trial-banner','sentry-uptime-detector'];
const git='/Applications/Xcode.app/Contents/Developer/usr/bin/git';
const env={GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',DD_TRACE_ENABLED:'false',DD_INSTRUMENTATION_TELEMETRY_ENABLED:'false',NODE_ENV:'test',TZ:'America/New_York',SENTRY_DSN:'',PUBLIC_URL:''};
const old=existsSync(journal)?readFileSync(journal,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse):[];
function split(patch,py){
 const hunks=patch.split(/(?=^diff --git )/m).filter(Boolean);
 const parts={production:[],tests:[],paths:[]};
 for(const h of hunks){
  const file=h.split('\n')[0].split(' b/').at(-1);
  if(py?file.startsWith('tests/'):file.endsWith('.spec.tsx')||file.endsWith('.test.tsx')){
    parts.tests.push(h); parts.paths.push(file);
  }else if(py?file.startsWith('datadog_lambda/'):file.startsWith('static/'))parts.production.push(h);
 }
 return parts;
}
async function verify(task,id,diff){
 if(old.some(x=>x.task===task&&x.id===id))return;
 const root=realpathSync(mkdtempSync(join(tmpdir(),'sasta-accept-')));
 const work=join(root,'work');
 const py=task===tasks[0];
 const actual=split(readFileSync(join(dir,'references',task+'.diff'),'utf8'),py);
 const record={task,id};
 try{
 await exec('/bin/cp',['-cR',join(dir,'sources',task),work]);
 const patch=split(diff,py).production.join('')+actual.tests.join('');
 if(!actual.tests.length)throw Error('Missing upstream tests');
 writeFileSync(join(root,'overlay.diff'),patch);
 const apply=await invoke(root,git,['apply','--whitespace=nowarn','../overlay.diff'],null,env,30000);
 if(apply.code!==0)throw Error(apply.error.slice(-260));
 let run;
 if(py)run=await invoke(root,join(dir,'runtime/bin/python'),['-m','pytest','-q',...actual.paths,'-k','batch_item_failures'],null,env,90000);
 else{
  const deps=join(dir,'deps',task,'node_modules');
  symlinkSync(deps,join(work,'node_modules'));
  run=await invoke(root,join(dir,'deps/node-v22.16.0-darwin-arm64/bin/node'),['--experimental-transform-types','scripts/test.js','--runInBand','--ci','--runTestsByPath',...actual.paths],null,env,180000);
 }
 const output=run.output+'\n'+run.error;
 writeFileSync(join(logs,task+'-'+id+'.txt'),output);
 const total=py?Number(output.match(/(\d+) passed/)?.[1]||0):Number(output.match(/Tests:\s+[^\n]*?(\d+) passed/)?.[1]||0);
 const minimum=old.find(x=>x.task===task&&x.id==='upstream')?.passed??1;
 const item={...record,status:run.code,expired:run.expired,passed:total,ok:run.code===0&&total>=minimum};
 console.log(task,id.slice(0,8),run.code,total);
 appendFileSync(journal,JSON.stringify(item)+'\n');old.push(item);
 }finally{await rm(root,{recursive:true,force:true,maxRetries:3})}
}
if(process.argv.includes('--patches')){
 const enabled=tasks.filter(t=>old.some(r=>r.task===t&&r.id==='base'&&!r.ok)&&old.some(r=>r.task===t&&r.id==='upstream'&&r.ok));
 const rows=readFileSync(join(dir,'ledger.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
 const seen=new Set();
 const jobs=rows.filter(r=>r.kind==='result'&&r.bytes&&enabled.includes(r.task)&&!seen.has(r.task+r.sha)&&seen.add(r.task+r.sha));
 async function worker(){while(jobs.length){const r=jobs.shift();try{await verify(r.task,r.sha,readFileSync(join(dir,'diffs',r.filename),'utf8'))}
 catch(error){console.log('failed to apply or validate',r.task,r.sha,error.message.slice(0,100));appendFileSync(journal,JSON.stringify({task:r.task,id:r.sha,ok:false,infra:true})+'\n')}}}
 await Promise.all([worker(),worker()]);
}else{
 for(const task of tasks){
  if(process.argv[2]&&task!==process.argv[2])continue;
  await verify(task,'base','');
  await verify(task,'upstream',readFileSync(join(dir,'references',task+'.diff'),'utf8'));
 }
}
