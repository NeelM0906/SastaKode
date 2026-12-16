import test from 'node:test';
import assert from 'node:assert/strict';
import { runTurn, session } from '../src/agent.js';

function install(t, { finish = 'length', cost = 0.01, content = '', always = false } = {}) {
  const requests = [];
  const approvals = [];
  t.mock.method(globalThis, 'fetch', async (_, raw) => {
    requests.push(JSON.parse(raw.body));
    const partial = requests.length === 1 || always;
    const message = partial
      ? {
          content,
          tool_calls: [
            {
              id: 'do-not-run',
              type: 'function',
              function: { name: 'shell', arguments: '{"command":"echo never"}' },
            },
          ],
        }
      : { content: 'Done' };
    return Response.json({
      choices: [{ message, finish_reason: partial ? finish : 'stop' }],
      usage: { prompt_tokens: 100, completion_tokens: 8192, cost },
    });
  });
  const state = session();
  const turn = (budget = 1) =>
    runTurn(state, 'Check this', {
      model: 'test',
      config: { base: 'https://example.invalid/v1', key: 'unused' },
      approve: async (x) => {
        approvals.push(x);
        return false;
      },
      budget,
      signal: AbortSignal.timeout(2000),
    });
  return { state, turn, requests, approvals };
}
test('confirmed length finish discards every partial tool and meters the shorter request', async (t) => {
  const { state, turn, requests, approvals } = install(t);
  await turn();
  assert.equal(state.calls, 2);
  assert.equal(state.cost, 0.02);
  assert.equal(approvals.length, 0);
  assert.equal(requests.length, 2);
  assert.match(requests[1].messages.at(-1).content, /output limit/);
  assert.doesNotMatch(JSON.stringify(requests[1]), /do-not-run/);
  assert.equal(state.turns[0][0].content, 'Check this');
  assert.equal(state.turns[0].length, 2);
});
for (const [name, opts, budget = 1] of [
  ['unpriced response', { cost: null }],
  ['spent budget', {}, 0.01],
  ['streamed text', { content: 'partial' }],
  ['other finish', { finish: 'content_filter' }],
  ['second truncation', { always: true }],
]) {
  test('recovery stops on ' + name, async (t) => {
    const { state, turn, requests, approvals } = install(t, opts);
    await assert.rejects(turn(budget), /output limit|Incomplete/);
    assert.equal(approvals.length, 0);
    assert.equal(requests.length, opts.always ? 2 : 1);
    assert.equal(state.calls, requests.length);
  });
}
