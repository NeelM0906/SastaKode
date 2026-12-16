import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {homedir} from 'node:os';
const key=readFileSync(join(homedir(),'Library/Application Support/Sastakode Pilot/operator.key'),'utf8').trim();
const version=JSON.parse(readFileSync('package.json')).version;
const data=readFileSync('.build/releases/Sastakode-'+version+'-arm64.zip');
const hash=x=>createHash('sha256').update(x).digest('hex');
const record={version,bytes:data.length,parts:[],sha256:hash(data)};
async function call(op,body){
 const r=await fetch('https://sastakode-pilot.vercel.app/v1/admin/'+op,{method:'POST',headers:{authorization:'Bearer '+key,'content-type':'application/json'},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(180000)});
 if(!r.ok)throw Error('Release '+op+' failed HTTP '+r.status);
 return r.json();
}
const size=2*1024*1024;
for(let i=0;i<data.length;i+=size){
 const chunk=data.subarray(i,i+size);
 record.parts.push(hash(chunk));
 if(!process.argv.includes('--existing')&&!(await call('upload',{hash:hash(chunk),data:chunk.toString('base64')})).ok)throw Error('Upload failed');
 console.log('Hashed part',record.parts.length);
}
const result=await call('publish',record);
if(result.sha256!==record.sha256)throw Error('Published checksum mismatch');
console.log(result);
