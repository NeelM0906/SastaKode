import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtemp, realpath, writeFile, readFile, rm, symlink } from 'node:fs/promises';
import { session, runTurn } from '../src/agent.js';
import { execute } from '../src/tools.js';
import { complete } from '../src/provider.js';
import { complete as direct, models, router, vercel } from '../dev/direct.js';
import { freeModels } from '../cloud/lib/free.js';
import { scripted, fixture } from '../src/demo.js';

async function project(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'sasta-engine-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(join(root, 'index.js'), 'export const version = 1;\n');
  await writeFile(join(root, 'test.js'), 'expect(version).toBe(1);\n');
  return root;
}

function call(name, args, id = 'call') {
  return { id, type: 'function', function: { name, arguments: JSON.stringify(args) } };
}
function response(message, usage) {
  return Response.json({
    choices: [{ message, finish_reason: message.tool_calls ? 'tool_calls' : 'stop' }],
    usage,
  });
}
const config = { base: 'https://service.invalid/v1', key: 'test-secret' };
const batch = call('batch_edit', {
  edits: [
    { path: 'index.js', before: 'version = 1', after: 'version = 2' },
    { path: 'test.js', before: 'toBe(1)', after: 'toBe(2)' },
  ],
});

test('Flash goes through streamed tool calls, approval, cache accounting and a follow-up', async (t) => {
  const root = await project(t);
  await writeFile(join(root, 'AGENTS.md'), 'Use the existing test style.');
  const state = session();
  const events = [],
    answers = [],
    prompts = [];
  const usage = { prompt_tokens: 100, completion_tokens: 11, prompt_cache_hit_tokens: 90 };
  t.mock.method(globalThis, 'fetch', async (url, request) => {
    const payload = JSON.parse(request.body);
    prompts.push(payload);
    assert.equal(url, 'https://service.invalid/v1/chat/completions');
    assert.equal(payload.model, 'flash');
    assert.equal(request.headers.authorization, 'Bearer test-secret');
    assert.equal(payload.messages[0].role, 'system');
    assert.doesNotMatch(payload.messages[0].content, /existing test style/);
    assert.match(payload.messages[1].content, /existing test style/);
    if (prompts.length === 1) {
      const tool = batch.function;
      const frames = [
        { choices: [{ delta: { reasoning_content: 'opaque-' } }] },
        {
          choices: [
            {
              delta: {
                reasoning_content: 'state',
                tool_calls: [
                  { id: 'id', index: 0, function: { ...tool, arguments: tool.arguments.slice(0, 14) } },
                ],
              },
            },
          ],
        },
        {
          choices: [
            {
              delta: { tool_calls: [{ index: 0, function: { arguments: tool.arguments.slice(14) } }] },
              finish_reason: 'tool_calls',
            },
          ],
        },
        { choices: [], usage },
      ];
      const wire =
        frames.map((x) => 'data: ' + JSON.stringify(x) + '\n\n').join('') + 'data: [DONE]\n\n';
      return new Response(
        new ReadableStream({
          start(ctrl) {
            const bytes = new TextEncoder().encode(wire);
            for (let i = 0; i < bytes.length; i += 17) ctrl.enqueue(bytes.slice(i, i + 17));
            ctrl.close();
          },
        }),
        { headers: { 'content-type': 'text/event-stream' } },
      );
    }
    assert.equal(payload.messages[2].reasoning_content, 'opaque-state');
    assert.equal(payload.messages[3].tool_call_id, 'id');
    assert.match(payload.messages[3].content, /Saved index.js, test.js/);
    return response({ content: 'Finished.' }, usage);
  });
  await runTurn(state, 'Update version.', {
    root,
    config,
    model: 'flash',
    signal: new AbortController().signal,
    write: (text) => answers.push(text),
    onEvent: (e) => events.push(e),
    approve: async (patch, metadata) => {
      assert.match(patch, /index.js/);
      assert.match(patch, /test.js/);
      assert.equal(metadata.id, events.at(-1).id);
      assert.equal(metadata.name, 'batch_edit');
      return true;
    },
  });
  assert.equal(prompts.length, 2);
  assert.equal(state.cached, 180);
  assert.equal(state.unknown, 2);
  assert.deepEqual(
    events.map((e) => e.type),
    ['usage', 'toolStart', 'toolEnd', 'usage'],
  );
  assert.equal(events[2].ok, true);
  assert.equal(events[3].usage.output, 22);
  assert.equal(answers.join(''), 'Finished.\n');
  assert.match(await readFile(join(root, 'index.js'), 'utf8'), /version = 2/);
  assert.match(await readFile(join(root, 'test.js'), 'utf8'), /toBe\(2\)/);
  assert.equal(state.turns[0][0].content, 'Update version.');
});

