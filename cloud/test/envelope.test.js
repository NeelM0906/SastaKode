import test from 'node:test';
import assert from 'node:assert/strict';
import { envelope } from '../lib/envelope.js';
import { models, vercelModels } from '../lib/provider.js';
import { tools } from '../../src/tools.js';

const base = {
  model: 'flash',
  messages: [{ role: 'user', content: 'hello' }],
  stream: true,
};

test('normalizes preset aliases and both provider model IDs', () => {
  for (const [alias, id] of Object.entries(models)) {
    for (const model of [alias, id, vercelModels[alias]]) {
      const result = envelope({ ...base, model });
      assert.equal(result.alias, alias);
      assert.equal(result.body.model, id);
      assert.equal(result.body.stream, true);
      assert.equal(result.body.max_tokens, 8192);
      assert.deepEqual(result.body.stream_options, { include_usage: true });
    }
  }
  assert.equal(envelope({ ...base, model: 'qwen4' }).body.model, models.qwen4);
});

test('filters provider overrides and plugins while retaining allowed options', () => {
  const input = {
    ...base,
    model: 'inkling',
    max_tokens: 1,
    reasoning_effort: 'high',
    provider: { sort: 'throughput' },
    plugins: [{ id: 'web' }],
    transforms: ['x'],
    temperature: 0,
    messages: [{ role: 'system', content: null }, { role: 'user', content: 'hi', extra: true }],
  };
  const { body } = envelope(input);
  assert.deepEqual(Object.keys(body).sort(), [
    'max_tokens',
    'messages',
    'model',
    'reasoning',
    'stream',
    'stream_options',
  ]);
  assert.equal(body.max_tokens, 1);
  assert.deepEqual(body.reasoning, { effort: 'high' });
  assert.deepEqual(body.messages[0], { role: 'system', content: null });
  assert.deepEqual(body.messages[1], { role: 'user', content: 'hi' });
  for (const effort of ['low', 'medium', 'high'])
    assert.deepEqual(envelope({ ...base, reasoning_effort: effort }).body.reasoning, { effort });
});

test('preserves paired tool calls and tool results from the agent', () => {
  const input = {
    ...base,
    tools,
    max_tokens: 8192,
    messages: [
      { role: 'system', content: 'rules' },
      { role: 'user', content: 'read it' },
      {
        role: 'assistant',
        content: null,
        tool_calls: [
          { id: 'a', type: 'function', function: { name: 'read', arguments: '{"path":"x"}' } },
          { id: 'b', type: 'function', function: { name: 'list', arguments: '{"path":"."}' } },
        ],
      },
      { role: 'tool', tool_call_id: 'b', content: '[]' },
      { role: 'tool', tool_call_id: 'a', content: 'text' },
    ],
  };
  const { body } = envelope(input);
  assert.equal(body.tools.length, tools.length);
  assert.deepEqual(body.tools[0].function.parameters, tools[0].function.parameters);
  assert.notEqual(body.tools[0].function.parameters, tools[0].function.parameters);
  assert.deepEqual(
    body.messages[2].tool_calls.map((call) => call.id),
    ['a', 'b'],
  );
  assert.equal(body.messages[3].tool_call_id, 'b');
  assert.equal(body.messages[4].content, 'text');
});

test('rejects unsupported data with a generic status 400 error', () => {
  const secret = 'secret-https://example.invalid/image.png';
  const bad = [
    null,
    [],
    { ...base, model: 'other/model' },
    { ...base, stream: false },
    { ...base, max_tokens: 0 },
    { ...base, max_tokens: 8193 },
    { ...base, max_tokens: 1.5 },
    { ...base, max_tokens: null },
    { ...base, reasoning_effort: 'max' },
    { ...base, reasoning_effort: secret },
    { ...base, messages: [] },
    { ...base, messages: [{ role: 'developer', content: 'x' }] },
    { ...base, messages: [{ role: 'user', content: [{ type: 'image_url', image_url: secret }] }] },
    { ...base, messages: [{ role: 'user', content: secret, image_url: secret }] },
    { ...base, messages: [{ role: 'user', content: 1 }] },
    { ...base, messages: [{ role: 'tool', tool_call_id: 'missing', content: 'x' }] },
    {
      ...base,
      messages: [
        {
          role: 'assistant',
          content: null,
          tool_calls: [{ id: 'a', type: 'function', function: { name: 'list', arguments: '{}' } }],
        },
      ],
    },
    {
      ...base,
      messages: [
        {
          role: 'assistant',
          content: null,
          tool_calls: [{ id: 'a', type: 'function', function: { name: 'list', arguments: '{}' } }],
        },
        { role: 'tool', tool_call_id: 'a', content: 'ok' },
        { role: 'tool', tool_call_id: 'a', content: 'again' },
      ],
    },
    { ...base, tools: [{ type: 'web_search', name: secret }] },
    { ...base, tools: [{ type: 'function', function: { name: 'bad name' } }] },
    { ...base, tools: [{ type: 'function', function: { name: 'list', parameters: [] } }] },
  ];
  for (const value of bad) {
    assert.throws(
      () => envelope(value),
      (error) => {
        assert.equal(error.status, 400);
        assert.equal(error.message, 'Invalid request.');
        assert.equal(error.message.includes(secret), false);
        assert.equal(JSON.stringify(error).includes(secret), false);
        return true;
      },
    );
  }
});
