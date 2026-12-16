import {put,get} from '@vercel/blob';
import {createHash} from 'node:crypto';
import {problem} from './store.js';
const digest=x=>createHash('sha256').update(x).digest('hex');
export const chunkSize=2*1024*1024;
const valid=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const key=h=>'pilot/dist/'+h+'.part';
const privateAccess={access:'private',useCache:false};
export async function download(store,token,hash){
 const state=await store.read();
 if(state.end<=Date.now()||!valid(token)||!state.users.some(u=>!u.disabled&&(u.tokenHash===digest(token)||(u.inviteHash===digest(token)&&(u.joined||u.expires>Date.now())))))throw problem(401,'An active invitation is required.');
 const dist=state.release;
 if(!dist)throw problem(404,'The installer is being prepared.');
 if(!hash)return dist;
 if(!valid(hash)||!dist.parts.includes(hash))throw problem(404,'Missing part.');
 const r=await get(key(hash),privateAccess);
 if(r?.statusCode!==200)throw problem(503,'Download temporarily unavailable.');
 const data=Buffer.from(await new Response(r.stream).arrayBuffer());
 if(digest(data)!==hash)throw problem(503,'Integrity check failed.');
 return data;
}
export async function distribute(store,action,b){
 if(action==='upload'){
  if(!valid(b.hash)||typeof b.data!=='string')throw problem(400,'Invalid part.');
  const data=Buffer.from(b.data,'base64');
  if(data.length>chunkSize||!data.length||digest(data)!==b.hash)throw problem(400,'Invalid checksum.');
  await put(key(b.hash),data,{access:'private',allowOverwrite:true,addRandomSuffix:false,contentType:'application/octet-stream'});
  return {ok:true};
 }
 const {parts,version,sha256,bytes}=b;
 if(!Array.isArray(parts)||parts.length>50||!parts.every(valid)||!valid(sha256)||!Number.isSafeInteger(bytes)||bytes<=0||parts.length!==Math.ceil(bytes/chunkSize)||typeof version!=='string'||!/^\d+\.\d+\.\d+$/.test(version))throw problem(400,'Invalid release.');
 const sum=createHash('sha256');
 let count=0;
 for(const part of parts){
  const result=await get(key(part),privateAccess);
  if(result?.statusCode!==200)throw problem(400,'Missing release data.');
  const data=Buffer.from(await new Response(result.stream).arrayBuffer());
  if(digest(data)!==part)throw problem(400,'Invalid release data.');
  sum.update(data);count+=data.length;
 }
 if(count!==bytes||sum.digest('hex')!==sha256)throw problem(400,'Release verification failed.');
 return store.change(s=>{
  s.previous=s.release;
  s.release={version,bytes,sha256,parts};
  return {version,bytes,sha256};
 });
}
