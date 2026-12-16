import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { once, EventEmitter } from 'node:events';
import { mkdtemp, realpath, readFile, writeFile, mkdir, symlink, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { router, vercel } from '../src/provider.js';
import { reasoning, direct } from '../src/choices.js';
import { Desktop } from '../src/desktop.js';

async function sandbox(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'sasta-gui-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}
async function setup(t) {
  const root = await sandbox(t);
  const file = join(root, 'sessions.sqlite');
  const events = [],
    bus = new EventEmitter(),
    keys = new Map();
  const make = () =>
    new Desktop(
      file,
      (event) => {
        events.push(structuredClone(event));
        bus.emit(event.type, event);
      },
      async (base, action, key) => {
        if (action === 'save') keys.set(base, key);
        if (action === 'delete') keys.delete(base);
        if (action === 'has') return keys.has(base);
        if (action === 'get') return keys.get(base);
      },
    );
  let app = make();
  t.after(() => app.close());
  const send = async (type, extra = {}) => app.handle({ type, id: app.activeId, ...extra });
  const wait = async (type) => (await once(bus, type, { signal: AbortSignal.timeout(5000) }))[0];
  const restart = async () => {
    await app.close();
    app = make();
    await send('init');
  };
  await send('init');
  return {
    root,
    file,
    events,
    send,
    wait,
    restart,
    get app() {
      return app;
    },
  };
}

test('offline demo awaits each decision, edits, runs tests, and reports non-Git changes', async (t) => {
  const { app, events, send, wait } = await setup(t);
  const editing = wait('approval');
  await send('demo');
  const data = app.get(app.activeId);
  t.after(() => rm(data.root, { recursive: true, force: true }));
  const { token, name } = await editing;
  assert.equal(name, 'edit');
  assert.match(await readFile(join(data.root, 'sum.cjs'), 'utf8'), /a - b/);
  await assert.rejects(send('approve', { token: 'stale', allow: true }), /no longer/);
  await assert.rejects(send('delete'), /Stop/);
  const command = wait('approval');
  await send('approve', { token, allow: true });
  const shell = await command;
  assert.equal(shell.name, 'shell');
  const { done } = app.runs.get(data.id);
  await send('approve', { token: shell.token, allow: true });
  await done;
  assert.equal(events.at(-1).busy, false);
  assert.equal(data.agent.calls, 4);
  assert.ok(events.every((e) => !('usage' in e) && e.type !== 'usage'));
  assert.ok(data.items.find((item) => item.name === 'shell' && item.text.startsWith('Exit 0')));
  assert.match(data.items.at(-1).text, /passed/);
  await send('changes');
  assert.deepEqual(events.at(-1).entries, [{ path: 'sum.cjs', status: 'M', added: 1, removed: 1 }]);
  await send('diff', { path: 'sum.cjs' });
  assert.match(events.at(-1).text, /\+.*a \+ b/);
});
test('switching sessions during a pending approval keeps context and allows cancellation', async (t) => {
  const { app, events, send, wait, root } = await setup(t);
  const editing = wait('approval');
  await send('demo');
  const data = app.get(app.activeId);
  t.after(() => rm(data.root, { recursive: true, force: true }));
  const { token } = await editing;
  await send('new', { root });
  const id = app.activeId;
  await send('open', { id: data.id });
  assert.equal(events.at(-1).approval.token, token);
  await send('open', { id });
  const { done } = app.runs.get(data.id);
  await send('stop', { id: data.id });
  await done;
  assert.equal(app.activeId, id);
  assert.equal(data.items.at(-1).kind, 'error');
  assert.match(await readFile(join(data.root, 'sum.cjs'), 'utf8'), /a - b/);
  await send('forget', { root: data.root });
  assert.equal(events.at(-1).projects.length, 1);
});
test('a session limit saved by an earlier version no longer blocks tasks', async (t) => {
  const h = await setup(t);
  const base = 'https://test.invalid/v1';
  await h.send('settings', { base, key: 'fixture-key', model: 'qwen4' });
  h.app.meta('settings', { ...h.app.settings, budget: 0.01 });
  await h.restart();
  await h.send('new', { root: h.root });
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({
      choices: [{ message: { content: 'Done.' }, finish_reason: 'stop' }],
      usage: { cost: 0.02, prompt_tokens: 1, completion_tokens: 1 },
    }),
  );
  const id = h.app.activeId;
  for (const text of ['one', 'two']) {
    await h.send('send', { text });
    await h.app.runs.get(id).done;
  }
  assert.deepEqual(h.app.get(id).items.filter((item) => item.kind === 'error'), []);
  await h.send('settings', { theme: 'dark' });
  assert.equal('budget' in h.app.meta('settings'), false);
});
test('key stays out of SQLite and web view, project and prior tool context survive restart', async (t) => {
  const h = await setup(t);
  const { send, events, root, file, restart } = h;
  const key = 'test-unique-secret-94429';
  const base = 'https://test.invalid/v1';
  await send('settings', { base, key, model: 'qwen4', theme: 'dark' });
  await send('new', { root });
  const id = h.app.activeId;
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, { body, headers }) => {
    assert.equal(headers.authorization, 'Bearer ' + key);
    assert.equal(url, base + '/chat/completions');
    requests.push(JSON.parse(body));
    const choice =
      requests.length === 1
        ? {
            message: {
              tool_calls: [
                { id: 'a', type: 'function', function: { name: 'list', arguments: '{"path":"."}' } },
              ],
            },
            finish_reason: 'tool_calls',
          }
        : { message: { content: 'Done.' }, finish_reason: 'stop' };
    return Response.json({
      choices: [choice],
      usage: { cost: 0.01, prompt_tokens: 10, completion_tokens: 2 },
    });
  });
  await send('send', { text: 'Check the project', plan: true });
  await h.app.runs.get(id).done;
  assert.equal(requests[0].tools.length, 3);
  assert.equal(requests[1].messages.at(-1).role, 'tool');
  await send('rename', { title: 'Review' });
  await restart();
  assert.equal(h.app.activeId, id);
  assert.equal(h.app.settings.theme, 'dark');
  assert.equal(events.at(-1).base, base);
  assert.equal(events.at(-1).title, 'Review');
  assert.equal(h.app.get(id).agent.calls, 2);
  assert.equal(h.app.get(id).agent.cost, 0.02);
  assert.ok(events.every((e) => !('usage' in e) && !('budget' in (e.settings ?? {}))));
  await send('send', { text: 'Follow up', plan: true });
  await h.app.runs.get(id).done;
  assert.equal(requests[2].messages.at(-2).content, 'Done.');
  assert.equal(requests[2].model, 'qwen/qwen4-35b-a3b');
  await send('settings', { base: 'https://another.invalid/v1' });
  assert.equal(events.at(-1).settings.hasKey, false);
  await assert.rejects(send('send', { text: 'test' }), /Connect/);
  await send('settings', { base, key: '' });
  assert.equal(events.at(-1).settings.hasKey, false);
  assert.equal((await readFile(file)).includes(key), false);
  assert.equal(JSON.stringify(events).includes(key), false);
  await send('delete');
  assert.equal(events.at(-1).activeId, null);
  assert.deepEqual(events.at(-1).projects, []);
});
test('file browser and Git preview enforce project boundaries, including inside parent repos', async (t) => {
  const { send, events, root } = await setup(t);
  const git = (...args) =>
    execFileSync(
      '/usr/bin/git',
      [
        '-c',
        'user.name=Local',
        '-c',
        'user.email=test@example.invalid',
        '-c',
        'core.hooksPath=/dev/null',
        ...args,
      ],
      {
        cwd: root,
        env: { PATH: '/usr/bin:/bin', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' },
      },
    );
  git('init', '-q');
  const project = join(root, 'src');
  await mkdir(project);
  await writeFile(join(project, 'a.txt'), '1\n');
  await writeFile(join(root, 'other.txt'), 'other');
  git('add', 'src', 'other.txt');
  git('commit', '-m', 'Initial', '-q');
  await writeFile(join(project, 'a.txt'), '2\n');
  await writeFile(join(root, 'other.txt'), 'off limits');
  await writeFile(join(project, '.env'), 'private');
  await writeFile(join(project, 'new.txt'), 'new\n');
  await symlink(join(root, 'other.txt'), join(project, 'link'));
  await send('new', { root: project });
  await send('files');
  assert.deepEqual(
    events.at(-1).entries.map((e) => e.path),
    ['a.txt', 'new.txt'],
  );
  for (const path of ['../other.txt', 'link', '.env']) {
    await assert.rejects(send('file', { path }));
    await assert.rejects(send('diff', { path }));
  }
  await send('changes');
  assert.equal(events.at(-1).git, true);
  assert.ok(events.at(-1).entries.some((e) => e.path === 'a.txt' && e.added === 1 && e.removed === 1));
  assert.ok(!events.at(-1).entries.some((e) => e.path.includes('other') || e.path === '.env'));
  await send('diff', { path: 'a.txt' });
  assert.match(events.at(-1).text, /\+2/);
  await send('diff', { path: 'new.txt' });
  assert.match(events.at(-1).text, /\+new/);
});
test('explicit command emits output and can be stopped', async (t) => {
  const { send, wait, root } = await setup(t);
  await send('new', { root });
  const output = wait('commandOutput'),
    done = wait('commandDone');
  await send('command', { command: 'echo Running && sleep 10' });
  assert.match((await output).text, /Running/);
  await send('stopCommand');
  assert.match((await done).text, /Stopped/);
});
test('oversized terminal output is bounded while preserving the exit status and tail', async (t) => {
  const { send, wait, root, events } = await setup(t);
  await send('new', { root });
  const done = wait('commandDone');
  await send('command', { command: "node -e \"console.log('x'.repeat(100000)+'end')\"" });
  const { text } = await done;
  assert.match(text, /^Exit 0/);
  assert.match(text, /end\n$/);
  assert.ok(text.length < 12100);
  assert.equal(
    events.filter((e) => e.type === 'commandOutput').reduce((n, e) => n + e.text.length, 0),
    48000,
  );
});
test('streamed provider proposes an edit and cannot write after decline', async (t) => {
  const { app, send, wait, root } = await setup(t);
  const file = join(root, 'source.txt');
  await writeFile(file, 'before');
  await send('new', { root });
  await send('settings', { base: 'https://api.deepseek.com', key: 'fixture-key' });
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (url, { body }) => {
    assert.equal(url, 'https://api.deepseek.com/chat/completions');
    assert.equal(JSON.parse(body).model, 'deepseek-flash');
    const delta =
      calls++ === 0
        ? {
            tool_calls: [
              {
                index: 0,
                id: 'propose',
                function: {
                  name: 'edit',
                  arguments: JSON.stringify({ path: 'source.txt', before: 'before', after: 'after' }),
                },
              },
            ],
          }
        : { content: 'No changes.' };
    const event = {
      choices: [{ delta, finish_reason: delta.tool_calls ? 'tool_calls' : 'stop' }],
      usage: { prompt_tokens: 200, completion_tokens: 30 },
    };
    return new Response('data: ' + JSON.stringify(event) + '\n\ndata: [DONE]\n\n', {
      headers: { 'content-type': 'text/event-stream' },
    });
  });
  const approval = wait('approval');
  await send('send', { text: 'Change the text' });
  const { done } = app.runs.get(app.activeId);
  const { token, preview } = await approval;
  assert.ok(preview.includes('+after'));
  await send('approve', { token, allow: false });
  await done;
  assert.equal(await readFile(file, 'utf8'), 'before');
  assert.equal(app.get(app.activeId).items.at(-1).text.trim(), 'No changes.');
  assert.equal(app.get(app.activeId).agent.unknown, 2);
});
test('NDJSON child accepts keychain response separately from UI requests', async (t) => {
  const home = await sandbox(t);
  const child = spawn(process.execPath, ['src/desktop.js'], { env: { SASTAKODE_HOME: home } });
  t.after(() => {
    if (child.exitCode === null) child.kill();
  });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const next = async () => JSON.parse((await lines.next()).value);
  const send = (msg) => child.stdin.write(JSON.stringify(msg) + '\n');
  send({ type: 'init' });
  const msg = await next();
  assert.equal(msg.type, 'credential');
  assert.equal(msg.action, 'get');
  send({ type: 'credentialResult', request: msg.request, key: 'private-credential' });
  const state = await next();
  assert.equal(state.type, 'state');
  assert.equal(state.settings.hasKey, true);
  assert.equal(JSON.stringify(state).includes('private-credential'), false);
  child.stdin.end();
  assert.equal((await once(child, 'exit'))[0], 0);
});

