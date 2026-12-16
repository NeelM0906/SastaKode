import {poolInfo} from './pool.js';
import { randomBytes,createHash,timingSafeEqual } from 'node:crypto';
import { issue,redeem,revoke,authenticate } from './accounts.js';
import { reserve,settle } from './limits.js';
import { outcome,totals } from './outcomes.js';
import { record,report } from './cohort.js';
import { problem } from './store.js';
const DAY=86400000;
const digest=token=>createHash('sha256').update(token).digest('hex');
export function operator(hash,key){
 if(!/^[a-f0-9]{64}$/.test(hash||'')||!key||!timingSafeEqual(Buffer.from(hash),Buffer.from(digest(key))))throw problem(401,'Operator authentication required.');
}
function ensure(ok,message){if(!ok)throw problem(400,message)}
const active=u=>!u.disabled;
const held=(state,id)=>state.pending.reduce((s,r)=>s+(!id||r.id===id?r.hold:0),0);
const spent=s=>s.users.reduce((n,u)=>n+u.spent,0);
export function status(s){
 const now=Date.now();
 return {free:poolInfo(s,now),release:s.release?.version,sha256:s.release?.sha256,seats:s.seats,revision:s.revision,paused:s.paused,start:s.start,end:s.end,
  limit:s.limit,spent:spent(s),held:held(s),active:s.users.filter(u=>active(u)&&u.joined).length,
  outcomes:totals(s.users),models:report(s.users),audit:s.audit,
  pending:s.pending.map(({ticket,id,provider,model,started,hold,generation})=>({ticket,id,provider,model,started,hold,canLookup:!!generation})),
  users:s.users.map(u=>({id:u.id,joined:u.joined,expires:u.expires,spent:u.spent,limit:u.limit,held:held(s,u.id),last:u.last,
    state:u.disabled?'revoked':u.joined?'active':now>=u.expires?'expired':'invited',errors:u.errors||0,
    calls:report([u]).reduce((n,r)=>n+r.calls,0),outcomes:totals([u])}))};
}
export function log(s,action,id,amount){
 s.audit.unshift({action,at:Date.now(),id,amount});
 s.audit.length=Math.min(s.audit.length,60);
}
export function admin(s,action,b,now,available,freeAvailable=false){
 let result={ok:true};
 const u=s.users.find(u=>u.id===b.id);
 switch(action){
 case 'pause':s.paused=true;break;
 case 'configure':
  ensure([10,30,100].includes(b.seats)&&b.seats>=s.users.filter(active).length,'Invalid wave size.');
  ensure(Number.isSafeInteger(b.limit)&&b.limit>=spent(s)+held(s)&&b.limit<=500000000,'Invalid total budget.');
  if(b.freeEnabled!==undefined){
   ensure(typeof b.freeEnabled==='boolean'&&(!b.freeEnabled||freeAvailable),'Free pool key unavailable.');
   s.freeEnabled=b.freeEnabled;
  }
  ensure(!s.freeEnabled||b.seats===10,'Free pool requires the ten-seat wave.');
  s.limit=b.limit;s.seats=b.seats;break;
 case 'resume':
  ensure(b.confirmed===true&&((available&&s.limit>spent(s)+held(s))||(s.freeEnabled&&freeAvailable&&s.seats===10)),'Check provider, spending limit and confirmation.');
  if(!s.start){s.start=now;s.end=now+30*DAY}
  ensure(now<s.end,'Cohort ended.');
  s.paused=false;break;
 case 'issue': {
  ensure(s.end>now&&!s.paused,'Start the cohort before issuing invitations.');
  const count=b.count??1;
  ensure(Number.isInteger(count)&&count>0&&count<=100&&s.users.length+count<=300,'Invalid invitation count.');
  const invites=[];
  for(let i=0;i<count;i++){
   const pair=issue(s,now);
   Object.assign(s.users.at(-1),{limit:5000000,spent:0});
   invites.push(pair);
  }
  result={invites};break;
 }
 case 'revoke':ensure(!!u,'Unknown account.');revoke(s,u.id);break;
 case 'reissue':{
  ensure(u&&!u.disabled&&now<s.end,'Unavailable account.');
  const invite=randomBytes(32).toString('hex');
  Object.assign(u,{inviteHash:digest(invite),expires:Math.min(s.end,now+7*DAY),tokenHash:null,joined:null});
  result={invites:[{id:u.id,invite}]};break;
 }
 case 'allowance':
  ensure(u&&Number.isSafeInteger(b.limit)&&b.limit>=u.spent+held(s,u.id)&&b.limit<=5000000,'Invalid account budget.');
  u.limit=b.limit;break;
 case 'resolve':{
  const r=s.pending.find(r=>r.ticket===b.ticket);
  ensure(r&&now-r.started>=5*60000&&b.confirmed===true&&Number.isSafeInteger(b.amount)&&b.amount>=0&&b.amount<=100000000,'Only manually verified stale holds can be settled.');
  settle(s,r.ticket,b.amount);log(s,'manual settlement',r.id,b.amount);return result;
 }
 default:throw problem(404,'Unknown operation.');
 }
 log(s,action,u?.id,action==='issue'?result.invites.length:['allowance','configure'].includes(action)?b.limit:undefined);
 return result;
}
export function join(s,invite,now){
 if(s.paused)throw problem(503,'Invitations are paused.');
 const value=redeem(s,invite,now);
 log(s,'joined',value.id);
 return value;
}
export function usage(s,key,now){
 const {id,spent,limit}=authenticate(s,key,now);
 return {id,spent,held:held(s,id),limit,end:s.end,paused:s.paused};
}
export function feedback(s,key,rating,now){
 const {id}=authenticate(s,key,now);
 outcome(s.users.find(u=>u.id===id),rating,now);
 return {ok:true};
}
export function begin(s,key,alias,provider,hold,now){
 const u=authenticate(s,key,now);
 if(s.free?.active?.[u.id]?.until>now||s.free?.waiting?.some(w=>w.id===u.id&&w.until>now)||s.pending.length+poolInfo(s,now).running>=8)
  throw problem(429,'Please wait before trying again.');
 return reserve(s,u.id,alias,provider,hold,now);
}
export function finish(s,ticket,usage,ok,now){
 const charged=Math.ceil(usage.cost*1e6);
 const row=settle(s,ticket,charged);
 const u=s.users.find(u=>u.id===row.id);
 u.last=now;
 if(!ok)u.errors=(u.errors||0)+1;
 record(u,row.model,row.provider,usage,now-row.started,now);
 if(charged>row.hold)log(s,'overrun paused',u.id,charged);
}
