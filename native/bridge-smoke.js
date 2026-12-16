// Used only by the --smoke app via --script. Tests the actual WebKit → Swift → Node pipe.
const queue = [];
const post = (type, payload = {}) => window.webkit.messageHandlers.sasta.postMessage({type, ...payload});
const secret = 'placeholder-' + crypto.randomUUID();
let leak = false;
window.receive = (event) => {
  if (event.type.startsWith('credential') || JSON.stringify(event).includes(secret)) leak = true;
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
post('settings',{...settings, key:secret});
await wait('settingsSaved', e => e.settings.hasKey);
post('settings',{...settings, base:'https://example.org/v1'});
await wait('settingsSaved', e => !e.settings.hasKey);
post('settings',settings);
await wait('settingsSaved', e => e.settings.hasKey);
post('settings',{...settings, key:''});
await wait('settingsSaved', e => !e.settings.hasKey);
if (leak) throw Error('Credential exposed.');
post('demo');
for (const _ of [1,2]) {
  const {id,token}=await wait('approval');
  post('approve',{id,token,allow:true});
}
await wait('session', e=>e.demo && !e.busy && JSON.stringify(e.items).includes('3 checks passed'));
return 'PASS: credential isolation, scoped save/read/delete, demo approval, edit and execution';
