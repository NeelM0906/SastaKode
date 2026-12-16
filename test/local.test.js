import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, realpath, writeFile, readFile, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { execute, clean } from '../src/tools.js';
import { connection, events } from '../src/provider.js';
import { runTurn, session } from '../src/agent.js';
import { Ledger } from '../src/gateway.js';

async function project(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'sasta-test-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(join(root, 'a.txt'), 'one\ntwo\n');
  const call = (name, args, opts = {}) =>
    execute(
      { root, signal: new AbortController().signal, approve: async () => true, ...opts },
      { function: { name, arguments: JSON.stringify(args) } },
    );
  return { root, call };
}
test('project tools skip private files, symlinks, traversal and binaries', async (t) => {
  const { root, call } = await project(t);
  await writeFile(join(root, '.env'), 'one hidden');
  await writeFile(join(root, 'file.pem'), 'one pem');
  await writeFile(join(root, 'binary'), 'one\0');
  await symlink(join(root, 'a.txt'), join(root, 'link'));
  for (const path of ['.env', 'file.pem', 'link', '../a.txt', '/etc/hosts', 'binary'])
    await assert.rejects(call('read', { path }));
  assert.equal(await call('search', { path: '.', text: 'one' }), 'a.txt:1: one');
  assert.equal(await call('list', { path: '.' }), 'a.txt\nbinary');
});
test('unique exact replacement, literal dollar, conflict protection and no clobber', async (t) => {
  const { root, call } = await project(t);
  const edit = { path: 'a.txt', before: 'one', after: '$&' };
  await assert.rejects(call('edit', { ...edit, before: 'o' }), /exactly one/);
  await call('edit', edit, {
    approve: async (patch) => {
      assert.match(patch, /\+\$&/);
      return true;
    },
  });
  assert.equal(await readFile(join(root, 'a.txt'), 'utf8'), '$&\ntwo\n');
  await assert.rejects(
    call(
      'edit',
      { ...edit, before: 'two' },
      {
        approve: async () => {
          await writeFile(join(root, 'a.txt'), 'user change');
          return true;
        },
      },
    ),
    /changed/,
  );
  assert.equal(await readFile(join(root, 'a.txt'), 'utf8'), 'user change');
  await call('create', { path: 'foo/bar', content: 'hello' });
  await assert.rejects(call('create', { path: 'foo/bar', content: 'new' }), /exists/);
});
test('declined edits and commands do not execute, plan rejects all writes', async (t) => {
  const { call } = await project(t);
  for (const [tool, args] of [
    ['edit', { path: 'a.txt', before: 'one', after: 'no' }],
    ['create', { path: 'b', content: 'test' }],
    ['shell', { command: 'echo test > danger' }],
  ]) {
    assert.match(await call(tool, args, { approve: async () => false }), /declined/);
    await assert.rejects(call(tool, args, { plan: true }), /Read-only/);
  }
  assert.equal(await call('list', { path: '.' }), 'a.txt');
  assert.match(await call('read', { path: 'a.txt' }), /one/);
  assert.doesNotMatch(clean('\x1b[2J\rtrick'), /[\x1b\r]/);
});
test('only pass provider key to canonical base', () => {
  const env = { OPENROUTER_API_KEY: 'secret', SASTAKODE_BASE_URL: 'http://localhost:5000/v1' };
  assert.equal(connection(env).key, undefined);
  assert.throws(
    () => connection({ ...env, SASTAKODE_BASE_URL: 'https://example.org/v1' }),
    /SASTAKODE_API_KEY/,
  );
  assert.throws(() => connection({ ...env, SASTAKODE_BASE_URL: 'http://example.org/v1' }), /HTTPS/);
});
test('interrupted stream cannot complete', async () => {
  await assert.rejects(async () => {
    for await (const _ of events(new Response('data: {}\n\n'))) {
    }
  }, /Interrupted/);
});
test('agent stops before executing tools on budget exhaustion or missing usage', async (t) => {
  const { root } = await project(t);
  for (const receipt of [undefined, { cost: 0.5 }]) {
    const state = session();
    const generate = async (_, body, signal, write, usage) => {
      usage(receipt);
      return {
        role: 'assistant',
        tool_calls: [{ id: 'a', function: { name: 'shell', arguments: '{}' } }],
      };
    };
    await assert.rejects(
      runTurn(state, 'test', {
        root,
        signal: new AbortController().signal,
        generate,
        budget: 0.5,
        log: assert.fail,
      }),
      /limit/,
    );
    assert.equal(state.calls, 1);
    assert.equal(state.turns.length, 0);
  }
});
test('ledger separates provider and reference limits, locks pending calls and checks monthly cap', () => {
  const l = new Ledger(':memory:');
  const { key, id } = l.issue(0.5);
  assert.equal(l.auth(key), id);
  assert.throws(() => l.auth('invalid'));
  const ticket = l.begin(id, 'flash');
  assert.throws(() => l.begin(id, 'qwen4'), /running/);
  assert.throws(() => l.settle(ticket, {}), /receipt/);
  assert.equal(l.usage(id).pending.id, ticket);
  l.settle(ticket, {
    prompt_tokens: 100000,
    completion_tokens: 500,
    prompt_tokens_details: { cached_tokens: 90000 },
    cost: 0.001,
  });
  assert.equal(l.usage(id).models.flash.reference_usd, 0.00207);
  assert.equal(l.usage(id).provider_usd, 0.001);
  l.settle(l.begin(id, 'flash'), { prompt_tokens: 0, completion_tokens: 100000000, cost: 0.01 });
  assert.throws(() => l.begin(id, 'flash'), /limit/);
  l.settle(l.begin(id, 'qwen4'), { prompt_tokens: 0, completion_tokens: 1, cost: 0.49 });
  assert.throws(() => l.begin(id, 'qwen4'), /limit/);
  l.db.prepare("UPDATE calls SET period='2020-01'").run();
  assert.equal(l.usage(id).provider_usd, 0);
  l.db.prepare('UPDATE accounts SET disabled=1').run();
  assert.throws(() => l.auth(key));
  l.db.close();
});
test('offline CLI makes a real edit and runs a test', async (t) => {
  const result = spawnSync(process.execPath, ['src/cli.js', 'demo'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /test passed/);
  assert.match(result.stderr, /Exit 0/);
  const dir = result.stderr.split('\n')[1].split('  →')[0];
  assert.ok(dir.startsWith(join(await realpath(tmpdir()), 'sastakode-')));
  t.after(() => rm(dir, { recursive: true, force: true }));
  assert.match(await readFile(join(dir, 'sum.cjs'), 'utf8'), /a \+ b/);
});
test('interrupted call blocks another budgeted request', async () => {
  const state = session();
  const options = {
    budget: 1,
    signal: new AbortController().signal,
    generate: async () => {
      throw Error('Connection closed.');
    },
  };
  await assert.rejects(runTurn(state, 'test', options), /Connection closed/);
  await assert.rejects(runTurn(state, 'retry', options), /Session limit reached/);
});
test('read-only mode rejects a model attempting an edit even if it invents a tool', async (t) => {
  const { root, call } = await project(t);
  const state = session();
  const generate = async (_, payload, signal, write, usage) => {
    usage({ cost: 0 });
    if (payload.messages.at(-1).role === 'tool') {
      assert.match(payload.messages.at(-1).content, /Read-only/);
      return { role: 'assistant', content: 'Done.' };
    }
    return {
      role: 'assistant',
      tool_calls: [
        {
          id: '1',
          function: {
            name: 'edit',
            arguments: JSON.stringify({ path: 'a.txt', before: 'one', after: 'no' }),
          },
        },
      ],
    };
  };
  await runTurn(state, 'test', {
    root,
    plan: true,
    log: () => {},
    signal: new AbortController().signal,
    generate,
    approve: assert.fail,
  });
  assert.match(await call('read', { path: 'a.txt' }), /one/);
});
