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

const wordmark=one('.sk-type');
  if(wordmark){
    // A custom lowercase bitmap alphabet with a second ink pass.
    const glyphs={
      s:[0,0,31,48,30,3,62],a:[0,0,30,3,31,51,31],
      t:[12,12,63,12,12,12,7],k:[48,48,51,54,60,54,51],
      o:[0,0,30,51,51,51,30],d:[3,3,31,51,51,51,31],e:[0,0,30,51,63,48,31]
    };
    const motion=matchMedia('(prefers-reduced-motion: reduce)');
    const pauses=[190,110,95,145,90,205,100,130,85];
    let timer;
    function typeName(){
      clearTimeout(timer);
      const name=wordmark.dataset.name.toLowerCase();
      wordmark.setAttribute('aria-label','Replay '+name+'_ animation');
      const letters=Array.from(name,(letter,i)=>{
        let path='';
        glyphs[letter].forEach((bits,y)=>{
          for(let x=0;x<6;x++)if(bits&(32>>x))path+='M'+(i*70+x*10)+' '+(y*10)+'h10v10h-10Z';
        });
        return path;
      });
      // The full line occupies its final space even when only the cursor is visible.
      wordmark.innerHTML='<svg aria-hidden="true" viewBox="0 0 687 80" fill="currentColor" shape-rendering="crispEdges"><path transform="translate(4 5)" opacity=".28"/><path/><rect y="60" width="48" height="10"/></svg>';
      const strokes=wordmark.querySelectorAll('path'),cursor=wordmark.querySelector('rect');
      function advance(count){
        const path=letters.slice(0,count).join('');
        strokes.forEach(stroke=>stroke.setAttribute('d',path));
        cursor.setAttribute('x',9+70*count);
        wordmark.classList.toggle('sk-typing',count<letters.length);
        if(count<letters.length)timer=setTimeout(()=>advance(count+1),pauses[count]);
      }
      advance(motion.matches?letters.length:0);
    }
    wordmark.onclick=typeName;
    motion.addEventListener('change',typeName);
    const observer=new IntersectionObserver(entries=>{
      if(entries.some(entry=>entry.isIntersecting)){
        observer.disconnect();
        typeName();
      }
    });
    observer.observe(wordmark);
    if(motion.matches)typeName();
  }
