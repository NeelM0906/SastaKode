import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
const root='.build/free/',here='benchmarks/free/';
const digest=s=>createHash('sha256').update(s).digest('hex');
const admitted=[],pool=[];
for(const t of JSON.parse(readFileSync(root+'pool.json'))){
 const path=root+'validation/'+t.task+'.json';
 if(!existsSync(path))break;
 const {eligible}=JSON.parse(readFileSync(path));
 pool.push({...t,eligible});
 if(eligible)admitted.push(t);
}
const [stage,alias]=process.argv.slice(2);
if(!['dev','confirm','additional'].includes(stage))throw Error('Unknown stage');
const [start,n]=stage==='dev'?[0,4]:stage==='confirm'?[4,6]:[10,4];
if(admitted.length<start+n)throw Error('Waiting for eligible upstream tests: '+admitted.length);
const probe=JSON.parse(readFileSync(root+'probe2.json'))[alias];
if(!probe?.tool||probe.cost!==0)throw Error('Requires verified free tool endpoint');
const jobs=[];
for(const [i,t] of admitted.slice(start,start+n).entries()){
 const prompt='Please resolve the following issue in this checkout. Implement the fix and check for regressions. Use the existing local environment. Network access is unavailable. Python 3.11 and dependencies are provisioned, with the checkout on the Python path. '+(t.repo.startsWith('django')?'Run focused checks with python tests/runtests.py --parallel 1 <label>.':'Run focused checks with python -m pytest <path>.')+' You have up to 24 inference requests.\n\n'+readFileSync(root+'private/'+t.task+'.problem_statement','utf8');
 for(const agent of (i%2?['opencode','sastakode']:['sastakode','opencode']))
  jobs.push({...t,stage,agent,provider:'OpenRouter',modelId:probe.model,alias,prompt,pair:t.task+'-'+alias,repeat:1});
}
writeFileSync(here+stage+'.json',JSON.stringify(jobs.map(({prompt,...r})=>({...r,promptSha256:digest(prompt)})),null,2),{flag:'wx'});
writeFileSync(root+stage+'.json',JSON.stringify(jobs));
writeFileSync(here+'sampling.json',JSON.stringify(pool,null,2));
