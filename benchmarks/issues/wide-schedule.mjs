import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {models,vercelModels} from '../../src/provider.js';
const root='.build/issues/';
const records=JSON.parse(readFileSync(root+'pool.json')).sort((a,b)=>a.rank-b.rank);
const rows=[], audit=[];
for(const t of records){
  const path=root+'validation/'+t.task+'.json';
  if(!existsSync(path)) break;
  const r=JSON.parse(readFileSync(path));
  audit.push({...t,eligible:r.eligible});
  if(!r.eligible)continue;
  const issue=readFileSync(root+'private/'+t.task+'.problem_statement','utf8');
  if(/\b(CVE-\d|exploit|malware|ransomware|weapon|vulnerability|SQL injection|remote code execution)/i.test(issue)) {
    audit.at(-1).excluded='scope';continue;
  }
  const i=rows.length;
  const stage=i<8?'development':i<32?'primary':i<56?'confirmation':'wide';
  const prompt='Please resolve the following issue in this checkout. Implement the fix and check for regressions. Use the existing local environment. Network access is unavailable. Python 3.11 and dependencies are provisioned, with the checkout on the Python path. '+(t.repo.startsWith('django')?'Run focused checks with python tests/runtests.py --parallel 1 <label>.':'Run focused checks with python -m pytest <path>.')+'\n\n'+issue;
  const alias=['flash','qwen4','qwen38','inkling'][i%4], k=(i+Math.floor(i/4))%2,provider=k?'Vercel':'OpenRouter';
  audit.at(-1).stage=stage;
  rows.push({stage,task:t.task,repo:t.repo,alias,modelId:(k?vercelModels:models)[alias],provider,prompt});
  if(rows.length===80)break;
}
const jobs=[];
for(const [i,row] of rows.entries()){
  for(let repeat=1;repeat<=(i<8?1:2);repeat++){
    const order=['sastakode','opencode'];
    if((Math.floor(i/2)+repeat)%2)order.reverse();
    if(i<8)order.splice(i%3,0,'control');
    const pair=row.task+'-'+repeat;
    for(const agent of order)jobs.push({...row,agent,repeat,pair});
  }
}
jobs.sort((a,b)=>a.repeat-b.repeat);
const clean=jobs.map(({prompt,...r})=>({...r,promptSha256:createHash('sha256').update(prompt).digest('hex')}));
if(rows.length!==80)throw Error('Need more validated issues');
const file='benchmarks/issues/assignments.json';
if(existsSync(file))for(const r of JSON.parse(readFileSync(file))){
  if(!clean.some(x=>JSON.stringify(x)===JSON.stringify(r)))throw Error('Existing assignment drift');
}
writeFileSync('benchmarks/issues/wide-assignments.json',JSON.stringify(clean.filter(x=>x.stage==='wide'),null,1)+'\n');
writeFileSync('benchmarks/issues/wide-sampling.json',JSON.stringify(audit,null,1)+'\n');
writeFileSync(root+'wide.json',JSON.stringify(jobs.filter(x=>x.stage==='wide')));
console.log(rows.length,jobs.length);
