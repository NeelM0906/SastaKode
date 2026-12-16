import { test } from 'node:test';
import assert from 'node:assert/strict';
import { record, report } from '../lib/cohort.js';
import { models, vercelModels } from '../lib/provider.js';

const usage = {
  cost: 0.001,
  prompt_tokens: 120,
  completion_tokens: 24,
  prompt_tokens_details: { cached_tokens: 100 },
};

test('records bounded aggregates and reports model/provider totals', () => {
  const user = {};
  record(user, 'flash', 'OpenRouter', usage, 50, 1000);
  record(user, models.qwen38, 'openrouter', { ...usage, cost: 0.002 }, 150, 1100);
  record(user, vercelModels.inkling, 'Vercel', usage, 100, 1200);
  record(user, vercelModels.flash, 'https://ai-gateway.vercel.sh/v1', usage, 80, 1300);

  assert.deepEqual(report([user]), [
    {
      model: 'flash',
      provider: 'OpenRouter',
      calls: 1,
      input: 120,
      cached: 100,
      output: 24,
      cost: 0.001,
      meanMs: 50,
    },
    {
      model: 'flash',
      provider: 'Vercel',
      calls: 1,
      input: 120,
      cached: 100,
      output: 24,
      cost: 0.001,
      meanMs: 80,
    },
    {
      model: 'qwen38',
      provider: 'OpenRouter',
      calls: 1,
      input: 120,
      cached: 100,
      output: 24,
      cost: 0.002,
      meanMs: 150,
    },
    {
      model: 'inkling',
      provider: 'Vercel',
      calls: 1,
      input: 120,
      cached: 100,
      output: 24,
      cost: 0.001,
      meanMs: 100,
    },
  ]);

  record(user, 'flash', 'OpenRouter', usage, 100, 1400);
  assert.equal(report([user])[0].calls, 2);
  assert.equal(report([user])[0].meanMs, 75);
});

test('never stores raw usage, text, tool names, paths, provider ids or credentials', () => {
  const user = {};
  const secret = 'sk-secret-token-/tmp/private/tool-name';
  record(
    user,
    models.flash,
    'OpenRouter',
    {
      ...usage,
      text: secret,
      tools: [secret],
      prompt: secret,
      path: secret,
      apiKey: secret,
    },
    25,
    1000,
  );
  record(user, 'not-a-model', secret, usage, 25, 1000);

  const serialized = JSON.stringify(user);
  assert.ok(!serialized.includes(secret));
  assert.ok(!serialized.includes('deepseek/'));
  assert.deepEqual(Object.keys(user.metrics), ['flash']);
  assert.deepEqual(Object.keys(user.metrics.flash), ['OpenRouter']);
  assert.equal(typeof user.metrics.flash.OpenRouter.cost, 'number');
});

test('aggregates across users and stays bounded under extreme values', () => {
  const a = {};
  const b = {};
  record(a, 'flash', 'OpenRouter', usage, 100, 1000);
  record(b, 'flash', 'OpenRouter', { ...usage, prompt_tokens: 80, completion_tokens: 10 }, 300, 2000);
  record(a, 'flash', 'Vercel', usage, 10, 1000);

  const [row] = report([a, b]);
  assert.equal(row.calls, 2);
  assert.equal(row.input, 200);
  assert.equal(row.output, 34);
  assert.equal(row.meanMs, 200);

  for (let i = 0; i < 3; i++) {
    record(a, 'flash', 'OpenRouter', { cost: 1e308, prompt_tokens: 1e308 }, 1e308, 1000);
  }
  const merged = report([a, b])[0];
  assert.ok(Number.isFinite(merged.cost));
  assert.ok(Number.isFinite(merged.input));
  assert.ok(Number.isFinite(merged.meanMs));
  assert.ok(Object.keys(a.metrics).length <= 4);
  assert.equal(report([]).length, 0);
});
