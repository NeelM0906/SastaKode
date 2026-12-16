import {freeModels} from '../lib/free.js';
import {availability} from '../lib/pool.js';
import {distribute,download} from '../lib/dist.js';
import { getVercelOidcToken } from '@vercel/oidc';
import { blobStore, problem, testing } from '../lib/store.js';
import { admin,operator,status,usage,feedback,join } from '../lib/policy.js';
import { models } from '../lib/provider.js';
import { completion,reconcile,routes } from '../lib/gateway.js';

async function read(req,max){
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))throw problem(415,'Expected JSON.');
 if(Number(req.headers['content-length'])>max)throw problem(413,'Request too large.');
 let body=req.body;
 if(body===undefined){
  const chunks=[];let length=0;
  for await(const chunk of req){
   if((length+=chunk.length)>max)throw problem(413,'Request too large.');
   chunks.push(chunk);
  }
  body=Buffer.concat(chunks);
 }
 try{
  if(Buffer.isBuffer(body)||typeof body==='string')body=JSON.parse(body.toString());
  if(!body||typeof body!=='object'||Array.isArray(body)||Buffer.byteLength(JSON.stringify(body))>max)throw Error();
  return body;
 }catch{throw problem(400,'Malformed request.')}
}
export function handler(store,env,fetcher=fetch){
 return async(req,res)=>{
 const reply=(code,body)=>{
  if(res.destroyed)return;
  if(res.headersSent)return res.end('data: '+JSON.stringify(body)+'\n\n');
  res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'private, no-store'});
  res.end(JSON.stringify(body));
 };
 const send=body=>reply(200,body);
 try{
 const url=new URL(req.url,'https://local.invalid');
 const path=url.pathname==='/api/pilot'?url.searchParams.get('operation')||'':url.pathname.replace(/^\/v1\//,'');
 const bearer=/^Bearer ([0-9a-f]{64})$/.exec(req.headers.authorization||'')?.[1];
 const providers=routes(env);
 if(!providers.Vercel && env.VERCEL==='1'){
  const token=await getVercelOidcToken().catch(()=>null);
  if(token)providers.Vercel=routes({VERCEL_OIDC_TOKEN:token}).Vercel;
 }
 const post=req.method==='POST';
 if(!post&&req.method!=='GET')throw problem(405,'Method not allowed.');
 if(!post&&path==='health')return send({service:'sastakode',version:'0.4.0'});
 if(post&&path.startsWith('admin/')){
  operator(env.PILOT_ADMIN_SHA256,bearer);
  const op=path.slice(6),b=await read(req,op==='upload'?3100000:4096);
  if(op==='upload'||op==='publish')return send(await distribute(store,op,b));
  if(op==='initialize')await store.initialize();
  if(['initialize','status'].includes(op))return send({testing,freeQuota:await availability(env.OPENROUTER_FREE_API_KEY,fetcher),...status(await store.read()),providers:Object.keys(providers),provider:env.PILOT_PROVIDER||Object.keys(providers)[0]||null});
  if(op==='reconcile')return send(await reconcile(store,providers,fetcher));
  const freeOK=(op==='resume'||(op==='configure'&&b.freeEnabled))&&
    (await availability(env.OPENROUTER_FREE_API_KEY,fetcher))?.limit>=1000;
  return send(await store.change(s=>admin(s,op,b,Date.now(),env.PILOT_PROVIDER?Object.hasOwn(providers,env.PILOT_PROVIDER):Object.keys(providers).length>0,freeOK)));
 }
 if(post&&path==='redeem'){
  const {invite}=await read(req,512);
  if(!/^[0-9a-f]{64}$/.test(invite)||typeof invite!=='string')throw problem(401,'Invalid invitation.');
  return send(await store.change(s=>join(s,invite,Date.now())));
 }
 if(!bearer)throw problem(401,'Sign in to the pilot.');
 if(!post&&path==='release')return send(await download(store,bearer));
 if(!post&&path.startsWith('part/')){
  const bytes=await download(store,bearer,path.slice(5));
  res.writeHead(200,{'Content-Type':'application/octet-stream','Cache-Control':'private, no-store'});
  return res.end(bytes);
 }
 if(!post&&path==='usage'){
  const {id,end,paused}=usage(await store.read(),bearer,Date.now());
  return send({id,end,paused});
 }
 if(!post&&path==='models'){
  const state=await store.read();
  usage(state,bearer,Date.now());
  // Public names only. Which supplier serves each one is an operator detail.
  const allowed=[...(state.limit>0?Object.keys(models):[]),...(state.freeEnabled&&env.OPENROUTER_FREE_API_KEY?Object.keys(freeModels):[])];
  return send({object:'list',data:allowed.map(id=>({id,object:'model',owned_by:'sastakode'}))});
 }
 if(post&&path==='feedback'){
  const {rating}=await read(req,256);
  return send(await store.change(s=>feedback(s,bearer,rating,Date.now())));
 }
 if(post&&path==='chat/completions'){
   // Recover a previous broken stream before deciding on the next reservation.
   const s=await store.read();
   const user=usage(s,bearer,Date.now());
   if(user.held&&s.pending.some(r=>r.id===user.id&&r.generation&&Date.now()-r.started>=240000))
    await reconcile(store,providers,fetcher);
   return await completion(store,bearer,await read(req,1500000),res,providers,env.PILOT_PROVIDER,fetcher,env.OPENROUTER_FREE_API_KEY);
 }
 throw problem(404,'Unknown operation.');
 }catch(e){
  const code=Number.isInteger(e.status)&&e.status>=400&&e.status<=599?e.status:503;
  const message=e.public?e.message:({400:'Unsupported request.',401:'Invalid or expired access.',402:'Pilot limit reached.',403:'Access disabled or expired.',409:'Invitation already used or wave full.',429:'Please wait before trying again.'})[code]||'Gateway unavailable. Check status before retrying.';
  reply(code,{error:{message}});
 }
 };
}
export default handler(blobStore,process.env);
