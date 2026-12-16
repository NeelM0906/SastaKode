import {blobStore, problem} from '../lib/store.js';
import {operator} from '../lib/policy.js';
import {inbox,signup,listRequests,sendInvite,address} from '../lib/access.js';

import {sender,beginSetup,verifySetup} from '../lib/mail.js';

async function payload(req){
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||'')) throw problem(415,'Expected JSON.');
 let raw=req.body;
 if(raw===undefined){
  raw='';
  req.setEncoding('utf8');
  for await(const chunk of req){
   raw+=chunk;
   if(raw.length>1024)throw problem(413,'Request too large.');
  }
 }
 try{
  const data=typeof raw==='string'||Buffer.isBuffer(raw)?JSON.parse(String(raw)):raw;
  if(!data||Array.isArray(data)||typeof data!=='object'||JSON.stringify(data).length>1024)throw Error();
  return data;
 }catch{throw problem(400,'Invalid request.')}
}
export function accessHandler(box,ledger,env,fetcher=fetch){
 return async(req,res)=>{
  const send=(body,status=200)=>{
   res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'private, no-store'});
   res.end(JSON.stringify(body));
  };
  try{
   if(req.method!=='POST')throw problem(405,'POST required.');
   if(req.headers['sec-fetch-site']==='cross-site')throw problem(403,'Submit from the website.');
   const body=await payload(req);
   if(body.action==='signup'){
    const ip=String(req.headers['x-vercel-forwarded-for']||req.socket?.remoteAddress||'unknown').split(',')[0];
    return send(await signup(box,body,ip));
   }
   const key=/^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization||'')?.[1];
   operator(env.PILOT_ADMIN_SHA256,key);
   const rows=await box.read();
   if(body.action==='setup'&&body.confirmed===true)
    return send(await beginSetup(box,key,address(body.email),String(body.username),fetcher));
   if(body.action==='verify')return send(await verifySetup(box,rows.mail,key,String(body.code),fetcher));
   const config=sender(rows.mail,key);
   if(body.action==='list')return send({requests:listRequests(rows,await ledger.read()),sender:config?.from||null,
    pendingSender:!config&&rows.mail&&Date.now()-rows.mail.created<86400000?rows.mail.address:null});
   const row=rows.requests.find(r=>r.id===body.id);
   if(!row)throw problem(404,'Request no longer available.');
   if(body.action==='send'&&body.confirmed===true)
    return send(await sendInvite(ledger,row,key,config,fetcher));
   if(body.action==='remove'){
    return send(await box.change(s=>{
     s.requests=s.requests.filter(r=>r.id!==row.id);
     return {ok:true};
    }));
   }
   throw problem(400,'Unknown action.');
  }catch(error){
   const status=error.public?error.status:error.status===409?409:503;
   send({error:error.public?error.message:status===409?'All seats are taken.':'Service unavailable. Please try again.'},status);
  }
 };
}
export default accessHandler(inbox,blobStore,process.env);
