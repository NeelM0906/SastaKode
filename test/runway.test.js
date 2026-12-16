import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { runTurn, session } from '../src/agent.js';

async function folder(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'sasta-runway-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}
const call = (name, args) => ({ id: 'x', function: { name, arguments: JSON.stringify(args) } });

test('build mode extends once to 40 with recent progress and reserves final call', async (t) => {
  const root = await folder(t),
    state = session();
  let step = 0;
  const toolsAt = {};
  await runTurn(state, 'build', {
    root,
    signal: AbortSignal.timeout(10000),
    approve: async () => true,
    async generate(_, p) {
      step++;
      toolsAt[step] = p.tools ? p.tools.length : undefined;
      if (step === 40) return { role: 'assistant', content: 'Done.' };
      return {
        role: 'assistant',
        tool_calls: [
          { ...call('create', { path: 'n' + step + '.txt', content: 'x' }), id: 'c' + step },
        ],
      };
    },
  });
  assert.equal(step, 40);
  assert.equal(toolsAt[25], 7);
  assert.equal(toolsAt[40], undefined);
});

test('build mode stays at 24 without recent progress', async (t) => {
  const root = await folder(t),
    state = session();
  let step = 0;
  await runTurn(state, 'inspect', {
    root,
    signal: AbortSignal.timeout(10000),
    async generate(_, p) {
      step++;
      if (step === 24) {
        assert.equal(p.tools, undefined);
        return { role: 'assistant', content: 'Done.' };
      }
      return {
        role: 'assistant',
        tool_calls: [{ ...call('list', { path: '.' }), id: 'c' + step }],
      };
    },
  });
  assert.equal(step, 24);
});

test('repeated identical shell commands do not extend', async (t) => {
  const root = await folder(t),
    state = session();
  let step = 0;
  await runTurn(state, 'check', {
    root,
    signal: AbortSignal.timeout(10000),
    approve: async () => true,
    async generate(_, p) {
      step++;
      if (step === 24) {
        assert.equal(p.tools, undefined);
        return { role: 'assistant', content: 'Done.' };
      }
      return {
        role: 'assistant',
        tool_calls: [{ ...call('shell', { command: 'true' }), id: 'c' + step }],
      };
    },
  });
  assert.equal(step, 24);
});

test('denial alone does not extend', async (t) => {
  const root = await folder(t),
    state = session();
  let step = 0;
  await runTurn(state, 'check', {
    root,
    signal: AbortSignal.timeout(10000),
    approve: async () => false,
    async generate(_, p) {
      step++;
      if (step === 24) {
        assert.equal(p.tools, undefined);
        return { role: 'assistant', content: 'Done.' };
      }
      return {
        role: 'assistant',
        tool_calls: [{ ...call('shell', { command: 'true' }), id: 'c' + step }],
      };
    },
  });
  assert.equal(step, 24);
});

test('plan mode stays at 24 even with recent progress', async (t) => {
  const root = await folder(t),
    state = session();
  let step = 0;
  await runTurn(state, 'plan', {
    root,
    plan: true,
    signal: AbortSignal.timeout(10000),
    approve: async () => true,
    async generate(_, p) {
      step++;
      if (step === 24) {
        assert.equal(p.tools, undefined);
        return { role: 'assistant', content: 'Done.' };
      }
      return {
        role: 'assistant',
        tool_calls: [
          { ...call('create', { path: 'p' + step + '.txt', content: 'x' }), id: 'c' + step },
        ],
      };
    },
  });
  assert.equal(step, 24);
});
