'use strict';
const one=s=>document.querySelector(s);
const dialog=one('dialog');
one('.sk-info').onclick=()=>dialog.showModal();
one('.sk-close').onclick=()=>dialog.close();
dialog.onclick=event=>{
 if(event.target!==dialog)return;
 const r=dialog.getBoundingClientRect();
 if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)dialog.close();
};
const form=one('form'), email=form.elements.email, note=one('.sk-note'), button=one('button[type=submit]');
form.onsubmit=async event=>{
 event.preventDefault();
 if(button.disabled)return;
 button.disabled=email.readOnly=true;
 note.removeAttribute('data-error');
 note.textContent='Saving your request…';
 try{
  const response=await fetch('/api/access',{
   method:'POST',headers:{'Content-Type':'application/json'},redirect:'error',
   body:JSON.stringify({action:'signup',email:email.value,website:form.elements.website.value}),
   signal:AbortSignal.timeout(15000),
  });
  const data=await response.json();
  if(!response.ok||!data.ok){
   note.setAttribute('data-error','');
   note.textContent=data.error||'Please try again.';
   return;
  }
  form.reset();
  note.textContent='Request received. We’ll email you when a spot opens.';
 }catch{
  note.setAttribute('data-error','');
  note.textContent='Couldn’t confirm your request. Please try again.';
 }finally{button.disabled=email.readOnly=false}
};
