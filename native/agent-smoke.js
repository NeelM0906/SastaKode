// smoke.mjs supplies `invite` and a scripted model behind the real gateway code.
const get=s=>document.querySelector(s);
const click=s=>get(s).click();
async function wait(test) {
  for(let i=0;i<200;i++){
    if(test())return;
    await new Promise(r=>setTimeout(r,30));
  }
  throw Error('GUI timed out '+get('#timeline').textContent+' '+get('#toast').textContent+' '+(get('#formError')?.textContent||''));
}
await wait(()=>get('#projects button'));
click('#connection');
const set=(s,value)=>{
  const el=get(s);
  el.value=value;
  el.dispatchEvent(new Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}));
};
set('[data-field=invite]',invite);
click('[data-act=prefTab][data-value=general]');
set('[data-field=model]','qwen4');
click('#saveSettings');
await wait(()=>!get('#modal').open);
click('footer button:last-child');
if(get('#testModel').disabled)throw Error('Test model unavailable');
click('#testModel');
await wait(()=>get('#prompt').value.includes('sum.cjs'));
if(!get('#model').textContent.includes('Qwen4'))throw Error('Incorrect model');
click('#effort');
click('#popover [data-value=high]');
click('#send');
await wait(()=>get('#approval .add'));
if(!get('#approval .add').textContent.includes('a + b'))throw Error('Wrong change');
click('[data-act=approve]');
await wait(()=>get('#approval').textContent.includes('node test.cjs'));
click('[data-act=approve]');
await wait(()=>get('#timeline').textContent.includes('Verified all three checks.')&&!get('.working'));
get('#prompt').value='Trigger a failure';
get('#prompt').dispatchEvent(new Event('input',{bubbles:true}));
click('#send');
await wait(()=>get('#timeline').textContent.includes('This model is busy')&&!get('.working'));
if(/openrouter|vercel|provider|upstream|550 tokens|0\.0040/i.test(document.body.innerText))
  throw Error('Supplier or usage details exposed');
click('#actions [data-act=changes]');
await wait(()=>get('[data-act=diff]'));
click('[data-act=diff]');
await wait(()=>get('#viewer .add'));
get('#toast').hidden=true;
return 'PASS: activation, streamed edit and command, supplier switch, neutral error';
