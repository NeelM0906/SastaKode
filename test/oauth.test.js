import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {authorize} from '../src/oauth.js';
import {personal,freeModels} from '../src/free.js';
import {request,router} from '../src/provider.js';
import {Desktop} from '../src/desktop.js';

const key='sk-or-'+'a'.repeat(32);
test('real loopback callback rejects mismatched state and redeems the one valid code with its proof',async()=>{
 let auth,url,n=0;
 const result=await authorize({timeout:5000,open:async link=>{
   const u=new URL(link);auth=u.searchParams;
   assert.equal(u.origin+u.pathname,'https://openrouter.ai/auth');
   assert.equal(auth.get('code_challenge_method'),'S256');
   assert(!auth.has('code_verifier'));
   url=auth.get('callback_url');
   assert.equal((await fetch(url+'?state=bogus&code=private')).status,400);
   const r=await fetch(url+'?state='+auth.get('state')+'&code=single');
   assert.equal(r.status,200);
   assert(!(await r.text()).includes('single'));
 },fetcher:async (path,init)=>{
  n++;
  assert.equal(path,router+'/auth/keys');
  assert.equal(init.redirect,'error');
  const body=JSON.parse(init.body);
  assert.equal(body.code,'single');
  assert.equal(createHash('sha256').update(body.code_verifier).digest('base64url'),auth.get('code_challenge'));
  return Response.json({key});
 }});
 assert.equal(n,1);assert.equal(result,key);
 await assert.rejects(fetch(url));
});
test('cancel and timeout release the browser listener',async()=>{
 const cancel=new AbortController();
 let url;
 await assert.rejects(authorize({signal:cancel.signal,open:async link=>{
   url=new URL(link).searchParams.get('callback_url');cancel.abort()
 }}),/cancelled/);
 await assert.rejects(fetch(url));
 await assert.rejects(authorize({timeout:60,open:async()=>{}}),/expired/);
});
test('personal grants only reach free endpoints and cannot activate provider-paid fallback',async t=>{
 let n=0;
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  n++; assert.equal(url,router+'/chat/completions');
  const b=JSON.parse(opts.body);assert.equal(b.model,freeModels.flint);assert.equal(opts.redirect,'error');
  assert.deepEqual(b.provider,{allow_fallbacks:false,max_price:{prompt:0,completion:0,request:0},data_collection:'deny'});
  assert(!b.plugins&&!b.models);
  assert.equal(b.max_tokens,32000);
  return Response.json({});
 });
 for(const model of ['flash','openrouter/free','unknown:free','recursive/flint-v1.1'])
  await assert.rejects(request({base:personal,key},{model,messages:[]}),/curated/);
 await request({base:personal,key},{model:freeModels.flint,messages:[],max_tokens:64000,models:['paid'],plugins:[{}],provider:{allow_fallbacks:true}});
 assert.equal(n,1);
});
test('the web view cannot write an OAuth key and disconnect is scoped', async()=>{
 const calls=[],events=[];
 const db=new Desktop(':memory:',m=>events.push(m),async (...args)=>{calls.push(args)});
 try{
  await assert.rejects(db.handle({type:'settings',base:personal,key,model:freeModels.flint}),/sign-in/);
  await db.handle({type:'unlinkFree'});
  assert.deepEqual(calls,[[personal,'delete']]);
  assert(!JSON.stringify(events).includes(key));
 }finally{await db.close()}
});
test('desktop sign-in through the real callback saves a separate grant without exposing it in UI state',async()=>{
 const events=[], credentials=new Map([[router,'existing']]);
 let opens=0;
 const app=new Desktop(':memory:',event=>events.push(event),async(base,action,value)=>{
   if(action==='get')return credentials.get(base);
   if(action==='save')credentials.set(base,value);
   if(action==='delete')credentials.delete(base);
 },({signal})=>authorize({signal,timeout:5000,open:async link=>{
   opens++;
   const q=new URL(link).searchParams;
   const url=new URL(q.get('callback_url'));
   url.searchParams.set('state',q.get('state'));
   url.searchParams.set('code','test-code');
   await fetch(url);
 },fetcher:async()=>Response.json({key})}));
 try{
   await app.handle({type:'init'});
   await app.handle({type:'linkFree'});
   await app.handle({type:'linkFree'});
   await app.authorization;
   assert.equal(opens,1);
   assert(events.some(e=>e.type==='freeLink'&&e.connected));
   assert.equal(credentials.get(personal),key);
   await app.handle({type:'settings',base:personal,model:freeModels.flint});
   assert.equal(app.key,key);
   await app.handle({type:'unlinkFree'});
   assert(!app.key&&!credentials.has(personal));
   assert.equal(credentials.get(router),'existing');
   assert(!JSON.stringify(events).includes(key));
   assert(!JSON.stringify(app.meta('settings')).includes(key));
 }finally{await app.close()}
});
