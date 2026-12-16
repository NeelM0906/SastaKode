import {execFileSync} from 'node:child_process';
import {router,models,events} from '../../src/provider.js';
import {writeFileSync} from 'node:fs';
export const candidates={glm:'z-ai/glm-5.3:free',flint:'recursive/flint-v1.1:free',muse:'meta/muse-ember-1.1:free',lightning:'nvidia/nemotron-3.5-lightning:free',gemma26:'google/gemma-4-26b-a4b-it:free',gemma:'google/gemma-4-31b-it:free'};
const key=execFileSync('/usr/bin/security',['find-generic-password','-s','app.sastakode.desktop.provider','-a',router,'-w'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();
const headers={authorization:'Bearer '+key,'content-type':'application/json'};
const q=await fetch(router+'/key',{headers,redirect:'error'});
const usage=(await q.json()).data?.free_model_daily_requests;
console.log('Free daily quota',q.status,usage?.used,usage?.remaining,usage?.limit);
const report={};
for(const [alias,model] of Object.entries(candidates)){
 if(!['glm','gemma','gemma26','muse'].includes(alias))continue;
 await new Promise(resolve=>setTimeout(resolve,3600));
 try{
 const t=Date.now();
 const r=await fetch(router+'/chat/completions',{method:'POST',headers,redirect:'error',signal:AbortSignal.timeout(45000),body:JSON.stringify({model,messages:[{role:'user',content:'Call read on package.json to inspect project scripts. Only call the tool.'}],stream:true,stream_options:{include_usage:true},max_tokens:1024,tools:[{type:'function',function:{name:'read',description:'Read project file',parameters:{type:'object',properties:{path:{type:'string'}},required:['path']}}}],provider:{max_price:{prompt:0,completion:0,request:0},data_collection:'deny',allow_fallbacks:false}})});
 let tool='',cost,finish;
 if(r.ok){for await(const e of events(r)){tool+=e.choices?.[0]?.delta?.tool_calls?.[0]?.function?.name||'';finish=e.choices?.[0]?.finish_reason||finish;cost=e.usage?.cost??cost;}}
 else console.log('Reason',String((await r.json()).error?.message).replaceAll(key,'...').slice(0,105));
 console.log(alias,report[alias]={model,status:r.status,tool:tool==='read',finish,cost,ms:Date.now()-t});
 }catch(e){console.log(alias,e.name);report[alias]={model,failed:true}}
}
writeFileSync('benchmarks/free/recheck.json',JSON.stringify(report,null,2));
