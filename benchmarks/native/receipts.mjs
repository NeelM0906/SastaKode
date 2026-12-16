// Read-only. Key and provider generation IDs stay out of the published report.
import {readFileSync, writeFileSync, existsSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {router} from '../../src/provider.js';
const root='.build/native/';
const calls=readFileSync(root+'ledger.jsonl','utf8').trim().split('\n').map(JSON.parse);
const path=root+'receipts.json';
const receipts=existsSync(path)?JSON.parse(readFileSync(path)):{};
for(const r of calls){
  if(r.kind!=='call'||r.cost!=null||!r.generation||receipts[r.id]!=null)continue;
  const key=execFileSync('/usr/bin/security',['find-generic-password','-s','app.sastakode.desktop.provider','-a',router,'-w'],
    {encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();
  const res=await fetch(router+'/generation?id='+encodeURIComponent(r.generation),{
    headers:{authorization:'Bearer '+key},redirect:'error',signal:AbortSignal.timeout(15000)});
  if(res.ok){
    const data=(await res.json()).data;
    const c=data?.total_cost;
    if(c!=null&&c!==''&&Number.isFinite(+c)&&+c>=0)receipts[r.id]=+c;
  }
  console.log(r.pair,r.agent,res.status,receipts[r.id]??'unresolved');
  writeFileSync(path,JSON.stringify(receipts),{mode:0o600});
}
