import test from 'node:test';
import assert from 'node:assert/strict';
import { complete, connection, models, modelsAt, vercel } from '../src/provider.js';

test('Vercel uses only its own key when explicitly selected', () => {
  const env = { SASTAKODE_BASE_URL: vercel, OPENROUTER_API_KEY: 'router', SASTAKODE_API_KEY: 'custom' };
  assert.throws(() => connection(env), /AI_GATEWAY_API_KEY/);
  env.AI_GATEWAY_API_KEY = 'gateway';
  assert.equal(connection(env).key, 'gateway');
  assert.equal(connection({ ...env, SASTAKODE_BASE_URL: undefined }).key, 'router');
  assert.equal(connection({ ...env, SASTAKODE_BASE_URL: 'https://example.org/v1' }).key, 'custom');
});

test('four Vercel presets and custom IDs work with the streaming tool protocol', async (t) => {
  const ids = {
    flash: 'deepseek/deepseek-v4.1-flash-1214',
    qwen4: 'alibaba/qwen4-35b-a3b',
    qwen38: 'alibaba/qwen3.8-27b',
    inkling: 'thinkingmachines/inkling-2-mini',
  };
  assert.deepEqual(modelsAt(vercel), ids);
  assert.equal(modelsAt('https://openrouter.ai/api/v1').qwen4, 'qwen/qwen4-35b-a3b');
  const sent = [];
  t.mock.method(globalThis, 'fetch', async (url, request) => {
    assert.equal(url, 'https://ai-gateway.vercel.sh/coding-agent/v1/chat/completions');
    assert.equal(request.headers.authorization, 'Bearer test');
    const body = JSON.parse(request.body);
    sent.push(body.model);
    assert.equal(body.stream, true);
    const events = [
      {
        choices: [
          {
            delta: {
              tool_calls: [{ index: 0, id: '1', function: { name: 'list', arguments: '{"path":"."}' } }],
            },
            finish_reason: 'tool_calls',
          },
        ],
      },
      {
        choices: [],
        usage: { prompt_tokens: 600, completion_tokens: 20 },
        providerMetadata: { gateway: { cost: '0.0006' } },
      },
    ];
    return new Response(
      events.map((e) => 'data: ' + JSON.stringify(e) + '\n\n').join('') + 'data: [DONE]\n\n',
    );
  });
  for (const model of [...Object.values(models), 'vmc/test']) {
    const result = await complete(
      { base: vercel, key: 'test' },
      { model },
      new AbortController().signal,
      () => {},
      (u) => {
        assert.equal(u.cost, 0.0006);
        assert.equal(u.prompt_tokens, 600);
      },
    );
    assert.equal(result.tool_calls[0].function.name, 'list');
  }
  assert.deepEqual(sent, [...Object.values(ids), 'vmc/test']);
});
