import { createHash } from 'node:crypto';
import { put, get, BlobPreconditionFailedError } from '@vercel/blob';
import { setTimeout as wait } from 'node:timers/promises';

const file = 'pilot/cohort-v1.json';
export const testing=file.includes("founding-qa");
const privateAccess = {access:'private'};
export function initial() {
 return {v:1, revision:0, seats:10, paused:true, start:0, end:0, limit:0, users:[], pending:[], history:[], audit:[]};
}
export function problem(status,message) { return Object.assign(Error(message),{status,public:true}) }

// A mutator can be retried on an ETag conflict. It must never call a provider,
// send a response, or make any other externally visible change.
export function storage(load,write,initialize) {
 async function read(){
  const value=await load();
  if(!value?.etag || value.state?.v!==1)throw problem(503,'Pilot storage unavailable.');
  return value;
 }
 return {initialize,read:async()=> (await read()).state,
 async change(mutate){
   for(let i=0;i<16;i++){
    const {state,etag}=await read();
    const result=mutate(state);
    state.revision++;
    if(await write(state,etag))return result;
    await wait(Math.min(400,15*(i+1)) * Math.random());
   }
   throw problem(503,'Ledger busy. Try again shortly.');
 }};
}

export const blobStore=storage(async()=>{
 const result=await get(file,{...privateAccess,useCache:false});
 if(result?.statusCode!==200)return null;
 const bytes=Buffer.from(await new Response(result.stream).arrayBuffer());
 return {state:JSON.parse(bytes),etag:storageTag(result.blob.etag,bytes)};
},async(state,etag)=>{
 try{
  await put(file,JSON.stringify(state),{...privateAccess,contentType:'application/octet-stream',allowOverwrite:true,addRandomSuffix:false,ifMatch:etag});
  return true;
 }catch(e){ if(e instanceof BlobPreconditionFailedError)return false; throw e; }
},async()=>{
 if(await get(file,{...privateAccess,useCache:false}))return;
 await put(file,JSON.stringify(initial()),{...privateAccess,allowOverwrite:false,addRandomSuffix:false,contentType:'application/octet-stream'});
});


// A compressed private GET can return a weak tag. Only promote it if the
// digest identifies these exact uncompressed bytes. Never do an unconditional write.
export function storageTag(tag,bytes){
 if(!tag)throw problem(503,'Storage version unavailable.');
 if(!tag.startsWith('W/'))return tag;
 const digest=createHash('md5').update(bytes).digest('hex');
 if(tag!=='W/"'+digest+'"')throw problem(503,'Storage version mismatch.');
 return '"'+digest+'"';
}
