import {handler} from '../../cloud/api/pilot.js';
import {storage,initial} from '../../cloud/lib/store.js';
import {admin,join,status} from '../../cloud/lib/policy.js';
import {router,models,complete} from '../../src/provider.js';
import {execFileSync} from 'node:child_process';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
assert(process.argv[2]==='--paid');
let state=initial();
const store=storage(async()=>({state:structuredClone(state),etag:String(state.revision)}),async(s,tag)=>{
 if(String(state.revision)!==tag)return false;state=s;return true;
});
const op=(name,data)=>admin(state,name,data,Date.now(),true);
op('configure',{limit:480000,seats:10});op('resume',{confirmed:true});
const {token}=join(state,op('issue',{count:1}).invites[0].invite,Date.now());
const apiKey=execFileSync('/usr/bin/security',['find-generic-password','-s','app.sastakode.desktop.provider','-a',router,'-w'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();
const server=createServer(handler(store,{OPENROUTER_API_KEY:apiKey}));
server.listen(0,'127.0.0.1');await once(server,'listening');
try{
 for(const [alias,model] of Object.entries(models)){
  try{
  const module=({flash:'diff@9.0.0/libesm/diff/character.js',inkling:'eventsource-parser@4.1.3/src/stream.ts',qwen38:'diff@9.0.0/libesm/diff/line.js',qwen4:'diff@9.0.0/libesm/diff/array.js'})[alias];
  const upstream=await fetch('https://unpkg.com/'+module,{signal:AbortSignal.timeout(15000),redirect:'error'});
  assert(upstream.ok);
  const source=await upstream.text();
  assert(source.length>100&&source.length<50000);
  let text='',usage;
  await complete({base:'http://127.0.0.1:'+server.address().port+'/v1',key:token},{model,max_tokens:8192,reasoning_effort:"low",messages:[{role:'user',content:'Review this public npm dependency. Suggest one concrete reliability regression test in under 100 words.\n'+source}]},AbortSignal.timeout(160000),t=>text+=t,u=>usage=u);
  assert(text.length&&usage===undefined&&!status(state).held);
  writeFileSync('.build/founding/or-'+alias+'.txt',text);
  console.log(alias,status(state).spent);
  }catch(e){console.log(alias,e.name,e.status||'');process.exitCode=1;}
 }
}finally{
 const {models:rows,spent,held}=status(state);
 console.log({spent,held});
 writeFileSync('.build/founding/router-public.json',JSON.stringify({rows,spent,held},null,2),{flag:'wx'});
 server.close();
}
