import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,storage} from '../lib/store.js';
import {admin,join,status} from '../lib/policy.js';
import {freeModels} from '../lib/free.js';
import {claim,closeFree,validateFree,poolInfo} from '../lib/pool.js';
import {completion} from '../lib/gateway.js';
import {events} from '../lib/provider.js';
import {readFileSync} from 'node:fs';
const now=Date.now(), model=freeModels.flint;
const input={model,messages:[{role:'user',content:'private'}]};
function setup(){
 const s=initial();
 const op=(name,b)=>admin(s,name,b,now,true,true);
 op('configure',{limit:0,seats:10,freeEnabled:true});
 op('resume',{confirmed:true});
 const users=op('issue',{count:10}).invites.map(row=>join(s,row.invite,now));
 return {s,users,op};
}
test('desktop and cloud share a maximum of five approved free-only IDs',()=>{
 assert.equal(readFileSync(new URL('../../src/free.js',import.meta.url),'utf8'),readFileSync(new URL('../lib/free.js',import.meta.url),'utf8'));
 assert(Object.keys(freeModels).length<=5);
 for(const id of Object.values(freeModels)) assert(id.endsWith(':free'));
 for(const id of ['flint','recursive/flint-v1.1','x:free','openrouter/free'])assert.throws(()=>validateFree({...input,model:id}));
 const {body}=validateFree({...input,models:['other'],plugins:['web'],provider:{allow_fallbacks:true}});
 assert.equal(body.provider.allow_fallbacks,false);
 assert.equal(body.provider.max_price.prompt,0);
 assert(!body.models&&!body.plugins);
});
test('free-only enrollment, cross-route limits, one live request per member, pause and revoke',()=>{
 const {s,users,op}=setup(),{id,token}=users[0];
 assert.throws(()=>op('configure',{seats:30,limit:0,freeEnabled:true}));
 const ticket=claim(s,token,input,'job',now);
 assert.throws(()=>claim(s,token,input,'duplicate',now));
 closeFree(s,ticket,'flint',null,false,[],now);
 assert.equal(poolInfo(s,now).used,1);
 assert.equal(status(s).users[0].errors,1);
 assert(!JSON.stringify(s).includes('private'));
 op('pause',{});assert.throws(()=>claim(s,token,input,'j',now));
 op('resume',{confirmed:true});op('revoke',{id});
 assert.throws(()=>claim(s,token,input,'j',now));
});
test('finishing reserve is bound to tool IDs and user turn, replay and invented flags denied',()=>{
 const {s,users}=setup(),{token}=users[0];
 const t=claim(s,token,input,'first',now);
 closeFree(s,t,'flint',{cost:0},true,['tool1'],now);
 s.free.u[t.id][1]=110;s.free.u[t.id][2]=40;s.free.g=[200,0];
 const next={model,messages:[...input.messages,{role:'assistant',tool_calls:[{id:'tool1'}]},{role:'tool',tool_call_id:'tool1',content:'result'}]};
 assert.throws(()=>claim(s,token,{...input,continuing:true},'bad',now));
 const wrong=structuredClone(next);wrong.messages[0].content='changed';
 assert.throws(()=>claim(s,token,wrong,'bad',now));
 const r=claim(s,token,next,'real',now);
 assert.equal(s.free.g[1],1);
 closeFree(s,r,'flint',{cost:0},true,[],now);
 assert.throws(()=>claim(s,token,next,'replay',now));
});
test('a fast caller waits without spending a start, other members can proceed',()=>{
 const {s,users}=setup();
 for(let i=0;i<4;i++){const t=claim(s,users[0].token,input,String(i),now+i);closeFree(s,t,'flint',null,false,[],now+i)}
 assert(claim(s,users[0].token,input,'waiting',now+10).wait>0);
 assert.equal(poolInfo(s,now).used,4);
 const other=claim(s,users[1].token,input,'other',now+11);
 assert(other.id);assert.equal(claim(s,users[0].token,input,'waiting',now+60100).id,users[0].id);
});
test('governed free requests bypass paid provider and reject unverified or nonzero prices',async()=>{
 const {s,users}=setup();let current=s;
 const store=storage(async()=>({state:structuredClone(current),etag:String(current.revision)}),async next=>{current=next;return true});
 const paid={OpenRouter:{key:'paid'},Vercel:{key:'paid',models:{flash:'flash'}}};
 let count=0;
 const upstream=async(url,opts)=>{
  assert.equal(opts.headers.authorization,'Bearer free-key');
  if(url.endsWith('/key'))return Response.json({data:{free_model_daily_requests:{limit:1000,used:0,remaining:1000}}});
  const body=JSON.parse(opts.body);
  assert.equal(body.model,model);assert.equal(body.provider.max_price.completion,0);
  count++;
  return Response.json({choices:[{delta:{content:'ok'},finish_reason:'stop'}],usage:{prompt_tokens:1,completion_tokens:2,cost:count===1?0:0.01}});
 };
 const res={writeHead(){},write(){},end(){}};
 const call=b=>completion(store,users[0].token,b,res,paid,'Vercel',upstream,'free-key');
 await assert.rejects(call({...input,model:'flash'}),e=>e.status===402);
 await call(input);assert.equal(current.pending.length,0);assert.equal(status(current).models[0].calls,1);
 await assert.rejects(call(input),/pricing/);
 assert(current.paused&&!current.freeEnabled);assert.equal(status(current).spent,10000);
 assert.equal(count,2);
});
test('free tool history preserves provider state only on assistant calls and drops extra options',()=>{
 const detail={type:'reasoning.text',format:'unknown',index:0,text:'opaque'};
 const reply={role:'assistant',content:null,tool_calls:[{type:'function',id:'t',function:{name:'read',arguments:'{}'}}]};
 const call=fields=>validateFree({model,messages:[
   {...input.messages[0],reasoning_content:'ignored'}, {...reply,...fields},
   {role:'tool',content:'ok',tool_call_id:'t'}]}).body;
 const body=call({reasoning_details:[{...detail,plugins:['web']}],reasoning_content:'duplicate'});
 assert.deepEqual(body.messages[1].reasoning_details,[detail]);
 assert(!body.messages[1].reasoning_content&&!body.messages[0].reasoning_content);
 assert.equal(call({reasoning_content:'opaque'}).messages[1].reasoning_content,'opaque');
 assert.throws(()=>call({reasoning_details:[{type:'plugin'}]}),/history/);
});
test('ten simultaneous members queue behind eight workers and finish two calls each with conflicting writes', {timeout:20000}, async()=>{
 const {s,users}=setup();
 const {setTimeout:sleep}=await import('node:timers/promises');
 let current=s, live=0, peak=0, conflicts=0, upstreamCalls=0;
 const store=storage(async()=>({state:structuredClone(current),etag:String(current.revision)}),async(next,tag)=>{
   await sleep(2);
   if(String(current.revision)!==tag){conflicts++;return false}
   current=next;return true;
 });
 const upstream=async(url,options)=>{
   if(url.endsWith('/key'))return Response.json({data:{free_model_daily_requests:{limit:1000,used:upstreamCalls,remaining:1000-upstreamCalls}}});
   assert.equal(options.headers.authorization,'Bearer private-test-key');
   const payload=JSON.parse(options.body);
   const first=payload.messages.length===1;
   upstreamCalls++;live++;peak=Math.max(peak,live);
   try{
    // Hold the first group until the two excess requests have actually queued.
    for(let n=0;n<160&&first&&upstreamCalls<=8&&current.free.waiting.length<2;n++)await sleep(10);
    const delta=first?{tool_calls:[{index:0,id:'read-1',type:'function',function:{name:'read',arguments:'{}'}}]}:{content:'ok'};
    return Response.json({choices:[{delta,finish_reason:first?'tool_calls':'stop'}],usage:{prompt_tokens:2,completion_tokens:1,cost:0}});
   }finally{live--}
 };
 async function run(user,chat){
   let text='';
   const res={writeHead(){},write(data){text+=data},end(data){text+=data}};
   await completion(store,user.token,chat,res,{},null,upstream,'private-test-key');
   assert(text.includes('[DONE]')&&!text.includes('cost')&&!text.includes('private-test-key'));
   return JSON.parse(text.slice(6).split('\n')[0]).choices[0].delta;
 }
 const starts=await Promise.all(users.map(user=>run(user,input)));
 assert.equal(peak,8);
 assert(conflicts>0);
 await Promise.all(users.map(async(user,i)=>{
   const reply=await run(user,{model,messages:[...input.messages,{role:'assistant',...starts[i]},
     {role:'tool',tool_call_id:'read-1',content:'private result'}]});
   assert.equal(reply.content,'ok');
 }));
 assert.equal(upstreamCalls,20);
 assert.equal(current.free.waiting.length,0);
 assert.equal(poolInfo(current,Date.now()).running,0);
 assert.equal(poolInfo(current,Date.now()).used,20);
 assert(!JSON.stringify(current).includes('private'));
 assert(status(current).users.every(u=>u.calls===2&&!u.spent&&!u.held));
});

