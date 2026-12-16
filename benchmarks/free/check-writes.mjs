// Infrastructure check only. No model calls, grading, network, or upstream fixes.
import {invoke} from '../../.build/free/additional-isolated.mjs';
import {mkdtempSync,realpathSync,rmSync,cpSync,mkdirSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';
const root=realpathSync(mkdtempSync(join(tmpdir(),'sastakode-write-test-')));
try{
 const work=join(root,'work');
 mkdirSync(work);
 cpSync('.build/free/additional',join(root,'src'),{recursive:true});
 for(const f of ['package.json','node_modules/diff','node_modules/eventsource-parser'])cpSync(f,join(root,f),{recursive:true});
 const proc=await invoke(root,process.execPath,['--input-type=module','-e',`
   import {runTurn,session} from '../src/agent.js';
   const actions=[
    ['create',{path:'sample.txt',content:'before'}],
    ['read',{path:'sample.txt'}],
    ['edit',{path:'sample.txt',before:'before',after:'after'}],
    ['batch_edit',{edits:[{path:'sample.txt',before:'after',after:'checked'}]}]
   ];
   await runTurn(session(),'Implement a change',{
    root:process.cwd(),model:'recursive/flint-v1.1:free',config:{base:'http://127.0.0.1/v1'},signal:AbortSignal.timeout(10000),
    approve:async(_,meta)=>['shell','edit','batch_edit','create'].includes(meta.name),
    generate:async()=>{
      if(!actions.length)return {role:'assistant',content:'done'};
      const [name,args]=actions.shift();
      return {role:'assistant',tool_calls:[{id:'call'+actions.length,type:'function',function:{name,arguments:JSON.stringify(args)}}]};
    },
    onEvent:e=>{if(e.type==='toolEnd')console.log(e.name,e.ok)}
   });
 `],0,{},20000);
 console.log(proc.output);
 assert.equal(proc.code,0,proc.error.slice(-200));
 assert.equal(readFileSync(join(work,'sample.txt'),'utf8'),'checked');
}finally{rmSync(root,{recursive:true,force:true})}
