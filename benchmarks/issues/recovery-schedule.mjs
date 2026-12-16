import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { models, vercelModels } from '../../src/provider.js';
const root = '.build/issues/';
const records = JSON.parse(readFileSync(root + 'extra-pool.json')).sort((a,b)=>a.rank-b.rank);
const old = new Set(JSON.parse(readFileSync('benchmarks/issues/wide-sampling.json')).map(r=>r.task));
const jobs=[], audit=[];
let i=0;
for (const t of records) {
  if (old.has(t.task)) throw Error('Issue reuse');
  const path=root+'validation/'+t.task+'.json';
  if (!existsSync(path)) { console.log('next', t.task); break; }
  const r=JSON.parse(readFileSync(path));
  audit.push({...t,eligible:r.eligible});
  if (!r.eligible) continue;
  const issue=readFileSync(root+'private/'+t.task+'.problem_statement','utf8');
  if (/\b(CVE-\d|exploit|malware|ransomware|weapon|vulnerability|SQL injection|remote code execution)/i.test(issue)) {
    audit.at(-1).excluded='scope';continue;
  }
  const prompt='Please resolve the following issue in this checkout. Implement the fix and check for regressions. Use the existing local environment. Network access is unavailable. Python 3.11 and dependencies are provisioned, with the checkout on the Python path. '+(t.repo.startsWith('django')?'Run focused checks with python tests/runtests.py --parallel 1 <label>.':'Run focused checks with python -m pytest <path>.')+'\n\n'+issue;
  const alias=['flash','qwen4','qwen38','inkling'][i%4], k=(i+Math.floor(i/4))%2,provider=k?'Vercel':'OpenRouter';
  const stage='recovery';
  audit.at(-1).stage=stage;
  for (let repeat=1;repeat<=2;repeat++) {
    const order=['sastakode','opencode'];
    if((Math.floor(i/2)+repeat)%2)order.reverse();
    order.splice((i+repeat)%3,0,'previous');
    for(const agent of order)jobs.push({stage,task:t.task,repo:t.repo,alias,modelId:(k?vercelModels:models)[alias],provider,prompt,agent,repeat,pair:t.task+'-'+repeat});
  }
  i++;
  if (i===32)break;
}
console.log('issues',i);
if(i!==32)process.exit(1);
jobs.sort((a,b)=>a.repeat-b.repeat);
const clean=jobs.map(({prompt,...r})=>({...r,promptSha256:createHash('sha256').update(prompt).digest('hex')}));
writeFileSync('benchmarks/issues/recovery-assignments.json',JSON.stringify(clean,null,1)+'\n',{flag:'wx'});
writeFileSync('benchmarks/issues/recovery-sampling.json',JSON.stringify(audit,null,1)+'\n',{flag:'wx'});
writeFileSync(root+'recovery.json',JSON.stringify(jobs),{flag:'wx'});
