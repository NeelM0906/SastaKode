import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { Ledger, server } from '../dev/gateway.js';
import { models } from '../dev/direct.js';

async function listen(t, api) {
  api.listen(0, '127.0.0.1');
  await once(api, 'listening');
  t.after(() => {
    api.close();
    api.closeAllConnections();
  });
  return 'http://127.0.0.1:' + api.address().port + '/v1';
}

const receipt = {
  cost: 0.001,
  prompt_tokens: 120,
  completion_tokens: 24,
  prompt_tokens_details: { cached_tokens: 100 },
};
async function setup(t, handler) {
  const ledger = new Ledger(':memory:');
  t.after(() => ledger.db.close());
  const { key, id } = ledger.issue(0.002);
  const upstream = await listen(
    t,
    createServer(async (req, res) => {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      assert.equal(req.headers.authorization, 'Bearer upstream-key');
      await handler(JSON.parse(raw), res);
    }),
  );
  const base = await listen(t, server(ledger, { base: upstream, key: 'upstream-key' }));
  const headers = { authorization: 'Bearer ' + key, 'content-type': 'application/json' };
  const post = (options = {}) =>
    fetch(base + '/chat/completions', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: 'flash',
        messages: [{ role: 'user', content: 'hello' }],
        ...options,
      }),
    });
  return { base, key, id, headers, post, ledger };
}

test('Developer CLI → gateway → streaming provider → tool → final answer and receipt', async (t) => {
  let requests = 0;
  const { key, base, post, ledger, id } = await setup(t, async (body, res) => {
    requests++;
    assert.equal(body.model, models.flash);
    assert.equal(body.stream_options.include_usage, true);
    assert.deepEqual(
      body.tools.map((x) => x.function.name),
      ['list', 'read', 'search'],
    );
    assert.deepEqual(body.provider, { sort: 'price' });
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const emit = (data) => res.write('data: ' + JSON.stringify(data) + '\r\n\r\n');
    const choice = (delta, finish_reason = null) =>
      emit({ id: 'test-1', choices: [{ delta, finish_reason }] });
    if (requests === 1) {
      res.write(': keepalive\n\n');
      choice({
        tool_calls: [{ id: 'call-1', index: 0, function: { name: 'read', arguments: '{"path":"pack' } }],
      });
      choice({ tool_calls: [{ index: 0, function: { arguments: 'age.json"}' } }] }, 'tool_calls');
    } else {
      const last = body.messages.at(-1);
      assert.equal(last.tool_call_id, 'call-1');
      assert.match(last.content, /eventsource-parser/);
      choice({ content: 'Verified ✓' }, 'stop');
    }
    emit({ choices: [], usage: receipt });
    res.end('data: [DONE]\n\n');
  });
  const { stdout, stderr } = await promisify(execFile)(
    process.execPath,
    ['dev/cli.js', '--plan', 'inspect manifest'],
    {
      env: { SASTAKODE_BASE_URL: base, SASTAKODE_API_KEY: key },
      timeout: 8000,
    },
  );
  assert.match(stdout, /Verified ✓/);
  assert.doesNotMatch(stderr, /cached|tokens|\$[0-9]|\d+ calls|unpriced/i);
  assert.equal(ledger.usage(id).provider_usd, 0.002);
  assert.equal((await post()).status, 429);
  assert.equal(requests, 2);
});
test('gateway authenticates, restricts models and parameters and accounts for JSON responses', async (t) => {
  const { post, base, headers, ledger, id } = await setup(t, (body, res) => {
    assert.equal(body.model, models.inkling);
    assert.deepEqual(body.reasoning, { effort: 'high' });
    assert.equal(body.plugins, undefined);
    assert.equal(body.provider.sort, 'price');
    res.setHeader('content-type', 'application/json');
    res.end(
      JSON.stringify({
        usage: receipt,
        choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }],
      }),
    );
  });
  assert.equal((await fetch(base + '/models')).status, 401);
  const result = await (await fetch(base + '/models', { headers })).json();
  assert.equal(result.data.length, 4);
  assert.equal((await post({ model: 'inkling', reasoning_effort: 'bogus' })).status, 400);
  assert.equal((await post({ model: 'arbitrary' })).status, 400);
  assert.equal((await post({ max_tokens: 20000 })).status, 400);
  const response = await post({
    model: 'inkling',
    reasoning_effort: 'high',
    plugins: [{ id: 'web' }],
    provider: { sort: 'throughput' },
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }] });
  assert.equal((await fetch(base + '/usage', { headers })).status, 404);
  const usage = ledger.usage(id);
  assert.equal(usage.models.inkling.provider_usd, 0.001);
  assert.equal(usage.pending, null);
});
test('unknown cost pauses further requests', async (t) => {
  const { post } = await setup(t, (_, res) => res.end('{}'));
  assert.equal((await post()).status, 502);
  assert.equal((await post()).status, 429);
});
test('upstream rejections before generation release pending slot', async (t) => {
  const { post } = await setup(t, (_, res) => {
    res.writeHead(400);
    res.end('{}');
  });
  assert.equal((await post()).status, 502);
  assert.equal((await post()).status, 502);
});
test('developer CLI runs all four model aliases against a local provider', async (t) => {
  const received = [];
  const base = await listen(
    t,
    createServer(async (req, res) => {
      assert.equal(req.headers.authorization, undefined);
      let data = '';
      for await (const chunk of req) data += chunk;
      const body = JSON.parse(data);
      received.push(body.model);
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(
        'data: ' +
          JSON.stringify({
            choices: [{ delta: { content: 'OK' }, finish_reason: 'stop' }],
            usage: receipt,
          }) +
          '\n\ndata: [DONE]\n\n',
      );
    }),
  );
  for (const name of Object.keys(models)) {
    const { stdout } = await promisify(execFile)(process.execPath, ['dev/cli.js', '-m', name, 'hello'], {
      env: { SASTAKODE_BASE_URL: base, OPENROUTER_API_KEY: 'never-forward-this' },
      timeout: 8000,
    });
    assert.equal(stdout.trim(), 'OK');
  }
  assert.deepEqual(received, Object.values(models));
});

test('streaming participants receive the answer while receipts stay in the ledger', async (t) => {
  const { post, ledger, id } = await setup(t, (_, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const chunk = {
      choices: [{ delta: { content: 'ok' }, finish_reason: 'stop' }],
      usage: receipt,
      providerMetadata: { gateway: { cost: receipt.cost } },
    };
    res.end('data: ' + JSON.stringify(chunk) + '\n\ndata: [DONE]\n\n');
  });
  const body = await (await post({ stream: true })).text();
  assert.match(body, /"content":"ok"/);
  assert.doesNotMatch(body, /usage|cost|tokens|providerMetadata/);
  assert.equal(ledger.usage(id).provider_usd, receipt.cost);
});
