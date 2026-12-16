'use strict';
const $=q=>document.querySelector(q);
let credential='',state,working=false,timer;
const usd=micros=>'$'+(micros/1e6).toFixed(micros&&micros<10000?5:2);
const date=n=>n?new Date(n).toLocaleString():'—';
const escapeText=x=>String(x??'').replace(/[&<>"']/g,ch=>'&#'+ch.charCodeAt(0)+';');
const cmd=(action,id,title)=>'<button data-op="'+action+'" data-id="'+escapeText(id)+'">'+title+'</button>';
function table(selector,heads,rows,empty,actions){
 const target=$(selector);
 target.innerHTML=rows.length?'<table><thead><tr>'+heads.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+rows.map((row,i)=>'<tr>'+row.map(v=>'<td>'+escapeText(v)+'</td>').join('')+(actions?'<td>'+actions(i)+'</td>':'')+'</tr>').join('')+'</tbody></table>':'<p class="muted">'+empty+'</p>';
}
function participants(){
 const q=$('#search').value.trim().toLowerCase();
 const emails=new Map(requests.map(r=>[r.account,r.email]));
 const list=state.users.filter(u=>(u.id+' '+u.state+' '+(emails.get(u.id)||'')).includes(q));
 table('#users',['Account','State','Calls','Spent','Held','Limit','Errors','Last request','Actions'],list.map(u=>[emails.get(u.id)||u.id.slice(0,10),u.state,u.calls,usd(u.spent),usd(u.held),usd(u.limit),u.errors,date(u.last)]),'No matching participants.',i=>{
  const u=list[i];return u.state==='revoked'?'':cmd('allowance',u.id,'Limit')+' '+cmd('reissue',u.id,'Replace')+' '+cmd('revoke',u.id,'Revoke')
 });
}
function render(s){
 state=s;
 $('#desk').hidden=$('#lock').hidden=false;$('#login').hidden=true;
 $('#state').textContent=s.paused?'Paused':s.end<Date.now()?'Ended':'Active';
 $('#pause').textContent=s.paused?(s.start?'Resume':'Start pilot'):'Pause immediately';
 $('#pause').className=s.paused?'primary':'negative';
 const ready=s.freeQuota?.limit>=1000;
 $('#shared').checked=s.free.enabled;
 $('#shared').disabled=!ready&&!s.free.enabled;
 $('#freeStats').innerHTML=[['Pool attempts',s.free.used+' / 1,000'],['Shared',s.free.shared+' / 200'],['Finishing',s.free.finish+' / 100'],['Provider left',s.freeQuota?.remaining??'Unknown']].map(([label,v])=>'<article><small>'+label+'</small><div class="number">'+escapeText(v)+'</div></article>').join('');
 $('#freeInfo').textContent=(s.free.enabled?'Enabled':'Disabled')+' · '+s.free.models.join(', ')+' · '+s.free.running+' running. Ten seats, 70 reserved starts each per UTC day. Provider quota includes usage outside this pilot.'+(ready?'':' A verified 1,000-request account is required.');
 $('#pause').disabled=s.paused&&((s.end&&s.end<Date.now())||(!(s.free.enabled&&ready)&&(!s.provider||s.limit<=s.spent+s.held)));
 $('#period').textContent=(s.testing?'Test ledger · ':'')+(s.start?'Ends '+date(s.end):'Awaiting activation')+' · '+(s.free.enabled&&s.limit===0?'Shared free pool':s.provider||'No provider configured')+' · Updated '+date(Date.now());
 $('#wave').value=s.seats;$('#budget').value=s.limit/1e6;
 $('#invite').disabled=s.paused||s.end<Date.now()||s.users.filter(u=>u.state!=='revoked').length>=s.seats;
 $('#limitInfo').textContent='Up to '+usd(Math.min(s.limit,s.seats*5000000))+' for this wave. Pausing blocks new requests. In-flight charges can still settle.';
 const seatsTaken=s.users.filter(u=>u.state!=='revoked').length;
 const stats=s.free.enabled&&s.limit===0?
  [['Activated',s.active+' / '+s.seats],['Open seats',Math.max(0,s.seats-seatsTaken)],['Free requests today',s.free.used+' / 1,000'],['Running now',s.free.running]]:
  [['Activated',s.active+' / '+s.seats],['Spent',usd(s.spent)],['Reserved',usd(s.held)],['Remaining',usd(Math.max(0,s.limit-s.spent-s.held))]];
 $('#stats').innerHTML=stats.map(([k,v])=>'<article><small>'+k+'</small><div class="number">'+escapeText(v)+'</div></article>').join('');
 table('#models',['Model','Provider','Calls','Input','Cached','Output','Mean time','Charges'],s.models.map(m=>[m.model,m.provider,m.calls,m.input.toLocaleString(),m.cached.toLocaleString(),m.output.toLocaleString(),(m.meanMs/1000).toFixed(1)+' s',usd(m.cost*1e6)]),'No calls yet.');
 $('#feedback').innerHTML=Object.entries(s.outcomes).filter(([k,v])=>v||['helpful','partial','missed'].includes(k)).map(([k,v])=>'<span class="pill">'+escapeText(k)+' · '+escapeText(v)+'</span>').join('');
 participants();
 table('#pending',['Account','Model','Started','Held','Receipt','Action'],s.pending.map(p=>[p.id.slice(0,10),p.model,date(p.started),usd(p.hold),p.canLookup?'Available for lookup':'Pending']),'No outstanding reservations.',i=>Date.now()-s.pending[i].started>300000?cmd('resolve',s.pending[i].ticket,'Settle manually'):'');
 table('#audit',['Time','Operation','Account','Value'],s.audit.map(a=>[date(a.at),a.action,a.id?.slice(0,10),a.amount==null?'':a.action==='issue'?a.amount:usd(a.amount)]),'No operations recorded.');
 $('#version').textContent=s.release?'Mac release '+s.release+' · SHA-256 '+s.sha256:'No installer published.';
}
async function api(op,body={}){
 const r=await fetch('/v1/admin/'+op,{method:'POST',headers:{Authorization:'Bearer '+credential,'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error',cache:'no-store'});
 const a=await r.json();
 if(!r.ok)throw Error(a.error?.message||'Request failed');
 return a;
}
async function run(op='status',body={}){
 if(working)return;
 working=true;$('#notice').textContent='';
 try{
 const result=await api(op,body);
 if(result.invites){
  $('#codes').value=result.invites.map(row=>row.id.slice(0,10)+'  '+row.invite+'  '+location.origin+'/download.html').join('\n');
  $('#inviteBox').hidden=false;$('#inviteBox').scrollIntoView({block:'center'});
 }
 render(op==='status'?result:await api('status'));
 await refreshInbox();
 clearTimeout(timer);timer=setTimeout(lock,15*60*1000);
 }catch(e){$('#notice').textContent=e.message}
 finally{working=false}
}
$('#unlock').onsubmit=e=>{e.preventDefault();credential=$('#secret').value.trim();$('#secret').value='';run()};
function lock(){
 $('#confirmSend').close();requests=[];$('#requestRows').replaceChildren();credential='';state=null;$('#codes').value='';$('#desk').hidden=true;location.reload();
}
$('#lock').onclick=lock;
$('#refresh').onclick=()=>run();
$('#limits').onsubmit=e=>{e.preventDefault();const limit=Math.round(+$('#budget').value*1e6);if(confirm('Set the cohort spending limit to '+usd(limit)+'?'))run('configure',{seats:+$('#wave').value,limit,freeEnabled:$('#shared').checked})};
$('#pause').onclick=()=>{if(!state.paused)return run('pause');if(confirm(state.free.enabled&&state.limit===0?'Start the ten-person free-only pilot? Paid requests remain disabled.':'Enable paid model requests against '+usd(state.limit)+' of approved cohort budget?'))run('resume',{confirmed:true})};
$('#invite').onclick=()=>{const count=Number(prompt('How many invitation codes?','1'));if(count>0)run('issue',{count})};
$('#dismiss').onclick=()=>{$('#codes').value='';$('#inviteBox').hidden=true};
$('#copy').onclick=()=>navigator.clipboard.writeText($('#codes').value).then(()=>$('#notice').textContent='Copied. Clear your clipboard after sharing privately.');
$('#search').oninput=participants;
$('#reconcile').onclick=()=>run('reconcile');
document.addEventListener('click',e=>{
 const {op,id}=e.target.dataset;
 if(op==='allowance'||op==='resolve'){
  const value=prompt(op==='resolve'?'Verified charge in USD from the provider receipt':'Account limit in USD (up to 5)');
  if(!value?.trim()||!Number.isFinite(+value))return;
  const amount=Math.ceil(Number(value)*1e6);
  if(confirm('Confirm '+usd(amount)+' for '+id.slice(0,10)+'?'))run(op,op==='resolve'?{ticket:id,amount,confirmed:true}:{id,limit:amount});
 }else if(['reissue','revoke'].includes(op)&&confirm('Invalidate access for '+id.slice(0,10)+(op==='reissue'?' and issue a replacement code?':'?')))run(op,{id});
});
