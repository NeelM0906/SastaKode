import {readFileSync,writeFileSync,unlinkSync} from 'node:fs';
import {homedir} from 'node:os';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {pilot,pilotRequest} from '../../src/pilot.js';
import {models,complete} from '../../src/provider.js';
import {runTurn,session} from '../../src/agent.js';
const dir=join(homedir(),'Library/Application Support/Sastakode Pilot');
const file=join(dir,'qa.json');
const key=readFileSync(join(dir,'operator.key'),'utf8').trim();
assert.equal(pilot,'https://sastakode-pilot.vercel.app/v1');
async function call(op,body,token=key,bytes=false){
 const r=await fetch(pilot+'/'+op,{method:body?'POST':'GET',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(30000)});
 if(!r.ok)throw Error(op+' failed HTTP '+r.status);
 return bytes?Buffer.from(await r.arrayBuffer()):r.json();
}
const admin=(op,body={})=>call('admin/'+op,body);
// Only the operator can read the ledger. Preserve the QA session stop between calls.
async function reviewCompletion(config,payload,signal,write,onUsage){
 const before=await admin('status');
 assert(before.testing&&!before.held);
 let finished=false;
 try{
  return await complete(config,payload,signal,write,()=>{finished=true});
 }finally{
  if(finished){
   const after=await admin('status');
   assert(after.testing&&!after.held&&after.spent>=before.spent);
   onUsage({cost:(after.spent-before.spent)/1e6});
  }
 }
}
const s=await admin('status');
assert.equal(s.testing,true,'Requires QA ledger');
const [action,...aliases]=process.argv.slice(2);
if(action==='open'){
 assert(s.paused&&!s.limit&&!s.users.length&&s.provider==='Vercel');
 await admin('configure',{limit:1500000,seats:10});
 await admin('resume',{confirmed:true});
 const [{invite,id}]=(await admin('issue',{count:1})).invites;
 const account=await pilotRequest('redeem',invite);
 assert(account.id===id);
 writeFileSync(file,JSON.stringify({...account,invite}),{mode:0o600,flag:'wx'});
 await assert.rejects(pilotRequest('redeem',invite),/409/);
 console.log('QA active, reused invite rejected',await pilotRequest('usage',account.token));
}else{
 const {id,token,invite}=JSON.parse(readFileSync(file));
 assert(s.users.some(u=>u.id===id)&&s.limit===1500000);
 if(action==='close'){
  assert.equal(s.held,0);
  await admin('pause');
  for(const u of s.users)if(u.state!=='revoked')await admin('revoke',{id:u.id});
  const closed=await admin('status');
  assert(closed.active===0&&closed.held===0&&closed.paused);
  await admin('configure',{seats:s.seats,limit:closed.spent});
  writeFileSync('.build/founding/closed.json',JSON.stringify({spent:closed.spent,held:closed.held,active:closed.active,paused:closed.paused,revoked:closed.users.length,models:closed.models},null,2));
  await assert.rejects(pilotRequest('usage',token),/401|403/);
  await assert.rejects(call('release',undefined,invite),/401/);
  unlinkSync(file);console.log('Revocation verified');
 }else if(action==='download'){
  const release=await call('release',undefined,invite);
  const h=createHash('sha256');
  for(const part of release.parts)h.update(await call('part/'+part,undefined,invite,true));
  assert(h.digest('hex')===release.sha256);
  assert(release.sha256===createHash('sha256').update(readFileSync('.build/releases/Sastakode-'+release.version+'-arm64.zip')).digest('hex'));
  console.log('Full private download verified',release.bytes);
 }else if(action==='review'){
  for(const alias of aliases){
   assert(Object.hasOwn(models,alias));
   const state=session();let answer='';
   try{
    await runTurn(state,'Review src/'+({flash:'agent',qwen4:'tools',qwen38:'desktop',inkling:'provider'})[alias]+'.js for a real reliability improvement for the Sastakode Mac pilot. Inspect the file using a read tool and report one concrete finding with a suggested regression test in under 150 words. No edits.',{
     root:resolve('.build/founding/sources/engine2'),config:{base:pilot,key:token},model:models[alias],signal:AbortSignal.timeout(200000),plan:true,budget:.20,generate:reviewCompletion,approve:async()=>false,write:t=>answer+=t});
    assert(answer.length>0&&state.calls>0&&!state.unknown);
    writeFileSync('.build/founding/qa-'+alias+'.txt',answer);
    console.log(alias,state.calls,state.cost);
   }catch(e){console.log(alias,e.message.replaceAll(token,'***').slice(0,160),state.calls,state.cost);process.exitCode=1;break}
  }
 }else if(action==='feedback')console.log(await pilotRequest('feedback',{token,rating:'partial'}));
}
const after=await admin('status');
console.log({paused:after.paused,spent:after.spent,held:after.held,models:after.models});
