// Run only in the isolated --smoke build. The normal app disables script injection.
// smoke.mjs supplies `invite`. No model calls. Exercise the page controls, WebKit bridge and real tools in a demo fixture.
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

const field = (name) => '#modal [data-field=' + name + ']';
const tab = (name) => click('.prefs [data-act=prefTab][data-value=' + name + ']');
const suppliers = /openrouter|vercel|api key|endpoint|provider/i;
const visible = () => document.body.innerText + [...document.querySelectorAll('[title],[aria-label],[placeholder]')]
  .map((n) => [n.title, n.getAttribute('aria-label'), n.placeholder].join(' ')).join(' ');
await click('footer [data-act=settings]');
assert(find('#saveSettings').disabled && find('#unsaved').hidden, 'Nothing to save yet');
assert(find('#testModel').disabled && text('#testNote').includes('Activate'), 'Test needs an account');
assert(!suppliers.test(visible()), 'Supplier details in general settings');
type(field('model'),'qwen38');
await tab('shortcuts');
assert(text('.shortcuts').includes('⌘ U'), 'Shortcuts listed');
await closeDialog();
assert(text('#connection').includes('Activate Sastakode'), 'Activation prompt');
await click('#connection');
assert(document.querySelectorAll('.prefs nav button').length===3 && document.querySelectorAll('#modal input').length===1, 'Only an invitation field');
assert(!suppliers.test(visible()), 'Supplier details in account settings');
type(field('invite'),'invalid');
await click('#saveSettings');
await check('invalid invite', () => text('#formError').includes('64-character'));
type(field('invite'), invite);
await tab('general');
type(field('model'),'qwen38');
assert(text('#testNote').includes('Save your changes'), 'Edits survive switching tabs');
await click('#saveSettings');
await check('activated', () => !find('#modal').open && text('#connection').includes('Sastakode connected'));
assert(text('#model').includes('Qwen3.8'), 'Default model');
await click('#model');
await check('account models', () => document.querySelectorAll('#modelList .modelLabel').length===4);
assert(!find('#modelList [data-value=flint]') && !suppliers.test(visible()), 'Model picker');
type('#filterModel','qwen3.8');
assert(text('#modelList .modelLabel').includes('Qwen3.8'),'Model search');
press('#filterModel','Enter');
await click('#effort');
assert(!find('#popover [data-value=high]') && !suppliers.test(visible()),'Unsupported effort shown');
await click('#popover [data-act=think][data-value=medium]');
assert(text('#effort').includes('Medium'),'Thinking effort');

const plus = '.controls [data-act=attach]';
async function permissions() {
  await click(plus);
  await click('#flyRow');
}
await permissions();
assert(document.querySelectorAll('#flyout button').length===4, 'Permission choices');
await click('#flyout [data-value=full]');
assert(find('#modal').open,'Full access requires confirmation');
await click('#modal [data-act=grantFull]');
assert(!find('#permissions').hidden && text('#permissions').includes('Full access'),'Full access stays visible');
await click('#permissions');
await click('#popover [data-value=edits]');
assert(find('#permissions').hidden, 'Warning cleared');
await click('#mode');
await click('#popover [data-value=plan]');
await permissions();
assert(text('#flyRow').includes('Read only') && find('#flyout [data-value=edits]').disabled,'Plan permission override');
press('body','Escape');
assert(find('#popover').hidden && find('#flyout').hidden, 'Escape closes both menus');
type('#prompt','/bu');
assert(document.querySelectorAll('#popover [data-act=runSlash]').length===1, 'Slash filter');
press('#prompt','Enter');
assert(text('#mode').includes('Build') && !find('#prompt').value, 'Slash command');
await click(plus);
assert(text('#flyRow').includes('Auto edits'),'Build permission restored');
await click('#popover [data-act=slash]');
assert(document.querySelectorAll('#popover [data-act=runSlash]').length===4, 'All slash commands');
press('#prompt','Escape');
type('#prompt','');
done.push('activation, settings tabs, model search, effort, permission flyout and slash commands');

window.receive({type:'settings'});
assert(find(field('model')).value==='qwen38', 'Activated account');
type(field('model'),'qwen4');
await click('#modal [name=permission][value=read] + span');
await click('#saveSettings');
await check('settings saved', () => !find('#modal').open && text('#model').includes('Qwen4'));
window.receive({type:'settings'});
assert(find(field('model')).value==='qwen4' && find('[name=permission]:checked').value==='read', 'Saved defaults');
await tab('account');
await check('account status', () => text('.prefs .scroll').includes('Active until'));
assert(!find(field('invite')) && !suppliers.test(visible()), 'Connected account');
await click('#modal [data-act=signOut]');
assert(text('.prefs .scroll').includes('new invitation') && !find('#saveSettings').disabled, 'Sign out only staged');
await click('#modal [data-act=signOut]');
assert(find('#saveSettings').disabled, 'Undo sign out');
await closeDialog();
done.push('saved defaults, staged sign out and no supplier details');

