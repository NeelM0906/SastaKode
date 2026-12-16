'use strict';
let requests=[],senderAddress='',sending=false,view='requests',refreshID=0;
const sections={
 requests:['inbox'],
 participants:['users','feedback'],
 usage:['models','freeStats','pending'],
 controls:['limits','audit']
};
const states={pending:'Waiting',prepared:'Reserved',failed:'Retry needed',sending:'Sending',sent:'Sent',active:'Activated',expired:'Expired',revoked:'Revoked'};
function switchView(next){
 view=next;
 for(const [key,ids] of Object.entries(sections)){
  for(const id of ids){
   const node=$('#'+id)?.closest('section');
   if(node)node.hidden=key!==view;
  }
  $('#tabs [data-tab="'+key+'"]').setAttribute('aria-pressed',String(key===view));
 }
}
$('#tabs').onclick=e=>{const tab=e.target.closest('[data-tab]');if(tab)switchView(tab.dataset.tab)};
function renderRequests(){
 const filter=$('#reqSearch').value.trim().toLowerCase();
 const stage=$('#reqStage').value;
 const list=requests.filter(r=>(!stage||r.stage===stage)&&(r.email+' '+(r.account||'')).includes(filter));
 const waiting=requests.filter(r=>r.stage==='pending').length;
 $('#waiting').textContent=waiting;
 $('#reqCount').textContent=requests.length+' total';
 const reason=!senderAddress?'Connect an email sender to enable invitations.':
   state.paused?'Invites are paused. Open Pilot controls to start or resume.':
   state.end<=Date.now()?'The pilot has ended.':!state.release?'An installer is required.':'';
 $('#sender').textContent=senderAddress?'From '+senderAddress:'Email sender not configured';
 $('#delivery').hidden=!reason;
 $('#delivery').textContent=reason;
 $('#setupMail').hidden=!!senderAddress;
 const full=state.users.filter(u=>u.state!=='revoked').length>=state.seats;
 const rows=$('#requestRows');
 rows.replaceChildren();
 const empty=$('#noRows');
 empty.hidden=!!list.length;
 empty.textContent=requests.length?'No matching requests.':'No requests yet. New signups will appear here.';
 for(const item of list){
  const tr=document.createElement('tr');
  const cell=text=>{const td=tr.insertCell();td.textContent=text;return td};
  const address=cell(item.email);
  if(item.account){const ref=document.createElement('small');ref.textContent=item.account.slice(0,10);address.append(ref)}
  cell(date(item.at));
  const badge=document.createElement('span');badge.className='stage '+item.stage;badge.textContent=states[item.stage];cell('').append(badge);
  const actions=cell('');
  function action(label,onClick,kind){
   const b=document.createElement('button');b.textContent=label;b.className=kind;b.onclick=onClick;actions.append(b);return b;
  }
  if(['pending','expired','failed','prepared'].includes(item.stage)){
   const blocked=item.stage==='pending'&&full;
   const btn=action(blocked?'Wave full':item.stage==='failed'?'Retry send':item.stage==='expired'?'Renew invite':'Send invite',()=>reviewInvite(item),'primary');
   btn.disabled=!!reason||blocked||sending;
  }else if(item.account){
   action('View account',()=>{$('#search').value=item.account;participants();switchView('participants')},'');
  }
  if(item.stage!=='sending'){
   const remove=action('×',async()=>{
    if(!confirm('Remove '+item.email+' from the inbox? This deletes the email address. Any issued account keeps its current access.'))return;
    try{await requestAPI('remove',{id:item.id});await refreshInbox()}
    catch(error){$('#notice').textContent=error.message}
   },'remove');
   remove.setAttribute('aria-label','Remove '+item.email);remove.disabled=sending;
  }
  rows.append(tr);
 }
}
async function requestAPI(action,fields={}){
 const r=await fetch('/api/access',{method:'POST',redirect:'error',cache:'no-store',
  headers:{Authorization:'Bearer '+credential,'Content-Type':'application/json'},
  body:JSON.stringify({action,...fields})});
 const result=await r.json();
 if(!r.ok)throw Error(result.error||'Could not load requests.');
 return result;
}
async function refreshInbox(){
 const serial=++refreshID;
 try{
  const data=await requestAPI('list');
  if(!credential||serial!==refreshID)return;
  requests=data.requests;senderAddress=data.sender;
  $('#connectSender').hidden=!!data.pendingSender;
  $('#verifySender').hidden=!data.pendingSender;
  $('#pendingSender').textContent=data.pendingSender?'Enter the code emailed to you to verify '+data.pendingSender+'.':'';
  renderRequests();participants();
 }catch(error){$('#notice').textContent=error.message}
}
function reviewInvite(item){
 if(item.stage==='failed'&&!confirm('Check your AgentMail sent folder first. A retry could send the same code twice. Continue?'))return;
 const dialog=$('#confirmSend');
 $('#recipient').textContent=item.email;
 $('#mailFrom').textContent=senderAddress;
 $('#sendNow').onclick=async()=>{
  if(sending)return;
  sending=true;
  dialog.close();
  renderRequests();
  $('#notice').textContent='Sending invitation…';
  let message;
  try{
   await requestAPI('send',{id:item.id,confirmed:true});
   message='Email provider accepted the invitation for '+item.email+'.';
  }catch(error){message=error.message}
  finally{
   sending=false;
   await run();
   $('#notice').textContent=message;
  }
 };
 dialog.showModal();
}
$('#reqSearch').oninput=renderRequests;
$('#reqStage').onchange=renderRequests;
switchView(view);

async function setupMail(e){
 e.preventDefault();
 const button=e.currentTarget.querySelector('button');
 const verify=e.currentTarget.id==='verifySender';
 button.disabled=true;
 $('#mailStatus').textContent=verify?'Checking code…':'Creating sender…';
 try{
  if(verify)await requestAPI('verify',{code:$('#verifyCode').value});
  else await requestAPI('setup',{email:$('#ownerEmail').value,username:$('#senderName').value,confirmed:true});
  $('#mailStatus').textContent='';
  $('#ownerEmail').value=$('#verifyCode').value='';
  await refreshInbox();
  if(verify)$('#notice').textContent='Sender verified.';
  else $('#verifyCode').focus();
 }catch(error){$('#mailStatus').textContent=error.message}
 finally{button.disabled=false}
}
$('#connectSender').onsubmit=setupMail;
$('#verifySender').onsubmit=setupMail;