test('preparing a practice project never sends a paid request', async (t) => {
  const { send, app, events } = await setup(t);
  await send('practice');
  const data = app.get(app.activeId);
  t.after(() => rm(data.root, { recursive: true, force: true }));
  assert.equal(data.demo, false);
  assert.equal(data.agent.calls, 0);
  assert.equal(app.runs.size, 0);
  assert.equal(events.at(-1).type, 'prefill');
  assert.match(events.at(-1).text, /node test.cjs/);
  assert.match(await readFile(join(data.root, 'sum.cjs'), 'utf8'), /a - b/);
});

test('multi-provider keys survive restart, stay isolated and support per-request effort', async (t) => {
  const h = await setup(t);
  const { send, events, restart, root } = h;
  const keyChanges = [
    { base: router, key: 'or-fixture-secret' },
    { base: vercel, key: 'vc-fixture-secret' },
  ];
  await send('settings', { base: router, keyChanges });
  await restart();
  await send('catalog');
  assert.deepEqual(events.at(-1).settings.saved.sort(), [router, vercel].sort());
  await send('new', { root });
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, { body, headers }) => {
    calls.push({ url, auth: headers.authorization, ...JSON.parse(body) });
    return Response.json({
      choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }],
      usage: {
        prompt_tokens: 40,
        completion_tokens: 5,
        prompt_tokens_details: { cached_tokens: 20 },
        cost: 0.01,
      },
    });
  });
  for (const { base } of keyChanges) {
    await send('send', { text: 'Question', model: 'qwen38', base, effort: 'xhigh' });
    await h.app.runs.get(h.app.activeId).done;
  }
  assert.deepEqual(
    calls.map((c) => c.auth),
    keyChanges.map((c) => 'Bearer ' + c.key),
  );
  assert.deepEqual(
    calls.map((c) => c.url),
    keyChanges.map((c) => c.base + '/chat/completions'),
  );
  assert.deepEqual(
    calls.map((c) => c.model),
    ['qwen/qwen3.8-27b', 'alibaba/qwen3.8-27b'],
  );
  for (const call of calls) {
    assert.deepEqual(call.reasoning, { effort: 'xhigh' });
    assert.equal(call.messages.length, 2);
  }
  assert.equal(h.app.get(h.app.activeId).agent.context.tokens, 45);
  assert.equal(h.app.get(h.app.activeId).agent.input, 80);
  assert.ok(events.every((e) => !('usage' in e)));
  assert.equal(events.at(-1).effort, 'xhigh');
  await assert.rejects(
    send('send', { text: 'x', base: vercel, model: 'qwen38', effort: 'high' }),
    /thinking level/,
  );
  await send('settings', { keyChanges: [{ base: router, key: '' }] });
  assert.deepEqual(events.at(-1).settings.saved, [vercel]);
  assert.doesNotMatch(JSON.stringify(events), /fixture-secret/);
  assert.deepEqual(reasoning(router, 'flash', 'auto'), {});
  assert.deepEqual(reasoning(direct, 'flash', 'none'), { thinking: { type: 'disabled' } });
  assert.deepEqual(reasoning(direct, 'flash', 'max'), {
    thinking: { type: 'enabled' },
    reasoning_effort: 'max',
  });
});

