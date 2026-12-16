import { session,runTurn } from './src/agent.js';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
const path=process.env.HOME+'/client-state.json';
const state=existsSync(path)?JSON.parse(readFileSync(path)):session();
try{
await runTurn(state,process.argv[2],{
  root:process.cwd(),config:{base:process.env.PILOT_URL,key:process.env.PILOT_TOKEN},signal:AbortSignal.timeout(298000),model:process.env.PILOT_MODEL,
  approve:async (_,meta)=>meta.name==='shell'?meta.args.command.trim()==='node smoke.mjs':['edit','batch_edit','create'].includes(meta.name),
  log:()=>{},write:s=>process.stdout.write(JSON.stringify({type:'text',part:{text:s}})+'\n'),
  onEvent:e=>{if(e.type==='toolEnd')console.log(JSON.stringify({type:'tool_use',name:e.name,ok:e.ok}))}
});
writeFileSync(path,JSON.stringify(state));
}catch(e){console.error(e.message.slice(0,160));process.exitCode=1}
