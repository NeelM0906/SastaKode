import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { models, vercelModels } from '../../src/provider.js';
const root='.build/range/';
const read=path=>JSON.parse(readFileSync(root+path));
const phases={development:[],main:[],confirm:[]},audit=[],used=new Set();
let i=0;
for(const t of read('pool.json')){
 const path='validation/'+t.task+'.json';
 if(!existsSync(root+path)){ console.log('Awaiting',t.rank,t.task);break;}
 const r=read(path);
 const entry={...t,eligible:r.eligible};
 audit.push(entry);
 if(!r.eligible)continue;
 if(used.has(t.sha)){entry.excluded='same snapshot';continue;}
 const issue=readFileSync(root+'private/'+t.task+'.problem_statement','utf8');
 if(/\b(CVE-\d|exploit|malware|ransomware|weapon|vulnerability|SQL injection|remote code execution|csrf attack|XSS attack)/i.test(issue)){entry.excluded='scope';continue;}
 used.add(t.sha);
 const stage=i<8?'development':i<56?'main':'confirm';
 entry.stage=stage;
 const prompt='Please resolve the following issue in this checkout. Implement the fix and check for regressions. Use the existing local environment. Network access is unavailable. Python 3.11 and dependencies are provisioned, with the checkout on the Python path. '+(t.repo.startsWith('django')?'Run focused checks with python tests/runtests.py --parallel 1 <label>.':'Run focused checks with python -m pytest <path>.')+'\n\n'+issue;
 const alias=['flash','qwen4','qwen38','inkling'][i%4],k=i<8?(i+Math.floor(i/4))%2:Number((Math.floor((i-8)/4)+i%4)%6===0),provider=k?'Vercel':'OpenRouter';
 for(let repeat=1;repeat<=(i<8?1:2);repeat++){
  const order=['sastakode','opencode'];
  if((Math.floor(i/2)+repeat)%2)order.reverse();
  if(i<8)order.splice(i%3,0,'previous');
  const pair=t.task+'-'+repeat;
  for(const agent of order)phases[stage].push({stage,task:t.task,repo:t.repo,alias,modelId:(k?vercelModels:models)[alias],provider,prompt,agent,repeat,pair});
 }
 if(++i===104)break;
}
for(const [stage,rows] of Object.entries(phases)){
 console.log(stage, rows.length);
 if(rows.length!==(stage==='development'?24:192))continue;
 rows.sort((a,b)=>a.repeat-b.repeat);
 const manifest=rows.map(({prompt,...r})=>({...r,promptSha256:createHash('sha256').update(prompt).digest('hex')}));
 for(const [file,body] of [[root+stage+'.json',JSON.stringify(rows)],['benchmarks/range/'+stage+'.json',JSON.stringify(manifest,null,2)]]){
  if(!existsSync(file))writeFileSync(file,body,{flag:'wx'});
  else if(readFileSync(file,'utf8')!==body)throw Error('Assignment drift');
 }
}
if(i===104)writeFileSync('benchmarks/range/sampling.json',JSON.stringify(audit,null,1)+'\n');
