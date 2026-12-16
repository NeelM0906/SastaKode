import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { session, runTurn } from '../src/agent.js';
import { modelProfile } from '../src/profiles.js';
import { models, vercelModels, router, vercel } from '../src/provider.js';
import { capacities } from '../src/choices.js';
import { execute } from '../src/tools.js';

test('model profiles use exact IDs and keep unknown endpoints conservative', () => {
  const seen = new Set();
  for (const family of Object.keys(models)) {
    const profile = modelProfile(models[family], router);
    assert.equal(profile.instruction, modelProfile(vercelModels[family], vercel).instruction);
    assert.ok(profile.instruction.length > 0);
    seen.add(profile.instruction);
  }
  assert.equal(seen.size, 4);
  assert.equal(modelProfile('vendor/other', 'https://example.com/v1').chars, capacities.chars);
  assert.equal(modelProfile('vendor/other', router).chars, capacities.chars);
  assert.equal(modelProfile('qwen/qwen4-35b-a3b-mock', router).instruction, '');
});
test('agent retains an early decision across ten large turns without repeating tool definitions', async () => {
  const state = session();
  const prompts = [];
  for (let i = 0; i < 10; i++) {
    const next = 'turn-' + i + ' ' + String(i).repeat(81000);
    prompts.push(next);
    await runTurn(state, next, {
      model: models.flash,
      config: { base: router },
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
