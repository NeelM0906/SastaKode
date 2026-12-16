import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createHash,randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {handler} from '../api/pilot.js';
import {initial,storage} from '../lib/store.js';
import {estimate} from '../lib/gateway.js';
import {envelope} from '../lib/envelope.js';
import {events} from '../lib/provider.js';
const key=randomBytes(32).toString('hex');
const chat={model:'flash',messages:[{role:'user',content:'PRIVATE SOURCE'}],max_tokens:128};
const hold=estimate({...envelope(chat).body,provider:{max_price:{prompt:0.6,completion:3,request:0}}});
function setup(provider){
 let state=initial();
 const store=storage(async()=>({state:structuredClone(state),etag:String(state.revision)}),async(s,etag)=>{
  await delay(1);
  if(String(state.revision)!==etag)return false;
  state=s;return true;
 },async()=>{});
 const app=createServer(handler(store,{PILOT_ADMIN_SHA256:createHash('sha256').update(key).digest('hex'),OPENROUTER_API_KEY:'server-only'},provider));
 return {app,read:()=>state};
}
async function fixture(t,provider){
 const {app,read}=setup(provider);
 app.listen(0,'127.0.0.1');await once(app,'listening');t.after(()=>{app.closeAllConnections();app.close()});
 const base='http://127.0.0.1:'+app.address().port+'/v1/';
 async function call(path,token,data){
  const response=await fetch(base+path,{method:data?'POST':'GET',headers:{'Content-Type':'application/json',authorization:'Bearer '+token},body:data?JSON.stringify(data):undefined});
  if(response.headers.get('content-type').includes('event-stream'))return response;
  return {...await response.json(),code:response.status};
 }
 const admin=(op,data={})=>call('admin/'+op,key,data);
 async function open(limit=500000000,seats=100){
  assert.equal((await admin('configure',{limit,seats})).code,200);
  assert.equal((await admin('resume',{confirmed:true})).code,200);
 }
 return {call,admin,open,read};
}
function sse(){
 return new Response('data: '+JSON.stringify({id:'receipt',choices:[{delta:{content:'ok'},finish_reason:'stop'}],usage:{prompt_tokens:12,completion_tokens:1,cost:0.00012}})+'\n\ndata: [DONE]\n\n',{headers:{'content-type':'text/event-stream'}})
}
test('100 seats, single use, expiry, tenant isolation, feedback and revoke',async t=>{
 const {call,admin,open,read}=await fixture(t,sse);
 assert.equal((await call('admin/status','bad',{})).code,401);
 assert.equal((await admin('issue')).code,400);
 assert.equal((await admin('resume',{confirmed:true})).code,400);
 await open();
 const {invites}=await admin('issue',{count:100});
 assert.equal(invites.length,100);
 assert.equal((await admin('issue')).code,409);
 assert.equal((await admin('configure',{limit:20,seats:30})).code,400);
 const users=[];
 for(const row of invites)users.push(await call('redeem','',row));
 assert.equal(new Set(users.map(x=>x.token)).size,100);
 assert.equal((await call('redeem','',invites[0])).code,409);
 const views=await Promise.all(users.map(u=>call('usage',u.token)));
 for(const [i,u] of views.entries()){
  assert.equal(u.id,users[i].id);
  assert.deepEqual(Object.keys(u).sort(),['code','end','id','paused']);
 }
 assert.equal((await call('admin/status',users[0].token,{})).code,401);
 assert.equal((await call('feedback',users[0].token,{rating:'helpful'})).code,200);
 const status=await admin('status');
 assert.equal(status.outcomes.helpful,1);
 for(const secret of [users[0].token,invites[1].invite,'server-only','tokenHash','inviteHash'])assert(!JSON.stringify(status).includes(secret));
 assert(!JSON.stringify(read()).includes(users[0].token));
 await admin('revoke',{id:users[0].id});
 assert.equal((await call('usage',users[0].token)).code,401);
 assert.equal((await call('usage',users[1].token)).code,200);
});
test('atomic race permits only one upstream call, then debits once and honors pause',async t=>{
 let calls=0;
 const {call,admin,open,read}=await fixture(t,async(url,init)=>{
  calls++;assert.equal(init.headers.authorization,'Bearer server-only');await delay(100);return sse()
 });
 await open(hold);
 const {invites}=await admin('issue',{count:10});
 const tokens=[];
 for(const row of invites)tokens.push((await call('redeem','',row)).token);
 const results=await Promise.all(tokens.map(k=>call('chat/completions',k,chat)));
 assert.equal(calls,1);
 const winner=results.findIndex(r=>r.status===200);
 assert(winner>=0);
 const received=[];
 for await(const e of events(results[winner]))received.push(e);
 assert.deepEqual(received,[{choices:[{delta:{content:'ok'},finish_reason:'stop'}]}]);
 assert.equal((await admin('status')).spent,120);
 assert.equal((await call('usage',tokens[winner])).spent,undefined);
 assert.equal(read().pending.length,0);
 assert.equal((await call('chat/completions',tokens[0],chat)).code,402);
 assert(!JSON.stringify(read()).includes('PRIVATE SOURCE'));
 await admin('configure',{seats:10,limit:5000000});
 await admin('pause');
 assert.equal((await call('chat/completions',tokens[1],chat)).code,503);
 assert.equal(calls,1);
});
test('disconnect keeps hold, authenticated receipt recovery settles once',async t=>{
 let ready=false;
 const {call,admin,open,read}=await fixture(t,async(url)=>{
  if(!ready&&url.includes('/generation'))return new Response('',{status:404});
  if(url.includes('/generation'))return Response.json({data:{id:'gen-01',total_cost:0.001,tokens_prompt:52,tokens_completion:2}});
  return new Response('data: {"id":"gen-01","choices":[]}\n\n');
 });
 await open();
 const {token}=await call('redeem','',(await admin('issue')).invites[0]);
 const res=await call('chat/completions',token,chat); await res.text();
 assert.equal(read().pending.length,1);
 assert.equal((await call('chat/completions',token,chat)).code,429);
 ready=true;
 read().pending[0].started-=301000;
 assert.equal((await admin('reconcile')).resolved,1);
 assert.equal((await admin('reconcile')).resolved,0);
 assert.equal((await admin('status')).spent,1000);
});

test('release requires an active participant or invitation, even after first activation',async t=>{
 const {call,admin,open,read}=await fixture(t,sse);
 await open();
 read().release={version:'0.3.0',bytes:123,parts:[]};
 const row=(await admin('issue')).invites[0];
 assert.equal((await call('release',key)).code,401);
 assert.equal((await call('release',row.invite)).version,'0.3.0');
 const {token}=await call('redeem','',row);
 assert.equal((await call('release',token)).version,'0.3.0');
 assert.equal((await call('release',row.invite)).version,'0.3.0');
 const end=read().end;
 read().end=Date.now()-1;
 assert.equal((await call('release',token)).code,401);
 read().end=end;
 await admin('revoke',{id:row.id});
 assert.equal((await call('release',token)).code,401);
 assert.equal((await call('release',row.invite)).code,401);
});
