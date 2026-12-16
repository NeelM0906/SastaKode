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

test('explicit step limit reserves a final call even after successful edits', async (t) => {
  const root = await folder(t),
    state = session();
  let step = 0;
  const toolsAt = {};
  await runTurn(state, 'build', {
    maxSteps: 40,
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

test('build mode respects an explicit 24-step limit without recent progress', async (t) => {
  const root = await folder(t),
    state = session();
  let step = 0;
  await runTurn(state, 'inspect', {
    maxSteps: 24,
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
    maxSteps: 24,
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
    maxSteps: 24,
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

test('plan mode respects an explicit 24-step limit even with recent progress', async (t) => {
  const root = await folder(t),
    state = session();
  let step = 0;
  await runTurn(state, 'plan', {
    maxSteps: 24,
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

for (const plan of [true, false]) {
  test('default ' + (plan ? 'plan' : 'build') + ' keeps tools past 80 steps until the model stops', async t => {
    const root = await folder(t);
    const state = session();
    let steps = 0;
    await runTurn(state, 'inspect', {
      root, plan, signal: AbortSignal.timeout(10000),
      async generate(_, p) {
        assert.equal(p.tools.length, plan ? 3 : 7);
        assert.doesNotMatch(p.messages.at(-1).content, /tool rounds left|Final response now/);
        if (++steps === 83) return {role:'assistant',content:'Done.'};
        return {role:'assistant',tool_calls:[{...call('list',{path:'.'}),id:'call'+steps}]};
      },
    });
    assert.equal(steps,83);
    assert.equal(state.turns[0].at(-2).tool_call_id,'call82');
  });
}
