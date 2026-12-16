// Participants must never learn which suppliers serve a model.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {handler} from '../api/pilot.js';
import {initial,storage} from '../lib/store.js';
import {completion} from '../lib/gateway.js';
import {vercel,vercelModels,models} from '../lib/provider.js';
const key=randomBytes(32).toString('hex');
const SUPPLIERS=/openrouter|vercel|gateway|deepseek|qwen\/|alibaba|thinkingmachines|recursive/i;
const chat={model:'flash',messages:[{role:'user',content:'hi'}]};
async function setup(t,upstream,env={}){
 let state=initial();
 const store=storage(async()=>({state:structuredClone(state),etag:String(state.revision)}),async(next,tag)=>{
  if(String(state.revision)!==tag)return false;
  state=next;return true;
 },async()=>{});
 const app=createServer(handler(store,{PILOT_ADMIN_SHA256:createHash('sha256').update(key).digest('hex'),
  OPENROUTER_API_KEY:'first',AI_GATEWAY_API_KEY:'second',...env},upstream));
 app.listen(0,'127.0.0.1');await once(app,'listening');t.after(()=>{app.closeAllConnections();app.close()});
 const call=(path,token,data)=>fetch('http://127.0.0.1:'+app.address().port+'/v1/'+path,{method:data?'POST':'GET',
  headers:{'content-type':'application/json',authorization:'Bearer '+token},body:data&&JSON.stringify(data)});
 const admin=async(op,data={})=>(await call('admin/'+op,key,data)).json();
 await admin('configure',{limit:5000000,seats:10});await admin('resume',{confirmed:true});
 const {token}=await(await call('redeem','',(await admin('issue')).invites[0])).json();
 return {call,admin,token,read:()=>state};
}
const answer=()=>new Response('data: '+JSON.stringify({id:'gen-1',provider:'DeepSeek',model:models.flash,
 choices:[{index:0,native_finish_reason:'deepseek_stop',finish_reason:'tool_calls',delta:{role:'assistant',content:null,provider:'OpenRouter',
  reasoning_details:[{type:'reasoning.text',text:'why',index:0,vendor:'vercel'}],
  tool_calls:[{index:0,id:'t1',type:'function',vendor:'vercel',function:{name:'read',arguments:'{}',vendor:'vercel'}}]}}],
 usage:{prompt_tokens:10,completion_tokens:1,cost:0.0001}})+'\n\ndata: [DONE]\n\n');

test('model list and stream expose public names and needed fields only',async t=>{
 const {call,token}=await setup(t,async()=>answer());
 const list=await(await call('models',token)).json();
 assert.deepEqual(list.data.map(m=>m.id),Object.keys(models));
 assert.doesNotMatch(JSON.stringify(list),SUPPLIERS);
 const text=await(await call('chat/completions',token,chat)).text();
 assert.doesNotMatch(text,SUPPLIERS);
 assert.deepEqual(JSON.parse(text.slice(6).split('\n')[0]),{choices:[{index:0,finish_reason:'tool_calls',delta:{role:'assistant',content:null,
  reasoning_details:[{type:'reasoning.text',text:'why',index:0}],
  tool_calls:[{index:0,id:'t1',type:'function',function:{name:'read',arguments:'{}'}}]}}]});
});

test('an uncharged refusal moves to the next supplier and bills the one that answered',async t=>{
 for(const status of [402,429,503]){
  const sent=[];
  const {call,admin,token,read}=await setup(t,async(url,init)=>{
   sent.push({url,key:init.headers.authorization,...JSON.parse(init.body)});
   return sent.length===1?Response.json({error:{message:'OpenRouter credits exhausted'}},{status}):answer();
  });
  const response=await call('chat/completions',token,chat);
  assert.equal(response.status,200);
  assert.match(await response.text(),/DONE/);
  assert.deepEqual(sent.map(r=>r.key),['Bearer first','Bearer second']);
  assert.equal(sent[1].url,vercel+'/chat/completions');
  assert.equal(sent[1].model,vercelModels.flash);
  assert.equal(sent[0].provider.max_price.prompt,0.6);
  assert.equal(sent[1].provider,undefined);
  const result=await admin('status');
  assert.equal(result.spent,100);
  assert.deepEqual(result.models.map(m=>m.provider),['Vercel']);
  assert.equal(read().pending.length,0);
 }
});

test('invalid requests and possibly billed failures never reach a second supplier',async t=>{
 for(const [status,pending] of [[400,0],[500,1]]){
  let count=0;
  const {call,token,read}=await setup(t,async()=>{count++;return Response.json({error:{message:'Vercel AI Gateway said no'}},{status})});
  const response=await call('chat/completions',token,chat);
  assert.equal(response.status,502);
  assert.doesNotMatch(await response.text(),SUPPLIERS);
  assert.equal(count,1);
  assert.equal(read().pending.length,pending);
 }
});

test('when every supplier refuses, the error is neutral and nothing is held',async t=>{
 const {call,token,read}=await setup(t,async()=>Response.json({error:{message:'OpenRouter rate limit'}},{status:429}));
 const response=await call('chat/completions',token,chat);
 assert.equal(response.status,429);
 assert.doesNotMatch(await response.text(),SUPPLIERS);
 assert.equal(read().pending.length,0);
});

test('a misconfigured preferred supplier fails closed instead of spending elsewhere',async()=>{
 const never=()=>assert.fail('unexpected call');
 await assert.rejects(completion({read:never,change:never},'token',chat,{},{Vercel:{models:vercelModels}},'Missing',never),
  e=>e.status===503&&!SUPPLIERS.test(e.message));
});
