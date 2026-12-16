import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash, randomBytes} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {accessHandler} from '../api/access.js';
import {initial,storage} from '../lib/store.js';
import {admin,join} from '../lib/policy.js';
import {signup} from '../lib/access.js';

function memory(state){
 return storage(async()=>({state:structuredClone(state),etag:String(state.revision)}),async(next,etag)=>{
  if(etag!==String(state.revision))return false;
  state=next;return true;
 });
}
async function setup(t){
 const operator=randomBytes(32).toString('hex');
 const env={PILOT_ADMIN_SHA256:createHash('sha256').update(operator).digest('hex')};
 const ledger=memory({...initial(),release:{version:'test'}}),box=memory({v:1,revision:0,requests:[],rates:[]});
 const sent=[];
 const server=createServer(accessHandler(box,ledger,env,async(url,opts)=>{
  const payload=JSON.parse(opts.body);
  if(url==='https://api.agentmail.to/v0/agent/sign-up'){
   assert.equal(payload.human_email,'owner@example.com');
   return Response.json({api_key:'mock-secret',inbox_id:'sastakode@agentmail.to'});
  }
  assert.equal(opts.headers.Authorization,'Bearer mock-secret');
  if(url==='https://api.agentmail.to/v0/agent/verify')return Response.json({verified:payload.otp_code==='123456'});
  assert.equal(url,'https://api.agentmail.to/v0/inboxes/sastakode%40agentmail.to/messages/send');
  sent.push(opts);
  return env.fail?new Response('rejected',{status:403}):Response.json({message_id:'simulated'});
 }));
 server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(()=>{server.closeAllConnections();server.close()});
 const call=async(body,key=operator)=>{
  const response=await fetch('http://127.0.0.1:'+server.address().port+'/api/access',{
   method:'POST',headers:{'Content-Type':'application/json',authorization:'Bearer '+key},body:JSON.stringify(body)});
  return {status:response.status,...await response.json()};
 };
 const start=()=>ledger.change(s=>{
  admin(s,'configure',{seats:10,limit:1000},Date.now(),true);
  admin(s,'resume',{confirmed:true},Date.now(),true);
 });
 const connect=async()=>{
  assert.equal((await call({action:'setup',confirmed:true,username:'sastakode',email:'owner@example.com'})).status,200);
  assert.equal((await call({action:'verify',code:'123456'})).status,200);
 };
 return {ledger,box,env,call,start,sent,connect};
}
test('public requests work while paused and never reveal existing addresses or seat availability',async t=>{
 const {call,ledger,sent,box}=await setup(t);
 for(const email of ['bad','foo@x','ab@cd.x\r\nBcc:a@b.c','not..right@example.org','x'.repeat(66)+'@example.org']){
  assert.equal((await call({action:'signup',email},'')).status,400);
 }
 const results=await Promise.all(['Bob@Example.org','bob@example.org',' bob@example.org '].map(email=>call({action:'signup',email},'')));
 assert(results.every(x=>JSON.stringify(x)==='{"status":200,"ok":true}'));
 for(const action of ['send','list','remove'])assert.equal((await call({action},'x'.repeat(64))).status,401);
 const {requests}=await call({action:'list'});
 assert.equal(requests.length,1);
 const {id,email,stage}=requests[0];
 assert.equal(email,'bob@example.org');assert.equal(stage,'pending');
 assert.equal((await call({action:'send',confirmed:true,id})).status,409);
 assert.equal((await ledger.read()).users.length,0);assert.equal(sent.length,0);
 await call({action:'remove',id});
 assert.equal((await box.read()).requests.length,0);
});
test('concurrent sends reserve one seat and issue one working code bound to the requested email',async t=>{
 const {call,env,start,ledger,sent,connect}=await setup(t);
 await connect();
 await call({action:'signup',email:'case@example.org'});
 const {id}=(await call({action:'list'})).requests[0];
 const input={action:'send',id,confirmed:true,email:'other@example.org'};
 assert.equal((await call(input)).status,409);
 await start();
 const pair=await Promise.all([call(input),call(input)]);
 assert.deepEqual(pair.map(x=>x.status).sort(),[200,409]);assert.equal(sent.length,1);
 const payload=JSON.parse(sent[0].body);
 assert.deepEqual(payload.to,['case@example.org']);
 assert.match(payload.text,/https:\/\/sastakode\.vercel\.app\/download\.html/);
 const code=payload.text.match(/[a-f0-9]{64}/)[0];
 assert.equal((await ledger.read()).users.length,1);
 assert(!JSON.stringify(await ledger.read()).includes(code));
 assert(!JSON.stringify(await ledger.read()).includes('case@example.org'));
 assert.equal((await call({action:'list'})).requests[0].stage,'sent');
 await ledger.change(s=>join(s,code,Date.now()));
 assert.equal((await call({action:'list'})).requests[0].stage,'active');
 await assert.rejects(ledger.change(s=>join(s,code,Date.now())));
});
test('failed mail retries reuse the same code and seat',async t=>{
 const {call,env,start,ledger,sent,connect}=await setup(t);
 await start();await connect();env.fail=true;
 await call({action:'signup',email:'retry@example.org'});
 const {id}=(await call({action:'list'})).requests[0];
 const input={id,action:'send',confirmed:true};
 assert.equal((await call(input)).status,502);
 assert.equal((await call({action:'list'})).requests[0].stage,'failed');
 env.fail=false;
 assert.equal((await call(input)).status,200);
 assert.equal(sent[0].body,sent[1].body);
 assert.equal((await ledger.read()).users.length,1);
});
test('trap submissions and excess new addresses cannot fill the inbox',async t=>{
 const {box}=await setup(t);
 await signup(box,{email:'bot@example.org',website:'spam'},'local');
 for(let i=0;i<12;i++)await signup(box,{email:i+'@example.org'},'local');
 await assert.rejects(signup(box,{email:'more@example.org'},'local'),/Too many/);
 assert.equal((await box.read()).requests.length,12);
});

test('only an authenticated operator can set up sending, and verification is mandatory',async t=>{
 const {call,box}=await setup(t);
 const input={action:'setup',confirmed:true,username:'sastakode',email:'owner@example.com'};
 assert.equal((await call(input,'')).status,401);
 assert.equal((await call({...input,username:'other'})).status,400);
 assert.equal((await call(input)).status,200);
 assert(!JSON.stringify(await box.read()).includes('mock-secret'));
 assert.equal((await call({action:'verify',code:'123456'},'')).status,401);
 assert.equal((await call({action:'verify',code:'123457'})).status,400);
 assert.equal((await call({action:'list'})).sender,null);
 assert.equal((await call({action:'verify',code:'123456'})).status,200);
 const status=await call({action:'list'});
 assert.equal(status.sender,'sastakode@agentmail.to');
 assert(!JSON.stringify(status).includes('mock-secret'));
 assert.equal((await call(input)).status,409);
});
