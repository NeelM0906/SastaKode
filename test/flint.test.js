import {test} from 'node:test';
import assert from 'node:assert/strict';
import {flintWorkflow} from '../src/flint.js';
import {freeModels} from '../src/free.js';
import {tools} from '../src/tools.js';
import {session,runTurn} from '../src/agent.js';
const id=freeModels.flint;
const shell=list=>list.some(t=>t.function.name==='shell');
test('Flint stages file work without changing plan, shell requests or other models',()=>{
 for(const opts of [[id,'Fix this',true],[id,'Fix this using a shell command'],['other','Fix this'],[id,'Show Git history']])
  assert.equal(flintWorkflow(...opts),null);
 const f=flintWorkflow(id,'Fix this');
 assert(!shell(f.tools(tools,1)));assert(shell(f.tools(tools,5)));
 assert(!shell(f.tools(tools,6)));
 f.observe({function:{name:'edit'}},{content:'User declined.'},6);
 assert(!shell(f.tools(tools,7)));
 f.observe({function:{name:'edit'}},{content:'Saved a.js'},7);
 assert(shell(f.tools(tools,8)));
 assert(!shell(f.tools(tools.slice(0,3),8)));
});
test('an unoffered tool from the model is never executed',async()=>{
 let approvals=0;
 await assert.rejects(runTurn(session(),'Implement a feature',{model:id,signal:new AbortController().signal,approve:async()=>{approvals++;return false},
  generate:async()=>({role:'assistant',tool_calls:[{id:'s',function:{name:'shell',arguments:'{"command":"pwd"}'}}]})}),/unavailable tool/);
 assert.equal(approvals,0);
});
