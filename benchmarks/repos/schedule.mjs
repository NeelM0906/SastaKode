import {readFileSync,writeFileSync} from 'node:fs';
import {models,vercelModels} from '../../src/provider.js';
const tasks=JSON.parse(readFileSync('.build/repos/tasks.json'));
const schedule=[];
for(const [i,t] of tasks.entries()){
 for(const [j,alias] of ['flash','qwen4','inkling','qwen38'].entries()){
  const dev=t.kind==='dev',provider=(i+j)%2?'Vercel':'OpenRouter';
  const modelId=(provider==='Vercel'?vercelModels:models)[alias];
  for(let repeat=1;repeat<=(dev?1:2);repeat++){
   const pair=[t.id,alias,provider,repeat].join('-');
   const a=['sastakode','opencode'];
   if((Math.floor(i/2)+j+repeat)%2)a.reverse();
   if(repeat===1)a.splice((i+j)%3,0,'control');
   for(const agent of a)schedule.push({...t,task:t.id,pair,alias,modelId,provider,repeat,agent,stage:dev?'dev':'test'});
  }
 }
}
const order=r=>(r.repeat-1)*100+((tasks.findIndex(t=>t.id===r.id)*7+['flash','qwen4','inkling','qwen38'].indexOf(r.alias)*13)%41);
schedule.sort((a,b)=>order(a)-order(b));
writeFileSync('.build/repos/schedule.json',JSON.stringify(schedule,null,2));
