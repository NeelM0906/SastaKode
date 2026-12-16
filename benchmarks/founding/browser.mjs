import {chromium} from '../../.build/founding/web/node_modules/playwright/index.mjs';
import {handler} from '../../cloud/api/pilot.js';
import {storage,initial} from '../../cloud/lib/store.js';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {randomBytes,createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {homedir} from 'node:os';
import assert from 'node:assert/strict';
const live=process.argv.includes('--download');
const key=randomBytes(32).toString('hex');
let s=initial();
const store=storage(async()=>({state:structuredClone(s),etag:String(s.revision)}),async(v,tag)=>{
 if(String(s.revision)!==tag)return false;s=v;return true;
});
const api=handler(store,{PILOT_ADMIN_SHA256:createHash('sha256').update(key).digest('hex'),OPENROUTER_API_KEY:'mock'},()=>{throw Error('No provider calls')});
const server=createServer((req,res)=>{
 if(req.url.startsWith('/v1/'))return api(req,res);
 if(/^\/(admin.html|admin.js|logo.svg|style.css)$/.test(req.url)){
 res.setHeader('Content-Type',({'js':'text/javascript',html:'text/html',svg:'image/svg+xml',css:'text/css'})[req.url.split('.')[1]]);
 return res.end(readFileSync('cloud/public'+req.url))}
 res.writeHead(404);res.end();
});
server.listen(0,'127.0.0.1');await once(server,'listening');
const browser=await chromium.launch();
try{
 const p=await browser.newPage({viewport:{width:1200,height:860}});
 p.setDefaultTimeout(8000);
 const errors=[];
 p.on('pageerror',e=>errors.push(e.name));
 p.on('dialog',d=>d.accept(d.type()==='prompt'?'10':undefined));
 await p.goto('http://127.0.0.1:'+server.address().port+'/admin.html');
 await p.fill('#secret',key);await p.click('#unlock button');await p.waitForSelector('#desk');
 await p.selectOption('#wave','100');await p.fill('#budget','50');await p.click('#limits button');
 await p.click('#pause');await p.click('#invite');await p.waitForSelector('#codes');
 assert.equal(s.seats,100);assert.equal(s.users.length,10);
 await p.click('#dismiss');await p.click('button[data-op=revoke]');await p.waitForSelector('#users td:text("revoked")');
 await p.click('#pause');await p.waitForSelector('#state:text("Paused")');
 await p.screenshot({path:'.build/founding/dashboard.png'});
 await p.click('#lock');await p.waitForSelector('#login');
 console.log('Browser passed login, spending, 100-seat selection, issuance, revocation, pause, lock');
 if(live){
  const {invite}=JSON.parse(readFileSync(homedir()+'/Library/Application Support/Sastakode Pilot/qa.json'));
  const site='https://sastakode-pilot.vercel.app/';
  await p.goto(site);
  assert.equal(p.url(),site);
  await p.fill('#invite',invite);
  const pending=p.waitForEvent('download',{timeout:180000});
  await p.click('button');
  const result=await pending;
  const hash=x=>createHash('sha256').update(x).digest('hex');
  assert(hash(readFileSync(await result.path()))===hash(readFileSync('.build/releases/Sastakode-0.3.0-arm64.zip')));
  console.log('Verified private installer via browser');
 }
 assert.deepEqual(errors,[]);
}finally{await browser.close();server.close();}