test('batch rejects stale edits before writing any file and rejects symlinks', async (t) => {
  const root = await project(t);
  const signal = new AbortController().signal;
  const approve = async () => {
    await writeFile(join(root, 'test.js'), 'intervening change');
    return true;
  };
  await assert.rejects(execute({ root, signal, approve }, batch), /changed during review/);
  assert.match(await readFile(join(root, 'index.js'), 'utf8'), /version = 1/);
  await symlink(join(root, 'test.js'), join(root, 'link'));
  await assert.rejects(
    execute(
      { root, signal, approve: assert.fail },
      call('batch_edit', { edits: [{ path: 'link', before: 'change', after: 'version' }] }),
    ),
    /Links/,
  );
});

test('cancel during approval releases the turn and ignores a late acceptance', async (t) => {
  const root = await project(t);
  const controller = new AbortController();
  const start = Promise.withResolvers(),
    approval = Promise.withResolvers();
  const events = [];
  const run = runTurn(session(), 'edit', {
    root,
    signal: controller.signal,
    onEvent: (e) => events.push(e),
    generate: async () => ({ role: 'assistant', tool_calls: [batch] }),
    approve: () => {
      start.resolve();
      return approval.promise;
    },
  });
  await start.promise;
  controller.abort();
  await assert.rejects(run, /abort/);
  approval.resolve(true);
  assert.equal(events.at(-1).ok, false);
  assert.match(await readFile(join(root, 'index.js'), 'utf8'), /version = 1/);
});

test('demo emits structured shell output, approval previews and real test results', async (t) => {
  const root = await fixture();
  t.after(() => rm(root, { recursive: true, force: true }));
  const events = [],
    previews = [];
  await runTurn(session(), 'demo', {
    root,
    signal: new AbortController().signal,
    generate: scripted,
    approve: async (preview, meta) => {
      previews.push([meta.name, preview]);
      return true;
    },
    onEvent: (e) => events.push(e),
  });
  assert.deepEqual(
    previews.map((p) => p[0]),
    ['edit', 'shell'],
  );
  assert.match(previews[0][1], /\+  return a \+ b/);
  assert.match(
    events
      .filter((e) => e.type === 'toolOutput')
      .map((e) => e.text)
      .join(''),
    /3 checks passed/,
  );
  assert.equal(events.find((e) => e.type === 'toolEnd' && e.name === 'shell').ok, true);
});

test('declining a patch writes nothing and skips the command', async (t) => {
  const root = await fixture();
  t.after(() => rm(root, { recursive: true, force: true }));
  const events = [];
  await runTurn(session(), 'demo', {
    root,
    signal: new AbortController().signal,
    generate: scripted,
    approve: async () => false,
    onEvent: (e) => events.push(e),
  });
  assert.equal(events.find((e) => e.type === 'toolEnd' && e.name === 'edit').declined, true);
  assert.equal(
    events.some((e) => e.name === 'shell'),
    false,
  );
  assert.match(await readFile(join(root, 'sum.cjs'), 'utf8'), /a - b/);
});

test('unsupported stream options fall back only on explicit validation errors', async (t) => {
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, req) => {
    requests.push(JSON.parse(req.body));
    if (requests.length === 1)
      return Response.json({ error: { message: 'unsupported stream_options' } }, { status: 422 });
    return response({ content: [{ type: 'text', text: 'Answer' }] }, { cost: 0.001 });
  });
  const result = await complete(
    { base: 'http://localhost:8080/v1' },
    { model: 'local' },
    new AbortController().signal,
    () => {},
    () => {},
  );
  assert.ok(requests[0].stream_options);
  assert.equal(requests[1].stream_options, undefined);
  assert.equal(result.content, 'Answer');
});

test('service errors omit credentials and do not trigger a retry', async (t) => {
  const mock = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ error: { message: 'Error with test-secret' } }, { status: 401 }),
  );
  await assert.rejects(
    complete(
      config,
      { model: 'flash' },
      new AbortController().signal,
      () => {},
      () => {},
    ),
    (error) => {
      assert.equal(error.status, 401);
      assert.doesNotMatch(error.message, /test-secret/);
      return true;
    },
  );
  assert.equal(mock.mock.callCount(), 1);
});

