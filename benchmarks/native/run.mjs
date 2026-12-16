import {attempt} from './isolated.mjs';
import {router,models} from '../../src/provider.js';
import {freeModels,freePolicy} from '../../src/free.js';
import {createParser} from 'eventsource-parser';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {createHash,randomUUID} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFileSync,appendFileSync,openSync,closeSync,unlinkSync} from 'node:fs';
import {setTimeout as pause} from 'node:timers/promises';
import assert from 'node:assert/strict';

const dir='.build/native/', log=dir+'ledger.jsonl';
const free=process.argv[2]==='--free';
assert(free||process.argv[2]==='--control');
const alias=free?'flint':'flash';
const schedule=JSON.parse(readFileSync(dir+'jobs.json'));
assert.deepEqual(schedule.map(({prompt,...rest})=>({...rest,promptSha256:createHash('sha256').update(prompt).digest('hex')})),
 JSON.parse(readFileSync('benchmarks/native/assignments.json')));
closeSync(openSync(dir+'active.lock','wx'));
process.on('exit',()=>unlinkSync(dir+'active.lock'));
appendFileSync(log,'',{mode:0o600});
const rows=readFileSync(log,'utf8').split('\n').filter(Boolean).map(JSON.parse);
function save(row){
  row.at=Date.now();
  appendFileSync(log,JSON.stringify(row)+'\n',{flush:true});
  rows.push(row);
}
const key=execFileSync('/usr/bin/security',['find-generic-password','-s','app.sastakode.desktop.provider','-a',router,'-w'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();
assert(key);
const headers={authorization:'Bearer '+key,'content-type':'application/json'};
let remaining=Infinity;
if(free){
  const response=await fetch(router+'/key',{headers,redirect:'error'});
  remaining=(await response.json()).data?.free_model_daily_requests?.remaining;
  assert(Number.isSafeInteger(remaining));
  console.log('Free remaining',remaining);
}
const reserve=free?0:1.2;
const calls=rows.filter(r=>r.kind==='reserve'&&r.alias===alias);
let spend=calls.reduce((s,r)=>s+(rows.find(t=>t.kind==='call'&&t.id===r.id)?.cost??reserve),0);
const available=()=>remaining>0&&spend+reserve<=5&&(!free||spend===0);
async function pace(){
  if(!free)return;
  while(calls.length>=20){
    const delay=calls.at(-20).at+60001-Date.now();
    if(delay<=0)return;
    await pause(delay);
  }
}
for(const job of schedule.filter(j=>j.alias===alias)){
  const {agent,task,pair,modelId}=job;
  assert.equal(modelId,free?freeModels.flint:models.flash);
  if(rows.some(r=>r.kind==='start'&&r.pair===pair&&r.agent===agent))continue;
  if(!available())break;
  const meta={alias,agent,pair,task};
  const token=randomUUID();
  const inflight=new Set();
  let closed=false;
  async function relay(req,res){
    const fail=(status,reason)=>{
      save({...meta,kind:'local',status,reason});
      if(!res.headersSent)res.writeHead(status,{'content-type':'application/json'});
      res.end(JSON.stringify({error:{message:reason}}));
    };
    if(closed||req.url!=='/v1/chat/completions'||req.method!=='POST'||req.headers.authorization!=='Bearer '+token)
      return fail(403,'route');
    let raw='';
    req.setEncoding('utf8');
    for await(const part of req) raw+=part;
    const b=JSON.parse(raw);
    if(b.model!==modelId||b.stream!==true||!Array.isArray(b.messages)||b.models||b.plugins||b.web_search_options||
        b.tools?.some(t=>t.type!=='function')||b.transforms||b.provider||b.preset||b.modalities||b.max_completion_tokens||
        !Number.isInteger(b.max_tokens)||b.max_tokens>32768)return fail(400,'unexpected model or parameters');
    b.provider=free?freePolicy(modelId):{max_price:{prompt:0.6,completion:3,request:0}};
    const arrival=Date.now();
    await pace();
    if(res.destroyed||closed)return;
    if(!available())return fail(402,free?'free quota':'spend protection');
    const id=randomUUID(), start=Date.now(), rec={...meta,kind:'reserve',id,reserve};
    save(rec);
    spend+=reserve;
    remaining--;
    calls.push(rec);
    const call={...meta,kind:'call',id,start,wait:start-arrival,max:b.max_tokens,done:false,fields:Object.keys(b)};
    const parser=createParser({onEvent:({data})=>{
      if(data.trim()==='[DONE]'){call.done=true;return}
      try{
        const evt=JSON.parse(data);
        const choice=evt.choices?.[0];
        if(choice?.finish_reason)call.finish=choice.finish_reason;
        if(evt.error||choice?.error)call.error='stream';
        if(evt.id)call.generation=evt.id;
        if(evt.provider)call.provider=evt.provider;
        if(evt.usage){
          const u=evt.usage;
          call.input=u.prompt_tokens;
          call.output=u.completion_tokens;
          call.cache=u.prompt_tokens_details?.cached_tokens;
          if(Number.isFinite(u.cost)&&u.cost>=0)call.cost=u.cost;
        }
      }catch{call.error='malformed stream'}
    }});
    try{
      const resp=await fetch(router+'/chat/completions',{method:'POST',headers,body:JSON.stringify(b),redirect:'error'});
      call.status=resp.status;
      const replyHeaders={};
      for(const name of ['content-type','retry-after','x-ratelimit-reset','x-ratelimit-remaining'])
        if(resp.headers.has(name))replyHeaders[name]=resp.headers.get(name);
      res.writeHead(resp.status,replyHeaders);
      res.flushHeaders();
      const decoder=new TextDecoder();
      for await(const chunk of resp.body){
        call.firstByte??=Date.now()-start;
        if(!res.destroyed)res.write(chunk);
        if(resp.ok)parser.feed(decoder.decode(chunk,{stream:true}));
      }
      if(!resp.ok)call.error='HTTP '+resp.status;
      else if(!call.done)call.error='incomplete';
    }catch{
      call.error='transport';
      if(!res.headersSent)res.writeHead(502);
      else res.destroy();
    }finally{
      call.ms=Date.now()-start;
      spend+=(call.cost??reserve)-reserve;
      save(call);
      if(!res.destroyed)res.end();
      console.log(pair,agent,calls.length,call.status,call.error||call.finish,call.ms,spend.toFixed(5));
    }
  }
  const server=createServer((req,res)=>{
    const pending=relay(req,res).catch(()=>{save({...meta,kind:'local',reason:'relay exception'});res.destroy()});
    inflight.add(pending);
    pending.finally(()=>inflight.delete(pending));
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  save({...meta,kind:'start'});
  let result;
  try{result=await attempt(job,server.address().port,token,false)}
  catch(error){result={runnerError:error.code||error.name,code:-1}}
  finally{closed=true;server.close();await Promise.allSettled(inflight)}
  save({...meta,kind:'result',...result});
  console.log('finished',pair,agent,result.code,result.tools,result.bytes);
  if(result.runnerError||rows.some(r=>r.kind==='local'&&r.pair===pair&&r.agent===agent&&r.status!==402))throw Error('inspect infrastructure');
}