for (const permission of ['read', 'edits', 'full', 'plan']) {
  test('agent permissions enforce ' + permission + ' through the tool loop', async (t) => {
    const { app, root, send, events, wait } = await setup(t);
    await assert.rejects(send('settings', { permission: 'full' }), /Invalid default/);
    await send('settings', { key: 'fake-provider-key' });
    await send('new', { root });
    const readOnly = permission === 'plan' || permission === 'read';
    let count = 0;
    const requests = [];
    t.mock.method(globalThis, 'fetch', async (url, { body }) => {
      requests.push(JSON.parse(body));
      const tools = [
        ['create', { path: 'new.txt', content: 'hello' }],
        ['shell', { command: 'printf done > command.txt' }],
      ];
      const [name, args] = tools[count++] || [];
      const choice = name
        ? {
            message: {
              tool_calls: [
                {
                  id: 't' + count,
                  type: 'function',
                  function: { name, arguments: JSON.stringify(args) },
                },
              ],
            },
            finish_reason: 'tool_calls',
          }
        : { message: { content: 'Finished' }, finish_reason: 'stop' };
      return Response.json({ choices: [choice], usage: { cost: 0 } });
    });
    const approval = permission === 'edits' ? wait('approval') : null;
    await send('send', {
      text: 'Make changes',
      plan: permission === 'plan',
      permission: permission === 'plan' ? 'full' : permission,
      effort: 'high',
    });
    const { done } = app.runs.get(app.activeId);
    if (approval) {
      const request = await approval;
      assert.equal(request.name, 'shell');
      await send('approve', { token: request.token, allow: false });
    }
    await done;
    assert.equal(count, 3);
    assert.equal(
      requests[0].tools.some((tool) => tool.function.name === 'shell'),
      !readOnly,
    );
    assert.ok(requests.every((req) => req.reasoning?.effort === 'high'));
    assert.equal(events.filter((e) => e.type === 'approval').length, approval ? 1 : 0);
    assert.equal(app.get(app.activeId).agent.context.tokens, null);
    if (readOnly) await assert.rejects(readFile(join(root, 'new.txt')), /ENOENT/);
    else assert.equal(await readFile(join(root, 'new.txt'), 'utf8'), 'hello');
    if (permission === 'full') assert.equal(await readFile(join(root, 'command.txt'), 'utf8'), 'done');
    else await assert.rejects(readFile(join(root, 'command.txt')), /ENOENT/);
    if (permission === 'full') assert.equal(app.get(app.activeId).permission, 'ask');
  });
}

