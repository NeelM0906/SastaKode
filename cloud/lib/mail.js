import {createCipheriv,createDecipheriv,createHmac,randomBytes,randomUUID} from 'node:crypto';
import {problem} from './store.js';

// Only a signed-in operator holds the key needed to decrypt this credential.
const derive=key=>createHmac('sha256',key).update('sastakode/agentmail/v1').digest();
function seal(key,address,secret){
 const iv=randomBytes(12);
 const cipher=createCipheriv('aes-256-gcm',derive(key),iv);
 cipher.setAAD(Buffer.from(address));
 const bytes=Buffer.concat([cipher.update(secret,'utf8'),cipher.final()]);
 return Buffer.concat([iv,cipher.getAuthTag(),bytes]).toString('base64');
}
function unseal(key,{address,encrypted}){
 const data=Buffer.from(encrypted,'base64');
 const cipher=createDecipheriv('aes-256-gcm',derive(key),data.subarray(0,12));
 cipher.setAAD(Buffer.from(address));
 cipher.setAuthTag(data.subarray(12,28));
 return Buffer.concat([cipher.update(data.subarray(28)),cipher.final()]).toString();
}
async function post(fetcher,path,token,body){
 const headers={'Content-Type':'application/json'};
 if(token)headers.Authorization='Bearer '+token;
 return fetcher('https://api.agentmail.to/v0/'+path,{
  method:'POST',redirect:'error',signal:AbortSignal.timeout(12000),headers,body:JSON.stringify(body)
 });
}

export async function beginSetup(box,key,email,username,fetcher=fetch){
 if(!/^sastakode(?:-[a-z0-9]{2,16})?$/.test(username))throw problem(400,'Choose a Sastakode sender name.');
 const id=randomUUID();
 await box.change(s=>{
  if(s.mail?.verified||s.setup?.until>Date.now())throw problem(409,'Sender already connected or setup in progress.');
  if(s.mail&&Date.now()-s.mail.created<86400000)throw problem(409,'Use the verification code from your email.');
  s.setup={id,until:Date.now()+60000};
 });
 try{
  const res=await post(fetcher,'agent/sign-up',null,{human_email:email,username,source:'sastakode-admin'});
  if(!res.ok)throw problem(400,res.status===429?'Too many attempts. Try later.':'AgentMail declined setup. Check your email or try another sender name.');
  const {inbox_id,api_key}=await res.json();
  if(inbox_id!==username+'@agentmail.to'||!api_key)throw problem(409,'Check the account in the AgentMail console.');
  const encrypted=seal(key,inbox_id,api_key);
  await box.change(s=>{
   if(s.setup?.id!==id||s.mail?.verified)throw problem(409,'Refresh and check the sender.');
   s.mail={address:inbox_id,encrypted,created:Date.now(),verified:false};
   delete s.setup;
  });
  return {ok:true};
 }catch(error){
  await box.change(s=>{if(s.setup?.id===id)delete s.setup});
  throw error;
 }
}

export async function verifySetup(box,mail,key,code,fetcher=fetch){
 if(!mail||mail.verified||!/^\d{6}$/.test(code))throw problem(400,'Enter the six-digit verification code.');
 const response=await post(fetcher,'agent/verify',unseal(key,mail),{otp_code:code});
 if(!response.ok||!(await response.json()).verified)throw problem(400,'Verification failed. Check the code and try again.');
 await box.change(s=>{
  if(s.mail?.encrypted!==mail.encrypted)throw problem(409,'Sender changed. Refresh the page.');
  s.mail.verified=true;
 });
 return {ok:true};
}

export function sender(mail,key){
 if(!mail?.verified)return null;
 return {from:mail.address,token:unseal(key,mail)};
}

export async function deliver(fetcher,config,email,text){
 const res=await post(fetcher,'inboxes/'+encodeURIComponent(config.from)+'/messages/send',config.token,{
  to:[email],subject:'Your Sastakode invitation',text
 });
 if(res.ok)return (await res.json()).message_id;
}
