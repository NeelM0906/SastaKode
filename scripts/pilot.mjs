// Local operator helper. The server stores only a one-way verifier.
import { mkdirSync,readFileSync,writeFileSync,lstatSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash,randomBytes } from 'node:crypto';
const dir=join(homedir(),'Library/Application Support/Sastakode Pilot');
const file=join(dir,'operator.key');
const site='https://sastakode-pilot.vercel.app';
process.umask(0o077);
const [action,...args]=process.argv.slice(2);
if (action==='setup'){
 mkdirSync(dir,{mode:0o700,recursive:true});
 try{writeFileSync(file,randomBytes(32).toString('hex'),{mode:0o600,flag:'wx'})}
 catch(e){if(e.code!=='EEXIST')throw e}
}
if(!lstatSync(file).isFile() || (lstatSync(file).mode & 0o077))throw Error('Operator key must be a private regular file');
const key=readFileSync(file,'utf8').trim();
if(!/^[a-f0-9]{64}$/.test(key))throw Error('Invalid operator key');
if(action==='setup')console.log(createHash('sha256').update(key).digest('hex'));
else if(action==='dashboard'){
 if(spawnSync('/usr/bin/pbcopy',[],{input:key}).status)throw Error('Clipboard unavailable');
 console.log('Paste the operator key to unlock the dashboard. Clear the clipboard after use.');
 spawnSync('/usr/bin/open',[site+'/admin.html']);
}else if(['status','initialize','pause','reconcile'].includes(action)){
 const res=await fetch(site+'/v1/admin/'+action,{method:'POST',headers:{authorization:'Bearer '+key,'content-type':'application/json'},body:'{}',redirect:'error',signal:AbortSignal.timeout(30000)});
 const data=await res.json().catch(()=>({}));
 if(!res.ok)throw Error('Administration request failed, HTTP '+res.status+' '+(data.error?.message||''));
 console.log(JSON.stringify(data,null,2));
}else throw Error('Use setup, dashboard, status, initialize, pause or reconcile.');
