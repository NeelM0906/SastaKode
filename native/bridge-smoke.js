// smoke.mjs supplies `invite`. Used only by the --smoke app via --script. Tests the actual WebKit → Swift → Node pipe.
const queue = [];
const post = (type, payload = {}) => window.webkit.messageHandlers.sasta.postMessage({type, ...payload});
let leak = false;
window.receive = (event) => {
  if (event.type.startsWith('credential') || /[0-9a-f]{64}/.test(JSON.stringify(event))) leak = true;
  queue.push(event);
};
async function wait(type, test = () => true) {
  for (let tick = 0; tick < 150; tick++) {
    const error = queue.find(e=>e.type==='error');
    if (error) throw Error(error.message);
    const index = queue.findIndex(e => e.type === type && test(e));
    if (index >= 0) return queue.splice(index, 1)[0];
    await new Promise(r => setTimeout(r, 30));
  }
  throw Error('No event ' + type + '. Received ' + queue.map(e=>e.type).join(', '));
}

post('init');
const {settings} = await wait('state');
if (settings.connected || 'base' in settings) throw Error('Unexpected settings.');
post('settings',{invite});
await wait('settingsSaved', e => e.settings.connected);
post('settings',{theme:'dark'});
await wait('settingsSaved', e => e.settings.connected && e.settings.theme === 'dark');
post('init');
await wait('state', e => e.settings.connected);
post('settings',{signOut:true});
await wait('settingsSaved', e => !e.settings.connected);
post('init');
await wait('state', e => !e.settings.connected);
if (leak) throw Error('Credential exposed.');
post('demo');
for (const _ of [1,2]) {
  const {id,token}=await wait('approval');
  post('approve',{id,token,allow:true});
}
await wait('session', e=>e.demo && !e.busy && JSON.stringify(e.items).includes('3 checks passed'));
return 'PASS: activation, credential isolation, save/read/delete, demo approval, edit and execution';
