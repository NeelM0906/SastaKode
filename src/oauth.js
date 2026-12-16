import {createServer} from 'node:http';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {once} from 'node:events';
import {createProof,callbackCode} from './pkce.js';

const openBrowser = url => promisify(execFile)('/usr/bin/open', [url]);
export async function authorize({signal,open=openBrowser,fetcher=fetch,timeout=180000} = {}) {
  const proof=createProof();
  const deadline=AbortSignal.timeout(timeout);
  const stop=signal?AbortSignal.any([deadline,signal]):deadline;
  stop.throwIfAborted();
  const server=createServer({maxHeaderSize:8192,requestTimeout:10000});
  const {promise,resolve,reject}=Promise.withResolvers();
  let consumed=false;
  server.listen(0,'127.0.0.1');
  try {
    await once(server,'listening',{signal:stop});
    const host='127.0.0.1:'+server.address().port;
    const callback='http://'+host+'/callback';
    const auth=new URL('https://openrouter.ai/auth');
    auth.search=new URLSearchParams({callback_url:callback,state:proof.state,code_challenge:proof.challenge,
      code_challenge_method:'S256',key_label:'Sastakode Free',limit:'0.01'});
    server.on('request',(req,res)=>{
      res.setHeader('Cache-Control','no-store');
      res.setHeader('Referrer-Policy','no-referrer');
      res.setHeader('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'");
      res.setHeader('Content-Type','text/plain; charset=utf-8');
      res.setHeader('Connection','close');
      try {
        if(consumed||req.method!=='GET'||req.headers.host!==host||!req.url.startsWith('/callback?'))throw Error();
        const code=callbackCode('http://'+host+req.url,callback,proof.state);
        if(code.length>2048||/\s/.test(code))throw Error();
        consumed=true;
        res.end('Return to Sastakode to check your connection. You can close this tab.',()=>resolve(code));
      }catch{res.writeHead(400);res.end('Invalid or expired sign-in. Return to Sastakode.')}
    });
    const cancel=()=>reject(Error('Sign-in cancelled or expired.'));
    stop.addEventListener('abort',cancel,{once:true});
    let code;
    try {
      code=await Promise.race([promise,Promise.resolve().then(()=>open(auth.href)).then(()=>promise)]);
    } finally {stop.removeEventListener('abort',cancel)}
    const result=await fetcher('https://openrouter.ai/api/v1/auth/keys',{
      method:'POST',headers:{'Content-Type':'application/json'},redirect:'error',
      body:JSON.stringify({code,code_verifier:proof.verifier,code_challenge_method:'S256'}),
      signal:AbortSignal.any([stop,AbortSignal.timeout(20000)])});
    if(!result.ok)throw Error();
    const {key}=await result.json();
    if(typeof key!=='string'||!/^sk-or-[A-Za-z0-9_-]{16,255}$/.test(key))throw Error();
    stop.throwIfAborted();
    return key;
  }catch{
    throw Error(stop.aborted?'Sign-in cancelled or expired.':'Could not link OpenRouter. Please retry.');
  }finally{
    server.close();
    server.closeAllConnections();
  }
}
