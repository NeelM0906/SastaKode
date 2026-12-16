import {createHash, createHmac, randomUUID} from 'node:crypto';
import {get, put, BlobPreconditionFailedError} from '@vercel/blob';
import {storage, storageTag, problem} from './store.js';
import {deliver} from './mail.js';
import {admin, log} from './policy.js';

const path='pilot/early-access-v1.json';
const options={access:'private',addRandomSuffix:false,contentType:'application/octet-stream'};
const sha=value=>createHash('sha256').update(value).digest('hex');
const hour=3600000;

// Keep public form traffic and addresses separate from the inference ledger.
export const inbox=storage(async()=>{
 const result=await get(path,{access:'private',useCache:false});
 if(!result)return {state:{v:1,revision:0,requests:[],rates:[]},etag:'new'};
 if(result.statusCode!==200)throw problem(503,'Inbox unavailable.');
 const bytes=Buffer.from(await new Response(result.stream).arrayBuffer());
 return {state:JSON.parse(bytes),etag:storageTag(result.blob.etag,bytes)};
},async(state,tag)=>{
 try{
  const guard=tag==='new'?{allowOverwrite:false}:{allowOverwrite:true,ifMatch:tag};
  await put(path,JSON.stringify(state),{...options,...guard});
  return true;
 }catch(error){
  if(error instanceof BlobPreconditionFailedError||(tag==="new"&&await get(path,{access:"private",useCache:false})))return false;
  throw error;
 }
});

export function address(value){
 const email=typeof value==='string'?value.trim().toLowerCase():'';
 const [user,host,...extra]=email.split('@');
 if(!user||user.length>64||extra.length||!host?.includes('.')||email.length>254||
    !/^[a-z0-9_+.'-]+$/.test(user)||user.startsWith('.')||user.endsWith('.')||user.includes('..')||
    !host.split('.').every(label=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)))
  throw problem(400,'Enter a valid email address.');
 return email;
}
export async function signup(box,input,ip,now=Date.now()){
 if(input.website)return {ok:true};
 const email=address(input.email);
 const key=sha(Math.floor(now/hour)+'/'+ip).slice(0,24);
 const known=state=>state.requests.some(row=>row.email===email);
 if(known(await box.read()))return {ok:true};
 return box.change(state=>{
  if(known(state))return {ok:true};
  state.rates=state.rates.filter(r=>r.at>now-hour);
  if(state.rates.length>=400||state.rates.filter(r=>r.key===key).length>=12)
   throw problem(429,'Too many requests. Please try again later.');
  if(state.requests.length>=5000)throw problem(503,'Signups are temporarily full.');
  state.rates.push({at:now,key});
  state.requests.push({id:randomUUID(),email,at:now});
  return {ok:true};
 });
}

export function listRequests(box,state,now=Date.now()){
 const byRequest=new Map(state.users.filter(u=>u.requestId).map(u=>[u.requestId,u]));
 return box.requests.map(row=>{
  const u=byRequest.get(row.id);
  const stage=!u?'pending':u.disabled?'revoked':u.joined?'active':
   Math.min(u.expires,state.end)<=now?'expired':u.sentAt?'sent':u.sendingUntil>now?'sending':u.mailFailed?'failed':'prepared';
  return {...row,stage,account:u?.id,sentAt:u?.sentAt,joined:u?.joined};
 }).reverse();
}

// An operator can reopen the same unsent invitation without storing the code in plaintext.
function codeFor(key,u){
 return createHmac('sha256',key).update('sastakode/invite/v1/'+u.requestId+'/'+u.id+'/'+u.expires).digest('hex');
}
export function prepare(state,id,key,now=Date.now()){
 if(state.paused||!state.start||state.end<=now)throw problem(409,'Start or resume the pilot first.');
 if(!state.release)throw problem(409,'Publish an installer first.');
 let u=state.users.find(row=>row.requestId===id);
 if(u&&(u.disabled||u.joined))throw problem(409,'This account is already active or revoked.');
 if(!u){
  const {invites}=admin(state,'issue',{count:1},now,true);
  u=state.users.find(row=>row.id===invites[0].id);
  u.requestId=id;
  u.expires=Math.min(u.expires,state.end);
  u.inviteHash=sha(codeFor(key,u));
 }else if(u.expires<=now){
  u.expires=Math.min(now+7*86400000,state.end);
  u.inviteHash=sha(codeFor(key,u));
  delete u.sentAt;
  delete u.sendingUntil;
  log(state,'renewed invitation',u.id);
 }
 const code=codeFor(key,u);
 if(u.inviteHash!==sha(code))throw problem(409,'This code was replaced. Use the replacement from Participants.');
 return {code,expires:u.expires,account:u.id};
}

export async function sendInvite(ledger,row,key,config,fetcher=fetch){
 if(!config)throw problem(409,'Connect a verified email sender before sending invitations.');
 const ticket=await ledger.change(state=>{
  const now=Date.now();
  const prior=state.users.find(u=>u.requestId===row.id);
  if(prior?.sentAt&&now<prior.expires)throw problem(409,'Invitation already sent.');
  if(prior?.sendingUntil>now)throw problem(409,'Invitation is being sent.');
  const invite=prepare(state,row.id,key,now);
  const user=state.users.find(u=>u.id===invite.account);
  user.sendingUntil=now+60000;
  return invite;
 });
 // External side effects must never run inside a retried ETag transaction.
 const url='https://sastakode.vercel.app/download.html';
 const until=new Date(ticket.expires).toUTCString();
 const text=[
  'You’re invited to Sastakode.',
  'Download the app and enter this private code to get started. Keep this email for updates.',
  url, ticket.code,
  'In Sastakode, open Settings, choose Sastakode Pilot and paste the same code.',
  'Activate by '+until+'. This invitation is for one person. The current build requires Apple silicon and macOS 13.5 or later.',
  'If you didn’t request access, ignore this email.'
 ].join('\n\n');
 let providerId;
 try{
  providerId=await deliver(fetcher,config,row.email,text);
 }catch{/* A manual retry reuses the same code and seat. */}
 const accepted=typeof providerId==='string'&&providerId.length>0;
 await ledger.change(state=>{
  const u=state.users.find(u=>u.id===ticket.account);
  if(!u||u.inviteHash!==sha(ticket.code))throw problem(409,'Account changed during sending. Review the participant.');
  delete u.sendingUntil;
  u.mailFailed=!accepted;
  if(accepted){u.sentAt=Date.now();u.mailId=providerId}
  log(state,accepted?'invite accepted by email provider':'invite send unconfirmed',u.id);
 });
 if(!accepted)throw problem(502,'Delivery unconfirmed. Check AgentMail before retrying to avoid a duplicate email. The seat is reserved.');
 return {ok:true};
}
