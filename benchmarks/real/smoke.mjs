import { createServer } from 'node:http';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import {attempt} from './isolated.mjs';
const mock=createServer(async(req,res)=>{
 let s=''; for await(const chunk of req)s+=chunk;
 const b=JSON.parse(s);
 const out={id:'local',object:'chat.completion.chunk',model:b.model,choices:[{index:0,delta:{role:'assistant',content:'OK'},finish_reason:'stop'}],usage:{prompt_tokens:50,completion_tokens:2,cost:0}};
 res.writeHead(200,{'Content-Type':'text/event-stream'});res.end('data: '+JSON.stringify(out)+'\n\ndata: [DONE]\n\n');
});
mock.listen(0,'127.0.0.1'); await once(mock,'listening');
const row=JSON.parse(readFileSync('.build/real/schedule.json')).find(r=>r.task==='datadog-lambda-python');
for(const agent of ['sastakode','opencode','control']){
 const r=await attempt({...row,agent,pair:'mock'},mock.address().port,'test',true,8192);
 if(r.code!==0||r.bytes)throw Error(JSON.stringify(r));
 console.log(agent,'clean');
}
mock.close();
