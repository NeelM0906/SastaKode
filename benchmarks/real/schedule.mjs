import {readFileSync,writeFileSync} from 'node:fs';
import {models,vercelModels} from '../../src/provider.js';
const rows=[];
let seed=719321;
function random(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32}
const t = ['tasks','extra'].flatMap(f=>JSON.parse(readFileSync('.build/real/'+f+'.json')));
for (const [i,x] of t.entries()) {
 const stage=i<7?'current':'archived';
 for (const [j,alias] of ['flash','qwen4','qwen38','inkling'].entries()) {
  for (const [k,provider] of ['OpenRouter','Vercel'].entries()) {
   for(let repeat=1;repeat<=(i<7?3:1);repeat++){
    const order=random(),pair=[x.id,alias,provider,repeat].join('-');
    const group=['sastakode','opencode'];
    if((i+j+k+repeat)%2)group.reverse();
    if(repeat===1 && k===(i+j)%2)group.splice((i+j)%3,0,'control');
    for(const agent of group)rows.push({order,stage,pair,agent,alias,modelId:(k?vercelModels:models)[alias],provider,repeat,task:x.id,repo:x.source.repo,prompt:x.turns[0].prompt});
   }
  }
 }
}
rows.sort((a,b)=>a.repeat-b.repeat||a.order-b.order);
writeFileSync('.build/real/schedule.json',JSON.stringify(rows,null,2));
console.log(rows.length);
