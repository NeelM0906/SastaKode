import {readFileSync,writeFileSync,unlinkSync,mkdtempSync,rmdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {homedir,tmpdir} from 'node:os';
import {join} from 'node:path';
import {pilot,pilotRequest} from '../../src/pilot.js';
import assert from 'node:assert/strict';
assert.equal(pilot,'https://sastakode-pilot.vercel.app/v1');
const dir=join(homedir(),'Library/Application Support/Sastakode Pilot');
const key=readFileSync(join(dir,'operator.key'),'utf8').trim();
const {id,token}=JSON.parse(readFileSync(join(dir,'qa.json')));
async function admin(op,data={}){
 const r=await fetch(pilot+'/admin/'+op,{method:'POST',body:JSON.stringify(data),redirect:'error',headers:{'Content-Type':'application/json',authorization:'Bearer '+key}});
 if(!r.ok)throw Error(op+' '+r.status);return r.json();
}
const status=await admin('status');
assert(status.testing&&status.limit===1500000&&status.users.length===1&&status.users[0].id===id);
await admin('configure',{seats:100,limit:status.limit});
const {invites}=await admin('issue',{count:99});
await assert.rejects(admin('issue'),/409/);
const path=mkdtempSync(join(tmpdir(),'sasta-wave-')),file=join(path,'smoke.js');
try{
 const base=readFileSync('native/ui-smoke.js','utf8').split("await click('#meta")[0];
 writeFileSync(file,base+`
 await click('footer [data-act=settings]');
 await click('input[name=provider][value=pilot]');
 type('#key-pilot','${invites[0].invite}');
 await click('#saveSettings');
 await check('pilot settings',()=> !find('#modal').open && text('#connection').includes('Sastakode Pilot'));
 await click('#pilotStatus');
 await check('pilot status',()=>text('#modal').includes('Account ${invites[0].id.slice(0,10)}'));
 await click('[data-act=pilotFeedback][data-value=helpful]');
 await check('pilot feedback',()=>!find('#modal').open);
 await click('#model');
 assert(document.querySelectorAll('#modelList .modelLabel').length===4,'pilot models');
 return 'PASS: desktop activation, status, rating, pilot models';`,{mode:0o600});
 const output=execFileSync('.build/Smoke.app/Contents/MacOS/Sastakode',['--script',file],{encoding:'utf8',stdio:['ignore','pipe','ignore'],timeout:65000});
 assert(output.includes('PASS'));console.log('Native pilot activation, status, feedback and models passed.');
}finally{unlinkSync(file);rmdirSync(path)}
const accounts=[{id,token}];
for(let i=1;i<invites.length;i+=4){
 const group=await Promise.all(invites.slice(i,i+4).map(async row=>{
  const user=await pilotRequest('redeem',row.invite);
  assert(user.id===row.id);return user;
 }));
 accounts.push(...group);
}
const start=Date.now();
const responses=await Promise.allSettled(accounts.map(async user=>{
 const data=await pilotRequest('usage',user.token);
 assert(data.id===user.id&&!('limit' in data)&&!('spent' in data));return data.id;
}));
const end=await admin('status');
console.log({active:end.active,concurrentReads:responses.length,distinct:new Set(responses.map(r=>r.value).filter(Boolean)).size,ms:Date.now()-start,rejections:responses.filter(r=>r.status==='rejected').length,feedback:end.outcomes.helpful});
assert(end.active===100&&responses.every(r=>r.status==='fulfilled')&&end.outcomes.helpful===1);
