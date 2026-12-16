// Run only in the isolated --smoke build. The normal app disables script injection.
// No model calls. Exercise the page controls, WebKit bridge and real tools in a demo fixture.
const find = (selector) => document.querySelector(selector);
const done = [];
const errors = [];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
window.addEventListener('error', (event) => errors.push(event.message));
window.addEventListener('unhandledrejection', (event) => errors.push(String(event.reason)));

function assert(value, reason) {
  if (!value) throw Error(reason + ' after ' + (done.at(-1) || 'startup'));
}
async function check(reason, predicate) {
  for (let i = 0; i < 180; i++) {
    assert(!errors.length, errors.join('; '));
    if (predicate()) return;
    await sleep(30);
  }
  throw Error('Timeout: ' + reason + ' after ' + (done.at(-1) || 'startup') +
    '. ' + (find('#formError')?.textContent || find('#toast')?.textContent || ''));
}
async function waitFor(selector) {
  await check(selector, () => find(selector));
  return find(selector);
}
async function click(selector) {
  const element = await waitFor(selector);
  assert(!element.disabled && !element.closest('[hidden]'), 'Unavailable ' + selector);
  const rect = element.getBoundingClientRect();
  assert(rect.width > 0 && rect.height > 0 && rect.right > 0 && rect.left < innerWidth &&
      rect.top < innerHeight && rect.bottom > 0, 'Offscreen ' + selector);
  element.click();
}
function type(selector, value) {
  const node = find(selector);
  assert(node, 'Missing ' + selector);
  node.value = value;
  node.dispatchEvent(new Event(node.tagName === 'SELECT' ? 'change' : 'input', {bubbles: true}));
}
function press(selector, key, flags = {}) {
  find(selector).dispatchEvent(new KeyboardEvent('keydown', {key, ...flags, bubbles: true, cancelable: true}));
}
const text = (selector) => find(selector)?.textContent || '';
const closeDialog = () => click('#modal [data-act=close]');

await waitFor('#projects [data-act=pick]');
assert(!find('#projects .session'), 'Expected clean smoke profile');
await click('#meta [data-act=demo]');
await waitFor('#approval .diff .add');
assert(text('#approval .add').includes('a + b') && text('#approval .del').includes('a - b'), 'Wrong patch');
await click('#approval [data-act=approve]');
await check('command approval', () => text('#approval pre').includes('node test.cjs'));
await click('#approval [data-act=approve]');
await check('demo completion', () => !find('#demodone').hidden && text('#timeline').includes('3 checks passed'));
const demoRoot = find('#crumb [data-act=projectMenu]').dataset.value;
assert(/^\/.+\/sastakode-[A-Za-z0-9_-]+$/.test(demoRoot), 'Expected temporary demo folder');
done.push('offline demo, patch approval, command approval, three checks');

assert(!find('[data-act=usage],#context,#pilotUsage'), 'Usage controls exposed');
await click('#actions [data-act=changes]');
await click('#viewer [data-act=diff][data-value="sum.cjs"]');
await waitFor('#viewer .diff .add');
assert(text('#viewer .add').includes('a + b'), 'Incorrect changed file');
await click('#viewer [data-act=backChanges]');
await waitFor('#viewer [data-act=diff]');
await click('#tabs [data-act=files]');
await click('#viewer [data-act=file][data-value="sum.cjs"]');
await waitFor('#source');
assert(text('#source').includes('return a + b;'), 'File view is stale');
press('body', 'Escape');
assert(find('#panel').hidden, 'Escape did not close file panel');
done.push('changes, diff, file browser and Escape');

press('body', '`', {ctrlKey:true, code:'Backquote'});
assert(!find('#terminal').hidden, 'Terminal shortcut');
type('#command', "mkdir -p sandbox/src && printf '%s\\n' 'export const value = 42;' > sandbox/src/example.js && echo ready");
press('#command', 'Enter');
await check('create fixture', () => text('#output').includes('Exit 0') && !find('#command').disabled);
await click('#terminal [data-act=clearCommand]');
assert(!text('#output'), 'Clear command history');
await click('#terminal [data-act=terminal]');
window.receive({type:'folder',root:demoRoot + '/sandbox'});
await check('new project', () => text('#crumb').includes('sandbox') && !find('#compose').hidden);
await click('#actions [data-act=files]');
await click('#viewer [data-act=directory][data-value=src]');
await click('#viewer [data-act=file][data-value="src/example.js"]');
await waitFor('#source');
assert(text('#source').includes('value = 42'), 'Nested source file');
await click('#viewer [data-act=context]');
assert(text('#attached').includes('example.js'), 'File attachment missing');
await click('#attached [data-act=detach]');
await click('#tabs [data-act=closePanel]');
done.push('terminal, open folder, nested files, add and detach context');

await click('#mode');
await click('#popover [data-act=setMode][data-value=plan]');
assert(text('#mode').includes('Plan'), 'Plan mode');
await click('#mode');
await click('#popover [data-act=setMode][data-value=build]');
assert(text('#mode').includes('Build'), 'Build mode');
for (const alias of ['qwen4','inkling','qwen38','flash']) {
  await click('#model');
  const selector = '#popover [data-act=setModel][data-value=' + alias + ']';
  const label = text(selector+' .modelLabel');
  await click(selector);
  assert(label && text('#model').includes(label), 'Model ' + alias);
}
done.push('plan/build and all four model aliases');

