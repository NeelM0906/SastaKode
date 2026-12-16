// Local compatibility test only. Sentinel strings are invented. No live model or grader.
import {createServer} from 'node:http';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import {attempt} from './isolated.mjs';
const modelId='recursive/flint-v1.1:free';
const checks=[];
for(const agent of ['opencode','sastakode']){
 const row={task:'django__django-14733',pair:'audit-transport',agent,modelId,prompt:'Inspect README.rst to check the instructions for implementing a fix. Leave files unchanged.'};
 const token=randomUUID();
 let calls=0;
 const check={agent};
 const server=createServer(async(req,res)=>{
  if(req.headers.authorization!=='Bearer '+token||req.url!=='/v1/chat/completions'){res.writeHead(403);res.end();return}
  let raw='';for await(const part of req)raw+=part;
  const b=JSON.parse(raw);
  calls++;
  if(calls===1){
   check.tools=b.tools.map(t=>t.function.name);
   check.requestFields=Object.keys(b);check.max=b.max_tokens;check.sdk=req.headers['user-agent']?.slice(0,130);
  }else{
   const prior=b.messages.findLast(m=>m.role==='assistant');
   const returned=b.messages.findLast(m=>m.role==='tool');
   check.toolResultReceived=!!returned?.content&&JSON.stringify(returned.content).includes('Django');
   check.assistantKeys=Object.keys(prior||{});
   check.returnedState=['reasoning','reasoning_content','reasoning_details'].filter(k=>JSON.stringify(prior?.[k]??'').includes('audit-state'));
  }
  const name='read';
  const args=agent==='opencode'?{filePath:'README.rst',limit:8}:{path:'README.rst',end:8};
  const delta=calls===1?{role:'assistant',reasoning:'audit-state',reasoning_content:'audit-state',
   reasoning_details:[{index:0,type:'reasoning.text',format:'unknown',text:'audit-state'}],
   tool_calls:[{index:0,type:'function',id:'call_probe',function:{name,arguments:JSON.stringify(args)}}]}:{role:'assistant',content:'Done.'};
  const chunk=(change,finish_reason)=>'data: '+JSON.stringify({model:modelId,object:'chat.completion.chunk',id:'probe',created:1,
   choices:[{index:0,delta:change,finish_reason}],usage:{prompt_tokens:5,completion_tokens:2,total_tokens:7,cost:0}})+'\n\n';
  res.writeHead(200,{'content-type':'text/event-stream'});
  res.end(chunk(delta,null)+chunk({},calls===1?'tool_calls':'stop')+'data: [DONE]\n\n');
 });
 server.listen(0,'127.0.0.1');await once(server,'listening');
 try{
  const result=await attempt(row,server.address().port,token,true);
  Object.assign(check,{calls,exit:result.code,operations:result.toolNames,errors:result.errors});
  checks.push(check);console.log(check);
 }finally{server.close()}
}
writeFileSync('benchmarks/native/transport.json',JSON.stringify(checks,null,2)+'\n');