test('pilot status and feedback omit legacy balances and usage from the desktop bridge', async (t) => {
  const { send, events } = await setup(t);
  const base = 'https://sastakode-pilot.vercel.app/v1';
  const status = { id: 'sample', end: 1770000000000, paused: false };
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url === base + '/redeem') return Response.json({ id: status.id, token: 'a'.repeat(64) });
    if (url === base + '/models') return Response.json({data:[]});
    if (url === base + '/usage') return Response.json({ ...status, spent: 500, held: 40, limit: 900 });
    assert.equal(url, base + '/feedback');
    assert.deepEqual(JSON.parse(options.body), { rating: 'helpful' });
    return Response.json({ ok: true });
  });
  await send('settings', { base, key: 'b'.repeat(64) });
  await send('pilotStatus');
  assert.deepEqual(events.at(-1), { type: 'pilotStatus', status });
  await send('pilotFeedback', { rating: 'helpful' });
  assert.deepEqual(events.at(-1), { type: 'pilotFeedback' });
  await assert.rejects(send('pilotUsage'), /Unknown desktop request/);
});

test('provider errors cannot display usage or balances in a session', async (t) => {
  const { app, send, events, root } = await setup(t);
  await send('settings', { base: 'https://fixture.invalid/v1', key: 'test' });
  await send('new', { root });
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ error: { message: 'Request used 18743 tokens. Balance $12.54.' } }, { status: 402 }),
  );
  await send('send', { text: 'Test', plan: true });
  await app.runs.get(app.activeId).done;
  assert.match(events.at(-1).items.at(-1).text, /Provider HTTP 402/);
  assert.doesNotMatch(JSON.stringify(events), /18743|12\.54/);
});

test('pilot choices reflect authenticated routes and never trust unknown models', async t=>{
  const {send,events,restart}=await setup(t);
  const base='https://sastakode-pilot.vercel.app/v1';
  const flint='recursive/flint-v1.1:free';
  const token='a'.repeat(64);
  const choices=()=>events.findLast(e=>e.type==='catalog').lists[base].map(m=>m.id);
  let ids=[flint,'unlisted:free'];
  const calls=[];
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    calls.push([url,options.headers.authorization]);
    if(url===base+'/redeem')return Response.json({id:'member',token});
    return Response.json({data:ids.map(id=>({id}))});
  });
  await send('catalog');
  assert.deepEqual(choices(),[flint]);
  assert.equal(calls.length,0);
  await send('settings',{base,model:flint,key:'b'.repeat(64)});
  assert.deepEqual(calls.at(-1),[base+'/models','Bearer '+token]);
  assert.deepEqual(choices(),[flint]);
  ids=['qwen/qwen4-35b-a3b'];
  await restart();
  await send('catalog');
  assert.deepEqual(choices(),ids);
  await send('settings',{base:router,keyChanges:[{base,key:''}]});
  assert.deepEqual(choices(),[flint]);
  assert(!JSON.stringify(events).includes(token));
});