await click('footer [data-act=settings]');
assert(document.querySelectorAll('#accounts input[type=password]').length===5, 'Every provider on one screen');
await click('input[name=provider][value=personal]');
assert(find('#defaultModel').options.length===1 && find('#defaultModel').value.endsWith(':free') && find('[data-act=linkFree]'), 'Personal Free sign-in and restricted model picker');
await click('#saveSettings');
await check('sign in before saving', () => text('#formError').includes('Sign in with OpenRouter'));
await click('input[name=provider][value=pilot]');
assert(find('#key-pilot').placeholder.includes('invitation') && find('#defaultModel').options.length===1 && find('#defaultModel').value.endsWith(':free'), 'Pilot invitation and free-only default');
type('#key-pilot','invalid');
await click('#saveSettings');
await check('invalid pilot invite', () => text('#formError').includes('64-character'));
type('#key-pilot','');
await click('input[name=provider][value=deep]');
assert(find('#defaultModel').value==='flash', 'DeepSeek selection');
await click('input[name=provider][value=vercel]');
type('#key-vercel','placeholder-'+crypto.randomUUID());
type('#key-router','placeholder-'+crypto.randomUUID());
type('#defaultModel','qwen38');
await click('#saveSettings');
await check('Vercel saved', () => !find('#modal').open && text('#connection').includes('Vercel AI Gateway'));
assert(text('#model').includes('Qwen3.8'), 'Vercel default model');
await click('#model');
await click('.routes [data-value=router]');
type('#filterModel','qwen/qwen3.8-27b');
assert(find('#modelList .modelLabel').textContent.includes('Qwen3.8'),'Provider-specific search');
press('#filterModel','Enter');
assert(text('#connection').includes('OpenRouter'),'Session provider');
await click('#effort');
assert(!find('#popover [data-value=high]'),'Unsupported effort shown');
await click('#popover [data-act=think][data-value=xhigh]');
assert(text('#effort').includes('Extra high'),'Thinking effort');
await click('#permissions');
await click('#popover [data-value=full]');
assert(find('#modal').open,'Full access requires confirmation');
await click('#modal [data-act=grantFull]');
assert(text('#permissions').includes('Full access'),'Full access');
await click('#permissions');
await click('#popover [data-value=edits]');
await click('#mode');
await click('#popover [data-value=plan]');
assert(find('#permissions').disabled && text('#permissions').includes('Read only'),'Plan permission override');
await click('#mode');
await click('#popover [data-value=build]');
assert(text('#permissions').includes('Auto edits'),'Build permission restored');
done.push('provider search, effort and permission choices');
window.receive({type:'settings'});
assert(find('input[name=provider]:checked').value==='vercel', 'Session choice changed default');
for(const id of ['vercel','router']){
  assert(!find('#key-'+id).value && find('[data-host='+id+'] [data-act=removeKey]'), 'Saved isolated key '+id);
}
await click('input[name=provider][value=router]');
assert(!find('#budget'), 'Budget field exposed');
type('#defaultModel','qwen4');
type('#defaultPermission','read');
await click('#saveSettings');
await check('settings saved', () => !find('#modal').open && text('#connection').includes('OpenRouter'));
window.receive({type:'settings'});
assert(find('#defaultModel').value==='qwen4' && find('#defaultPermission').value==='read', 'Saved defaults');
await click('[data-host=router] [data-act=removeKey]');
assert(find('#key-router').disabled && !find('#key-vercel').disabled,'Removal only staged for one provider');
await click('#saveSettings');
await check('remove key', () => !find('#modal').open && text('#connection').includes('Connect provider'));
done.push('multi-key save, credential isolation and remove key');

await click('#crumb [data-act=sessionMenu]');
await click('#popover [data-act=rename]');
type('#rename','Fixture session');
press('#rename','Enter');
await check('rename', () => text('#crumb').includes('Fixture session'));
await click('#effort');
await click('#popover [data-act=think][data-value=xhigh]');
await click('#permissions');
await click('#popover [data-value=full]');
await click('#modal [data-act=grantFull]');
type('#prompt','Keep this draft');
await click('nav [data-act=newSession]');
await check('new session', () => text('#crumb').includes('New session') && !find('#prompt').value);
press('body','k',{metaKey:true});
await waitFor('#query');
type('#query','Fixture session');
assert(find('#results [data-act=open]'), 'Search result');
press('#query','Enter');
await check('resume', () => find('#prompt').value==='Keep this draft' && !find('#modal').open);
assert(text('#effort').includes('Extra high') && text('#permissions').includes('Ask first'), 'Restore effort and forget full access');
done.push('rename, new chat, keyboard search, resume draft and revoke full access');

await click('#meta [data-act=demo]');
await waitFor('#approval .diff .add');
await click('#approval [data-act=decline]');
await check('declined', () => !find('#demodone').hidden && text('#timeline').includes('unchanged'));
await click('#actions [data-act=files]');
await click('#viewer [data-act=file][data-value="sum.cjs"]');
await waitFor('#source');
assert(text('#source').includes('return a - b;'), 'Declined edit modified file');
await click('#tabs [data-act=closePanel]');
await click('#demodone [data-act=demo]');
await waitFor('#approval .diff .add');
press('body','Escape');
await check('stop', () => !find('#demodone').hidden && text('#timeline').includes('stopped'));
done.push('decline preserves source, Escape stops pending review');
assert(!errors.length, errors.join('; '));
return 'PASS: ' + done.join(' · ');
