// A keyless end-to-end exercise of the GUI's real provider path using a loopback server.
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { promisify } from 'node:util';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
const key = randomUUID();
const temp = await mkdtemp(join(tmpdir(), 'sasta-webkit-'));
let step = 0;
const api = createServer(async (req, res) => {
  try {
    assert.equal(req.url, '/v1/chat/completions');
    assert.equal(req.headers.authorization, 'Bearer ' + key);
    let body = '';
    for await (const chunk of req) body += chunk;
    const { messages, model, tools } = JSON.parse(body);
    assert.equal(JSON.parse(body).reasoning_effort, 'high');
    assert.equal(model, 'qwen/qwen4-35b-a3b');
    assert.ok(tools.find((t) => t.function.name === 'edit'));
    const last = messages.at(-1);
    const events = [];
    const emit = (delta, finish_reason = null) => events.push({ choices: [{ delta, finish_reason }] });
    function tool(name, args) {
      const encoded = JSON.stringify(args);
      emit({
        tool_calls: [
          {
            id: 'tool' + step,
            index: 0,
            type: 'function',
            function: { name, arguments: encoded.slice(0, 5) },
          },
        ],
      });
      emit({ tool_calls: [{ index: 0, function: { arguments: encoded.slice(5) } }] }, 'tool_calls');
    }
    if (step === 0) {
      assert.match(last.content, /sum.cjs/);
      tool('read', { path: 'sum.cjs' });
    } else if (step === 1) {
      assert.match(last.content, /a - b/);
      emit({ content: 'I found a subtraction in the addition function.' });
      tool('edit', { path: 'sum.cjs', before: 'a - b', after: 'a + b' });
    } else if (step === 2) {
      assert.match(last.content, /Saved sum.cjs/);
      tool('shell', { command: 'node test.cjs' });
    } else {
      assert.equal(step, 3);
      assert.match(last.content, /3 checks passed/);
      emit({ content: 'Verified ' });
      emit({ content: 'all three checks.' }, 'stop');
    }
    step++;
    events.push({
      choices: [],
      usage: {
        cost: 0.001,
        prompt_tokens: 500,
        completion_tokens: 50,
        prompt_tokens_details: { cached_tokens: 250 },
      },
    });
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    for (const event of events) res.write('data: ' + JSON.stringify(event) + '\n\n');
    res.end('data: [DONE]\n\n');
  } catch (error) {
    console.error(error);
    res.writeHead(400);
    res.end('{}');
  }
});
api.listen(0, '127.0.0.1');
await once(api, 'listening');
try {
  const script = join(temp, 'test.js');
  await writeFile(
    script,
    `
    const get=s=>document.querySelector(s);
    const click=s=>get(s).click();
    async function wait(test) {
      for(let i=0;i<200;i++){
        if(test())return;
        await new Promise(r=>setTimeout(r,30));
      }
      throw Error('GUI timed out '+get('#timeline').textContent+' '+get('#toast').textContent);
    }
    await wait(()=>get('#projects button'));
    click('#connection');
    click('input[name=provider][value=other]');
    get('#base').value='http://127.0.0.1:${api.address().port}/v1';
    get('#key-other').value='${key}';
    get('#defaultModel').value='qwen4';
    get('#budget').value='0.25';
    click('#saveSettings');
    await wait(()=>!get('#practice').hidden);
    click('#practice');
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
    click('#context');
    if(!get('.ctx').textContent.includes('550 tokens'))throw Error('Context counts cumulative charges');
    click('#actions [data-act=usage]');
    if(!get('#modal').textContent.includes('0.0040'))throw Error('Unexpected usage');
    click('[data-act=close]');
    click('#actions [data-act=changes]');
    await wait(()=>get('[data-act=diff]'));
    click('[data-act=diff]');
    await wait(()=>get('#viewer .add'));
    get('#toast').hidden=true;
    return 'Passed provider UI exercise';
  `,
  );
  const { stdout } = await promisify(execFile)(
    '.build/Smoke.app/Contents/MacOS/Sastakode',
    ['--script', script, '--snapshot', '.build/provider.png'],
    { timeout: 35000 },
  );
  assert.equal(step, 4);
  console.log(stdout);
} finally {
  api.close();
  await rm(temp, { recursive: true, force: true });
}