test('search returns actual context on long lines while skipping symlinks and private paths', async (t) => {
  const root = await project(t);
  await writeFile(join(root, 'nested.txt'), 'x'.repeat(5000) + 'needle');
  await writeFile(join(root, '.secret'), 'excluded needle');
  await writeFile(join(root, 'credentials.txt'), 'excluded needle');
  await symlink(join(root, '.secret'), join(root, 'linked.txt'));
  const result = await execute(
    { root, signal: new AbortController().signal },
    call('search', { path: '.', text: 'needle' }),
  );
  assert.match(result, /nested.txt:1: x+needle/);
  assert.doesNotMatch(result, /excluded/);
});

test(
  'cancellation stops a running command after it streams its first output',
  { timeout: 4000 },
  async (t) => {
    const root = await project(t);
    const controller = new AbortController();
    let output = '';
    await assert.rejects(
      execute(
        {
          root,
          signal: controller.signal,
          approve: async () => true,
          onOutput: (chunk) => {
            output += chunk;
            controller.abort();
          },
        },
        call('shell', { command: 'echo running && sleep 10' }),
      ),
      /abort/,
    );
    assert.equal(output.trim(), 'running');
  },
);

test('resume after a failed follow-up retains committed tool results without orphan calls', async (t) => {
  const root = await project(t);
  const state = session();
  const opts = {
    root,
    signal: new AbortController().signal,
    approve: async () => true,
    generate: async (_, body) => {
      if (body.messages.at(-1).role === 'tool') throw Error('Network interruption');
      return { role: 'assistant', tool_calls: [batch] };
    },
  };
  await assert.rejects(runTurn(state, 'update', opts), /Network interruption/);
  assert.equal(state.turns[0].at(-1).role, 'tool');
  await runTurn(state, 'verify', {
    ...opts,
    generate: async (_, body) => {
      assert.match(body.messages.at(-2).content, /Saved index.js/);
      assert.equal(body.messages.at(-1).content, 'verify');
      return { role: 'assistant', content: 'Verified.' };
    },
  });
  assert.equal(state.turns.length, 2);
});

test('direct access accepts large valid batches and retains reasoning without duplicate fields', async t => {
  const tools = Array.from({ length: 83 }, (_, i) => call('list', { path: '.' }, 'read-' + i));
  const controller = new AbortController();
  t.mock.method(globalThis, 'fetch', async (_, request) => {
    assert.equal(request.signal, controller.signal);
    return response({ reasoning: 'state', tool_calls: tools }, { cost: 0 });
  });
  const result = await direct({ base: router }, { model: models.flash },
    controller.signal, () => {}, () => {});
  assert.deepEqual(result.tool_calls, tools);
  assert.equal(result.reasoning_content, 'state');
  tools[82].id = tools[0].id;
  await assert.rejects(direct({ base: router }, { model: models.flash },
    controller.signal, () => {}, () => {}), /Invalid tool call batch/);
});

test('an invalid explicit step budget fails before any inference', async t => {
  const root = await project(t);
  for (const maxSteps of [0, -1, NaN, 2.5, '3']) {
    await assert.rejects(runTurn(session(), 'inspect', {
      root, maxSteps, signal: new AbortController().signal,
      generate: async () => assert.fail('unexpected inference'),
    }), /maxSteps/);
  }
});

test('direct access maps public names and effort for each supplier', async (t) => {
  let sent;
  t.mock.method(globalThis, 'fetch', async (_, request) => {
    sent = JSON.parse(request.body);
    return response({ content: 'ok' }, { cost: 0 });
  });
  const signal = new AbortController().signal;
  const run = async (base, model) => {
    await direct({ base }, { model, max_tokens: 8192, reasoning_effort: 'high' }, signal, () => {}, () => {});
    return sent;
  };
  // Only verified routes opt in to larger output.
  assert.deepEqual(await run(router, 'flash').then((b) => [b.model, b.max_tokens, b.reasoning.effort]), [models.flash, 32000, 'high']);
  assert.equal((await run(router, freeModels.flint)).max_tokens, 32000);
  assert.equal((await run(router, 'custom/small')).max_tokens, 8192);
  assert.equal((await run(vercel, 'flash')).max_tokens, 8192);
  const deepseek = await run('https://api.deepseek.com/v1', 'flash');
  assert.deepEqual([deepseek.model, deepseek.thinking, deepseek.reasoning_effort], ['deepseek-flash', { type: 'enabled' }, 'high']);
});
