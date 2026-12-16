import {createHash,randomUUID} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import {authenticate} from './accounts.js';
import {take} from './fair.js';
import {record} from './cohort.js';
import {problem} from './store.js';
import {router} from './provider.js';
import {quota} from './freeUsage.js';
import {freeModels,freePolicy} from './free.js';
import {envelope} from './envelope.js';

const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export async function availability(secret,fetcher=fetch){
 if(!secret)return null;
 try {
  const response=await fetcher(router+'/key',{headers:{authorization:'Bearer '+secret},
   redirect:'error',signal:AbortSignal.timeout(6000)});
  if(response.ok)return quota(await response.json());
 }catch{}
 return null;
}
export function poolInfo(s,now){
 const f=s.free;
 const current=f?.d===Math.floor(now/86400000);
 return {enabled:!!s.freeEnabled,models:Object.values(freeModels),
  used:current?Object.values(f.u).reduce((n,u)=>n+(u[0]===f.d?u[1]:0),0):0,
  shared:current?f.g[0]:0,finish:current?f.g[1]:0,
  running:Object.values(f?.active||{}).filter(a=>a.until>now).length};
}
export function validateFree(input){
 if(!Object.values(freeModels).includes(input.model))throw problem(400,'Choose a curated free model.');
 const {body,alias}=envelope(input,freeModels);
 if(body.messages.length>600||body.tools?.length>64||body.reasoning)throw problem(400,'Use automatic thinking with the free pool.');
 // Preserve the model's tool-call state across turns. Copy only supported
 // scalar fields from assistant messages. This state never enters the ledger.
 for(const [index,message] of body.messages.entries()){
  if(!message.tool_calls)continue;
  const prior=input.messages[index];
  if(Array.isArray(prior.reasoning_details)&&prior.reasoning_details.length){
   message.reasoning_details=prior.reasoning_details.map(detail=>{
    if(!['reasoning.text','reasoning.summary','reasoning.encrypted'].includes(detail?.type))
     throw problem(400,'Invalid tool history.');
    const part={type:detail.type};
    for(const key of ['id','format','text','summary','signature','data']){
     if(typeof detail[key]==='string'||detail[key]===null)part[key]=detail[key];
    }
    if(Number.isSafeInteger(detail.index)&&detail.index>=0)part.index=detail.index;
    return part;
   });
  }else if(typeof prior.reasoning_content==='string'){
   message.reasoning_content=prior.reasoning_content;
  }
 }
 body.provider=freePolicy(body.model);
 return {body,alias};
}
// A client flag cannot grant access to the finishing reserve. Bind a continuation
// to the previous server-observed tool IDs, model, participant and current user turn.
export function turn(body){
 const last=body.messages.findLast(m=>m.role==='user');
 if(!last)throw problem(400,'A user request is required.');
 return hash([body.model,last.content]);
}
function follows(body,prior,now){
 if(!prior||prior.expires<=now||prior.turn!==turn(body))return false;
 const i=body.messages.findLastIndex(m=>m.role!=='tool');
 const msg=body.messages[i];
 return msg?.role==='assistant'&&msg.tool_calls?.length>0&&
  i<body.messages.length-1&&hash(msg.tool_calls.map(t=>t.id))===prior.ids;
}
export function claim(s,key,body,ticket,now){
 const {id}=authenticate(s,key,now);
 if(!s.freeEnabled||s.seats!==10||s.paused)throw problem(403,'The shared free pool is paused.');
 const f=s.free??={};
 const active=f.active??={};
 const waiting=f.waiting??=[];
 for(const [uid,a] of Object.entries(active))if(a.until<=now)delete active[uid];
 s.free.waiting=waiting.filter(w=>w.until>now);
 if(active[id]||s.pending.some(r=>r.id===id)||s.free.waiting.some(w=>w.id===id&&w.ticket!==ticket))
  throw problem(429,'Finish your previous request first.');
 const identity=turn(body);
 const continuation=follows(body,f.next?.[id],now);
 const queue=s.free.waiting;
 const other=queue.find(w=>w.ticket!==ticket&&w.ready<=now);
 const own=queue.find(w=>w.ticket===ticket);
 const full=Object.keys(active).length+s.pending.length>=8;
 const ahead=other&&(!own||queue.indexOf(other)<queue.indexOf(own));
 let delay=0;
 if(full||ahead)delay=1500;
 else try{take(f,id,continuation,now)}
 catch(e){
  if(!e.wait)throw problem(429,'Your daily free allocation is exhausted. Try your own OpenRouter account.');
  delay=e.wait+30;
 }
 if(delay){
  if(!own)queue.push({ticket,id,until:now+68000,ready:now+delay});
  else own.ready=now+delay;
  return {wait:delay};
 }
 f.waiting=queue.filter(w=>w.ticket!==ticket);
 (f.next??={})[id]=null;
 active[id]={ticket,until:now+160000};
 return {id,identity,started:now,ticket};
}
export async function admit(store,key,body,res){
 const ticket=randomUUID(),deadline=Date.now()+65000;
 try{
  while(!res.destroyed&&Date.now()<deadline){
   const result=await store.change(s=>claim(s,key,body,ticket,Date.now()));
   if(!result.wait)return result;
   if(Date.now()+result.wait>deadline)break;
   await sleep(result.wait);
  }
  throw problem(429,'Free pool busy. Please retry shortly.');
 }catch(e){
  // Waiting entries expire even if the function is interrupted.
  if((await store.read()).free?.waiting?.some(w=>w.ticket===ticket))
    await store.change(s=>{s.free.waiting=s.free.waiting.filter(w=>w.ticket!==ticket)});
  throw e;
 }
}
export function closeFree(s,admission,alias,usage,ok,ids,now){
 const {id,ticket,identity,started}=admission;
 const f=s.free;
 if(f.active[id]?.ticket!==ticket)return;
 delete f.active[id];
 const user=s.users.find(u=>u.id===id);
 if(ok&&ids.length&&!user.disabled)f.next[id]={turn:identity,ids:hash(ids),expires:now+900000};
 user.last=now;
 if(!ok)user.errors=(user.errors||0)+1;
 record(user,alias,'OpenRouter',usage||{},now-started,now);
 if(usage?.cost>0){s.freeEnabled=false;s.paused=true;user.spent+=Math.ceil(usage.cost*1e6)}
}