async function run(command) {
  if (find('#terminal').hidden) await click('#actions [data-act=terminal]');
  await click('#terminal [data-act=clearCommand]');
  type('#command', command);
  press('#command','Enter');
  await check('command: ' + command, () => /Exit \d+/.test(text('#output')) && !find('#command').disabled);
  const output = text('#output');
  await click('#terminal [data-act=terminal]');
  return output;
}
async function send(prompt) {
  type('#prompt', prompt);
  await click('#send');
  await check('finished: ' + prompt, () => text('#timeline').includes(prompt) && !find('#send').classList.contains('stop'));
}
async function openPlace() {
  await click('#place');
  await check('branch menu', () => !find('#popover').hidden && find('#popover').dataset.menu === 'place');
}
assert(!find('#place'), 'Branch control shown outside Git');
assert((await run('git init -q -b main && git add . && git -c user.name=T -c user.email=t@example.invalid commit -qm one && git branch feature/menu && echo edited >> src/example.js')).includes('Exit 0'), 'Git fixture');
await check('branch control', () => text('#place') === 'main' && text('#meta [data-act=changes]') === '1 changed file');
await openPlace();
assert(find('#panel').hidden && document.querySelectorAll('#branchList button').length===2, 'Branch list, not the diff');
type('#filterBranch','menu');
press('#filterBranch','Enter');
assert(text('#modal').includes('1 uncommitted file on main'), 'Uncommitted files warning');
await click('#modal [data-act=switchNow]');
await check('switched', () => text('#place') === 'feature/menu');
await openPlace();
type('#filterBranch','fix/new-one');
await click('#popover [data-act=createBranch]');
await check('created', () => text('#place') === 'fix/new-one');
const status = await run('git branch --show-current; git status --short; tail -1 src/example.js');
assert(status.includes('fix/new-one') && status.includes('M src/example.js') && status.includes('edited'), 'Edits came along');
await click('#meta [data-act=changes]');
await waitFor('#viewer [data-act=diff]');
await click('#tabs [data-act=closePanel]');
done.push('branch list, switch, create and changed files');

assert(!find('#projects .session.selected') && find('#nav [data-act=newSession]').classList.contains('on'), 'Unsent session is not listed');
const canvas = document.createElement('canvas');
canvas.width = canvas.height = 80;
canvas.getContext('2d').fillRect(0,0,60,60);
const photo = await new Promise((resolve) => canvas.toBlob(resolve));
const transfer = new DataTransfer();
for (const file of [new File([photo],'shot.png'), new File(['notes'],'notes.md'), new File(['a\0b'],'app.bin')]) transfer.items.add(file);
find('#compose').dispatchEvent(new DragEvent('drop',{dataTransfer:transfer,bubbles:true,cancelable:true}));
await check('dropped files', () => text('#attached').includes('notes.md'));
assert(!find('#attached img') && text('#toast').includes('shot.png') && text('#toast').includes('app.bin'), 'Photo and unsupported file named');
window.webkit.messageHandlers.sasta.postMessage({type:'attach',id:session.id,paths:[demoRoot]});
await check('folder', () => /\d+ files/.test(text('#attached')));
await openPlace();
await click('#worktree');
assert(text('#branchHead') === 'Start from' && !find('#branchList button:disabled'), 'Reference branches');
await click('#branchList [data-value=main]');
assert(text('#place') === 'New worktree from main', 'Reference branch');
await send('Worktree fixture session');
assert(document.querySelectorAll('#timeline .sent span').length===2, 'Sent attachments');
await check('worktree branch', () => text('#place') === 'sasta/worktree-fixture-session');
assert(find('#place').title === 'Worktree from main' && text('#crumb').includes('sandbox') && find('#projects .session.selected svg'), 'Worktree under its project');
const copy = await run('git branch --show-current; git status --short; tail -1 src/example.js');
assert(copy.includes('sasta/worktree-fixture-session') && copy.includes('value = 42') && !copy.includes('edited'), 'Clean copy of main');
await openPlace();
assert(text('#branchList').includes('Open in project') && !find('#worktree'), 'Branch in use elsewhere');
await click('#popover [data-act=worktreeSession]');
await check('second worktree', () => text('#place').startsWith('New worktree from'));
await openPlace();
await click('#worktree');
press('body','Escape');
done.push('dropped files, folder, worktree from a branch and worktree session');

await send('Plain session');
await click('#crumb [data-act=sessionMenu]');
await click('#popover [data-act=rename]');
type('#rename','Renamed session');
press('#rename','Enter');
await check('rename', () => text('#crumb').includes('Renamed session'));
await click('#effort');
await click('#popover [data-act=think][data-value=high]');
await permissions();
await click('#flyout [data-value=full]');
await click('#modal [data-act=grantFull]');
type('#prompt','Keep this draft');
await click('nav [data-act=newSession]');
await check('new session', () => text('#crumb').includes('New session') && !find('#prompt').value);
const count = document.querySelectorAll('#projects .session').length;
await click('nav [data-act=newSession]');
await sleep(150);
assert(document.querySelectorAll('#projects .session').length===count, 'Blank sessions piled up');
press('body','k',{metaKey:true});
await waitFor('#query');
type('#query','Renamed session');
assert(find('#results [data-act=open]'), 'Search result');
press('#query','Enter');
await check('resume', () => find('#prompt').value==='Keep this draft' && !find('#modal').open);
assert(text('#effort').includes('High') && find('#permissions').hidden, 'Restore effort and forget full access');
done.push('rename, no blank pile-up, keyboard search, resume draft and revoke full access');

await click('nav [data-act=newSession]');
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
window.receive({type:'settings'});
await tab('account');
await click('#modal [data-act=signOut]');
await click('#saveSettings');
await check('sign out', () => !find('#modal').open && text('#connection').includes('Activate Sastakode'));
done.push('sign out');
assert(!errors.length, errors.join('; '));
return 'PASS: ' + done.join(' · ');