test('continuation matches the entire tool batch beyond 24 and rejects a truncated replay',async()=>{
 const {s,users}=setup(),{id,token}=users[0];
 let current=s;
 const store=storage(async()=>({state:structuredClone(current),etag:String(current.revision)}),async next=>{current=next;return true});
 const calls=Array.from({length:83},(_,index)=>({index,id:'t'+index,type:'function',function:{name:'read',arguments:'{}'}}));
 const upstream=async url=>url.endsWith('/key')
   ?Response.json({data:{free_model_daily_requests:{limit:1000,used:0,remaining:1000}}})
   :Response.json({choices:[{delta:{tool_calls:calls},finish_reason:'tool_calls'}],usage:{cost:0,prompt_tokens:1,completion_tokens:1}});
 await completion(store,token,input,{writeHead(){},write(){},end(){}},{},null,upstream,'test');
 current.free.u[id][1]=110;
 current.free.u[id][2]=40;
 current.free.g=[200,0];
 const next=tools=>validateFree({model,messages:[...input.messages,
   {role:'assistant',tool_calls:tools},...tools.map(t=>({role:'tool',tool_call_id:t.id,content:'ok'}))]}).body;
 assert.throws(()=>claim(current,token,next(calls.slice(0,24)),'partial',Date.now()),/exhausted/);
 assert.equal(claim(current,token,next(calls),'full',Date.now()).id,id);
 assert.equal(current.free.g[1],1);
});
