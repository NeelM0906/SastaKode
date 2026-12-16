const root=document.getElementById('sk-preview');
const template=id=>root.querySelector('#sk-'+id+'-tpl').content.cloneNode(true);
const mark='<svg viewBox="0 0 100 100" aria-hidden="true"><rect width="100" height="100" rx="22" fill="#20201e"/><path d="M16 48L36 20H86L74 37H45L37 48Z" fill="#ff8537"/><path d="M84 52L64 80H14L26 63H55L63 52Z" fill="#ff5f21"/></svg>';
function pop(page,content){
  const dialog=document.createElement('dialog');
  dialog.innerHTML='<button type="button" aria-label="Close" class="sk-close">×</button>';
  dialog.append(content);
  dialog.setAttribute('aria-label',dialog.querySelector('h2').textContent);
  dialog.querySelector('button').onclick=()=>dialog.close();
  dialog.addEventListener('click',e=>{
    if(e.target!==dialog)return;
    const r=dialog.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();
  });
  dialog.addEventListener('close',()=>dialog.remove());
  page.append(dialog);dialog.showModal();
}
function setup(page){
  const one=selector=>page.querySelector(selector);
  one('.sk-head').append(template('head'));
  one('.sk-sign').append(template('sign'));
  page.querySelectorAll('.sk-logo').forEach(el=>el.innerHTML=mark);
  one('.sk-info').onclick=()=>pop(page,template('about'));
  const form=one('form'),note=one('.sk-note'),hint=one('.sk-sign').dataset.note||'';
  note.textContent=hint;
  form.onsubmit=event=>{
    event.preventDefault();
    form.reset();
    note.innerHTML='Preview only. No email was sent or saved. <button type="button">Reset</button>';
    note.querySelector('button').onclick=()=>{note.textContent=hint;one('input').focus()};
  };
  if(one('.sk-hills')){
    const toggle=document.createElement('button');
    toggle.type='button';toggle.className='sk-toggle';
    one('nav').append(toggle);
    function change(night){
      page.classList.toggle('sk-night',night);
      toggle.setAttribute('aria-label',night?'Switch to sunset':'Switch to night');
      toggle.innerHTML='<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">'+(night?'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>':'<path d="M20.7 13A9 9 0 0 1 11 3.3 8.8 8.8 0 1 0 20.7 13Z"/>')+'</svg>';
    }
    toggle.onclick=()=>change(!page.classList.contains('sk-night'));
    change(false);
    let previous='';
    function draw(){
      const size=page.clientWidth+'x'+page.clientHeight;
      if(previous===size||!page.clientWidth)return;
      previous=size;
      page.querySelectorAll('canvas').forEach((canvas,i)=>paintLookout(canvas,i===1));
    }
    new ResizeObserver(draw).observe(page);
    draw();
  }
  if(one('.sk-slip')){
    const slip=one('.sk-slip');
    function step(n){
      const sample=[
        '<div>cart.ts</div><div class="sk-minus">− return price + qty</div><div class="sk-plus">+ return price * qty</div>',
        '<div class="sk-plus">✓ Applied to cart.ts</div><div>Run this command?</div><div>$ npm test -- cart</div>',
        '<div class="sk-plus">✓ Applied to cart.ts</div><div class="sk-plus">✓ 3 tests passed</div><div>1 file changed</div>'
      ];
      slip.innerHTML='<div aria-live="polite"><div class="sk-patch">'+sample[n]+'</div><div class="sk-line sk-total">'+['Review edit','Review command','Checks passed'][n]+'</div></div><button class="sk-act">'+['Apply once →','Run once →','Replay sample ↺'][n]+'</button>';
      slip.querySelector('button').onclick=()=>{step((n+1)%3);slip.querySelector('button').focus({preventScroll:true})};
    }
    step(0);
  }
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
  if(globalThis.Tweak){
    const state={scale:100,accent:getComputedStyle(page).getPropertyValue('--accent').trim()};
    const tweak=new Tweak({container:page.parentElement,onChange:()=>{
      page.style.setProperty('--size',state.scale/100);
      page.style.setProperty('--accent',state.accent);
    }});
    tweak.addSlider(state,'scale',{label:'Headline',min:88,max:105,unit:'%'});
    if(!one('canvas'))tweak.addColorPicker(state,'accent',{label:'Accent'});
  }
}
root.querySelectorAll('.sk-page').forEach(setup);
