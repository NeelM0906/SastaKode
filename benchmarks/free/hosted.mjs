import {readFileSync} from 'node:fs';
import {homedir} from 'node:os';
import assert from 'node:assert/strict';
import {complete} from '../../src/provider.js';
import {pilot,pilotRequest} from '../../src/pilot.js';
import {freeModels} from '../../src/free.js';
assert.equal(pilot,'https://sastakode-pilot.vercel.app/v1');
const key=readFileSync(homedir()+'/Library/Application Support/Sastakode Pilot/operator.key','utf8').trim();
async function admin(op,data={}){
 const r=await fetch(pilot+'/admin/'+op,{method:'POST',body:JSON.stringify(data),redirect:'error',headers:{'Content-Type':'application/json',authorization:'Bearer '+key}});
 if(!r.ok)throw Error(op+' '+r.status);return r.json();
}
const s=await admin('status');
assert(s.testing&&s.paused&&!s.limit&&!s.active&&s.freeQuota?.limit>=1000&&s.free.models.length);
const {spent}=s;
let invites=[];
try{
 await admin('configure',{seats:10,limit:0,freeEnabled:true});
 await admin('resume',{confirmed:true});
 ({invites}=await admin('issue',{count:10}));
 await assert.rejects(admin('issue',{count:1}),/409/);
 const users=[];
 for(let i=0;i<10;i+=2)users.push(...await Promise.all(invites.slice(i,i+2).map(r=>pilotRequest('redeem',r.invite))));
 const access=await Promise.all(users.map(async u=>{
  const r=await fetch(pilot+'/models',{headers:{authorization:'Bearer '+u.token},redirect:'error'});
  assert(r.ok);return (await r.json()).data.map(m=>m.id);
 }));
 for(const models of access)assert.deepEqual(models,Object.values(freeModels));
 console.log('Ten live participants received only the curated models. An eleventh seat was refused.');
 const config={base:pilot,key:users[0].token};
 const ask=model=>complete(config,{model,messages:[{role:'user',content:'Call the read tool on package.json. Return one tool call only.'}],tools:[{type:'function',function:{name:'read',parameters:{type:'object',properties:{path:{type:'string'}},required:['path']}}}],max_tokens:2048},AbortSignal.timeout(150000),()=>{},()=>{});
 await assert.rejects(ask('flash'),/402/);
 await assert.rejects(ask('other:free'),/400/);
 const reply=await ask(freeModels.flint);
 assert.equal(reply.tool_calls?.[0]?.function?.name,'read');
 const after=await admin('status');
 assert(after.free.used===s.free.used+1&&!after.free.running&&after.spent===spent);
 console.log('Paid requests blocked. Unknown models blocked. Free tool call settled.',after.free);
}finally{
 await admin('pause');
 for(const row of invites)await admin('revoke',{id:row.id});
 const closed=await admin('status');
 console.log({active:closed.active,paused:closed.paused,spent:closed.spent,held:closed.held});
}
