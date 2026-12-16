import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { session, runTurn } from '../src/agent.js';
import { modelProfile } from '../src/profiles.js';
import { models } from '../src/models.js';
import { capacities } from '../src/choices.js';
import { execute } from '../src/tools.js';

test('every public model has its own guidance and unknown names stay conservative', () => {
  const seen = new Set(Object.keys(models).map((id) => modelProfile(id).instruction));
  assert.equal(seen.size, Object.keys(models).length);
  assert.ok(!seen.has('') && !seen.has(undefined));
  for (const id of ['vendor/other', 'toString', undefined]) {
    assert.equal(modelProfile(id).chars, capacities.chars);
    assert.equal(modelProfile(id).instruction, '');
  }
});
test('agent retains an early decision across ten large turns without repeating tool definitions', async () => {
  const state = session();
  const prompts = [];
  for (let i = 0; i < 10; i++) {
    const next = 'turn-' + i + ' ' + String(i).repeat(81000);
    prompts.push(next);
    await runTurn(state, next, {
      model: 'flash',
      config: {},
      signal: AbortSignal.timeout(5000),
      async generate(_, payload, _s, _out, usage) {
        assert.deepEqual(
          payload.messages.filter((m) => m.role === 'user').map((m) => m.content),
          prompts,
        );
        assert.equal(payload.messages.filter((m) => m.role === 'system').length, 1);
        usage({ prompt_tokens: 1000 + i, completion_tokens: 5, cost: 0 });
        return { role: 'assistant', content: 'ok' };
      },
    });
  }
  assert.ok(state.context.chars > 800000);
  assert.equal(state.context.tokens, 1014);
  assert.equal(state.turns.length, 10);
});
test('file search and inclusive ranged reads respect boundaries', async (t) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'sasta-ranges-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(join(root, 'source.js'), 'not needed\nconst sample = 5\nother\nexcluded');
  const call = (name, args) =>
    execute(
      { root, signal: AbortSignal.timeout(2000) },
      { function: { name, arguments: JSON.stringify(args) } },
    );
  assert.equal(
    await call('read', { path: 'source.js', start: 2, end: 3 }),
    'Lines 2–3 of 4\nconst sample = 5\nother',
  );
  assert.match(await call('search', { path: 'source.js', text: 'sample' }), /source.js:2: const sample/);
  await assert.rejects(call('read', { path: 'source.js', start: 3, end: 1 }), /End/);
  await assert.rejects(call('search', { path: '../other', text: 'other' }), /visible/);
});
