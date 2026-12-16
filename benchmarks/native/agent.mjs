import {session,runTurn} from './src/agent.js';
import {router,complete} from './src/provider.js';
const config={base:router,key:process.env.PILOT_TOKEN};
try{
 await runTurn(session(),process.argv[2],{
  root:process.cwd(),config,model:process.env.PILOT_MODEL,signal:new AbortController().signal,
  generate:(cfg,...args)=>complete({...cfg,transport:router,base:process.env.PILOT_URL},...args),
  approve:async(_,m)=>['shell','edit','batch_edit','create'].includes(m.name),
  write:s=>console.log(JSON.stringify({type:'text',part:{text:s}})),
  onEvent:e=>{if(e.type==='toolEnd')console.log(JSON.stringify({type:'tool_use',name:e.name,ok:e.ok,reason:e.ok?'':category(e.result)}))}
 });
}catch(e){console.log(JSON.stringify({type:'error',reason:category(e.message),status:e.status}));process.exitCode=1}
function category(s){
 for(const [label,pattern] of Object.entries({match:/exactly one match/,path:/path|ENOENT|no such file/i,args:/arguments|JSON|Expected |Invalid/i,denied:/declined|permission/i,timeout:/timeout|timed out/i,exit:/^Exit /,context:/context/i,provider:/HTTP|stream|provider/i}))
  if(pattern.test(s))return label;
 return 'other';
}
