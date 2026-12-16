// Diagnostic only. Deterministic lookups on unmodified Sentry production code.
// Keep this separate from the paired benchmark and upgrade decision.
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,realpathSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import * as old from '../../.build/real/control/tools.js';
import * as candidate from '../../.build/real/candidate/tools.js';
const root=realpathSync('.build/real/sources/sentry-product-trial-banner');
const files=spawnSync('/usr/bin/git',['ls-files','-z'],{cwd:root,maxBuffer:32e6}).stdout.toString().split('\0');
const hash=s=>createHash('sha256').update(s).digest('hex');
const filenames=files.filter(f=>/\.(py|ts|tsx)$/.test(f)&&!f.split('/').some(old.denied))
  .sort((a,b)=>hash(a).localeCompare(hash(b)));
const queries=[];
for(const f of filenames){
 const line=readFileSync(join(root,f),'utf8').split('\n').map(x=>x.trim())
   .find(x=>x.length>45&&x.length<120&&/[a-z]{4}/i.test(x));
 if(line)queries.push({file:f,line});
 if(queries.length===4)break;
}
const results=[];
for(const [i,q] of queries.entries()){
 for(const [client,tools] of (i%2?[['old',old],['candidate',candidate]]:[['candidate',candidate],['old',old]])){
  const start=performance.now();
  const result=await tools.execute({root,signal:AbortSignal.timeout(90000)},{
    function:{name:'search',arguments:JSON.stringify({path:'.',text:q.line})}
  });
  results.push({client,file:q.file,queryHash:hash(q.line),found:result.includes(q.file+':'),limited:result.includes('limit reached'),ms:Math.round(performance.now()-start)});
 }
}
writeFileSync('benchmarks/real/navigation.json',JSON.stringify(results,null,2)+'\n');
for(const client of ['old','candidate']){
 const rows=results.filter(x=>x.client===client);
 console.log(client,rows.filter(r=>r.found).length,'/',rows.length,rows.map(r=>r.ms));
}
