import {validateFree,admit,closeFree,availability} from './pool.js';
import {isFree} from './free.js';
import { router, vercel, models, vercelModels, events } from './provider.js';
import { begin,finish,log } from './policy.js';
import { problem } from './store.js';
import { envelope } from './envelope.js';
import { receipt } from './receipt.js';

export function routes(env){
 const available={};
 if(env.OPENROUTER_API_KEY)available.OpenRouter={base:router,models,key:env.OPENROUTER_API_KEY};
 const key=env.AI_GATEWAY_API_KEY||env.VERCEL_OIDC_TOKEN;
 if(key)available.Vercel={base:vercel,models:vercelModels,key,lookup:'https://ai-gateway.vercel.sh/v1'};
 return available;
}
export function estimate(body) {
 // Count UTF-8 bytes instead of assuming a fixed characters/token ratio.
 // Allow for chat templating and uncached input. Rates are in microdollars.
 const bytes=Buffer.byteLength(JSON.stringify(body));
 if(bytes>1500000||body.messages.length>600||body.tools?.length>64)throw problem(413,'Request too large.');
 return Math.ceil((bytes+16384+body.messages.length*128)*1.2+body.max_tokens*6);
}
// Participants receive only the fields the client reads. Supplier names, model
// IDs, native finish reasons and receipts stay on this side of the gateway.
const pick=(value,keys)=>Object.fromEntries(keys.filter(k=>value?.[k]!==undefined).map(k=>[k,value[k]]));
function reply(value){
 const out=pick(value,['role','content','reasoning','reasoning_content']);
 if(Array.isArray(value.reasoning_details))
  out.reasoning_details=value.reasoning_details.map(d=>pick(d,['type','id','format','index','text','summary','signature','data']));
 if(Array.isArray(value.tool_calls))
  out.tool_calls=value.tool_calls.map(c=>({...pick(c,['index','id','type']),...(c?.function?{function:pick(c.function,['name','arguments'])}:{})}));
 return out;
}
export const participantChoices=choices=>choices.map(choice=>{
 const out=pick(choice,['index','finish_reason']);
 for(const key of ['delta','message'])if(choice[key])out[key]=reply(choice[key]);
 return out;
});
// These responses arrive before any generation, so nothing was charged.
const UNCHARGED=[400,401,402,403,404,413,422,429,503];
// A different supplier cannot fix a malformed or oversized request.
const REROUTE=[401,402,403,404,429,503];
const auth=key=>({authorization:'Bearer '+key,'content-type':'application/json'});
async function lookup(route,generation,fetcher){
 if(!generation||!route)return null;
 try{
  const r=await fetcher((route.lookup||route.base)+'/generation?id='+encodeURIComponent(generation),
   {headers:auth(route.key),signal:AbortSignal.timeout(12000),redirect:'error'});
  if(!r.ok)return null;
  const data=(await r.json()).data;
  if(!data||data.id&&data.id!==generation)return null;
  return receipt({cost:data.total_cost,prompt_tokens:data.native_tokens_prompt??data.tokens_prompt,completion_tokens:data.native_tokens_completion??data.tokens_completion,prompt_cache_hit_tokens:data.native_tokens_cached??0});
 }catch{return null;}
}
export async function reconcile(store,providers,fetcher=fetch){
 const s=await store.read();
 let resolved=0;
 for(const row of s.pending){
  if(!row.generation||Date.now()-row.started<240000)continue;
  const usage=await lookup(providers[row.provider],row.generation,fetcher);
  if(!usage)continue;
  await store.change(d=>{
   if(!d.pending.some(r=>r.ticket===row.ticket))return;
   finish(d,row.ticket,usage,false,Date.now());
   log(d,'receipt recovered',row.id,Math.ceil(usage.cost*1e6));
  });
  resolved++;
 }
 return {resolved};
}
export async function completion(store,key,input,res,providers,preferred,fetcher=fetch,freeSecret){
 const free=isFree(input.model);
 const {alias,body}=free?validateFree(input):envelope(input);
 const first=preferred|| (providers.OpenRouter?'OpenRouter':'Vercel');
 const names=free||!Object.hasOwn(providers,first)?[]:[first,...Object.keys(providers).filter(name=>name!==first)];
 const attempts=free
  ?(freeSecret?[{route:{base:router,key:freeSecret},body}]:[])
  :names.map(name=>({name,route:providers[name],body:{...body,model:providers[name].models?.[alias],
    ...(name==='OpenRouter'?{provider:{max_price:{prompt:0.6,completion:3,request:0}}}:{})}}));
 if(!attempts.length)throw problem(503,'This model is unavailable right now.');
 let {route}=attempts[0],admission,ticket;
 if(free){
   if(!(await store.read()).freeEnabled)throw problem(403,'The shared pool is disabled.');
   const q=await availability(freeSecret,fetcher);
   if(!q||q.limit<1000||!q.remaining)throw problem(429,'Shared free capacity is used up for now. Please try again later.');
   admission=await admit(store,key,body,res);
 }else{
   const hold=Math.max(...attempts.map(a=>estimate(a.body)));
   ticket=await store.change(s=>begin(s,key,alias,first,hold,Date.now()));
 }
 // Indexes come from the stream. Keep sparse indexes out of array allocation.
 const ids=new Map();
 let generation,priced,usage,cost,finished=false,completed=false;
 const send=data=>{if(!res.destroyed&&!res.writableEnded)res.write('data: '+JSON.stringify(data)+'\n\n')};
 try {
  const signal=AbortSignal.timeout(free?125000:175000);
  let upstream;
  for(const [i,attempt] of attempts.entries()){
   if(i){
    // The hold follows the request, so receipts and metrics use the right account.
    await store.change(s=>{
     const r=s.pending.find(r=>r.ticket===ticket);
     if(r){r.provider=attempt.name;log(s,'supplier switched',r.id)}
    });
   }
   route=attempt.route;
   upstream=await fetcher(route.base+'/chat/completions',{method:'POST',headers:auth(route.key),body:JSON.stringify(attempt.body),redirect:'error',signal});
   if(upstream.ok||!REROUTE.includes(upstream.status)||i===attempts.length-1||res.destroyed)break;
   await upstream.body?.cancel();
  }
  if(!upstream.ok){
   if(UNCHARGED.includes(upstream.status))priced={cost:0,prompt_tokens:0,completion_tokens:0};
   throw upstream.status===429
    ?problem(429,'This model is busy. Please try again shortly.')
    :problem(502,'This model is unavailable right now. Please try again shortly.');
  }
  res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store, no-transform'});
  let bytes=0;
  for await(const event of events(upstream)){
   if(typeof event.id==='string'&&event.id.length<=256)generation=event.id;
   if(event.error)throw problem(502,'Generation interrupted.');
   if((bytes+=Buffer.byteLength(JSON.stringify(event)))>12000000)throw problem(502,'Response limit reached.');
   usage=event.usage??usage;
   cost=event.providerMetadata?.gateway?.cost??event.provider_metadata?.gateway?.cost??cost;
   if(event.choices?.[0]?.finish_reason)finished=true;
   if(free)for(const call of event.choices?.[0]?.delta?.tool_calls||[]){
    if(typeof call.id==='string'&&call.id&&Number.isSafeInteger(call.index)&&call.index>=0)
      ids.set(call.index,call.id);
   }
   if(event.choices?.length)send({choices:participantChoices(event.choices)});
  }
  completed=finished;
 }finally{
   priced??=receipt(usage,cost)??(free?null:await lookup(route,generation,fetcher));
   await store.change(s=>{
    if(free){
      const ordered=Array.from({length:ids.size},(_,index)=>ids.get(index));
      return closeFree(s,admission,alias,priced,completed&&priced?.cost===0,
        ordered.every(Boolean)?ordered:[],Date.now());
    }
    if(priced)finish(s,ticket,priced,completed,Date.now());
    else{
      const r=s.pending.find(r=>r.ticket===ticket);
      if(r){r.generation=generation; log(s,'receipt needed',r.id,r.hold)}
    }
   });
 }
 if(free&&priced?.cost!==0)throw problem(502,'Free model pricing could not be verified.');
 if(!priced||!completed)throw problem(502,priced?'Incomplete generation.':'Request pending. Please try again later.');
 if(!res.destroyed)res.end('data: [DONE]\n\n');
}
