// Reconcile interrupted free requests separately. Recovery never rescues a score.
import {readFileSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {router} from '../../src/provider.js';
import {freeModels} from '../../src/free.js';
const records=readFileSync('.build/free/ledger.jsonl','utf8').trim().split('\n').map(JSON.parse);
const key=execFileSync('/usr/bin/security',['find-generic-password','-s','app.sastakode.desktop.provider','-a',router,'-w'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();
const receipts=[];
for(const r of records){
 if(r.kind!=='interrupted'||r.provider!=='OpenRouter'||!Object.values(freeModels).includes(r.modelId))continue;
 const row={phase:r.phase,pair:r.pair,agent:r.agent,request_hash:createHash('sha256').update(r.id).digest('hex')};
 receipts.push(row);
 if(!r.generation)continue;
 try{
  const res=await fetch(router+'/generation?id='+encodeURIComponent(r.generation),{headers:{authorization:'Bearer '+key},redirect:'error',signal:AbortSignal.timeout(15000)});
  row.status=res.status;
  if(!res.ok)continue;
  const data=(await res.json()).data;
  if(!data||data.id!==r.generation||!['string','number'].includes(typeof data.total_cost)||!String(data.total_cost).trim())continue;
  const amount=Number(data.total_cost);
  if(Number.isFinite(amount)&&amount>=0)row.billed=amount;
 }catch{row.error='No receipt';}
}
writeFileSync('benchmarks/free/receipts.json',JSON.stringify(receipts,null,2)+'\n');
console.log({interrupted:receipts.length,verifiedZero:receipts.filter(r=>r.billed===0).length,nonzero:receipts.filter(r=>r.billed>0).length});
