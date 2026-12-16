// Runs the --smoke app against the real gateway code with an in-memory ledger and
// a scripted model. No keys, accounts or paid requests. Needs `npm ci` in cloud/.
// Usage: node native/smoke.mjs [ui] [bridge] [agent]
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { promisify } from 'node:util';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash, randomBytes } from 'node:crypto';
import assert from 'node:assert/strict';
import { handler } from '../cloud/api/pilot.js';
import { initial, storage } from '../cloud/lib/store.js';
import { models, vercelModels } from '../cloud/lib/provider.js';

const operator = randomBytes(32).toString('hex');
let state = initial();
const store = storage(
  async () => ({ state: structuredClone(state), etag: String(state.revision) }),
  async (next, tag) => {
    if (String(state.revision) !== tag) return false;
    state = next;
    return true;
  },
  async () => {},
);

const turns = [
  (last) => {
    assert.match(last.content, /sum.cjs/);
    return { name: 'read', args: { path: 'sum.cjs' } };
  },
  (last) => {
    assert.match(last.content, /a - b/);
    return {
      text: ['I found a subtraction in the addition function.'],
      name: 'edit',
      args: { path: 'sum.cjs', before: 'a - b', after: 'a + b' },
    };
  },
  (last) => {
    assert.match(last.content, /Saved sum.cjs/);
    return { name: 'shell', args: { command: 'node test.cjs' } };
  },
  (last) => {
    assert.match(last.content, /3 checks passed/);
    return { text: ['Verified ', 'all three checks.'] };
  },
];
let stage,
  step = 0,
  switched = 0,
  failure;
async function supplier(url, { body, headers }) {
  // Only the agent script needs answers. Elsewhere a message ends in a neutral error.
  if (stage !== 'agent') return Response.json({}, { status: 429 });
  try {
    const { messages, model, tools, reasoning } = JSON.parse(body);
    // The first supplier always refuses, so each turn proves the switch.
    if (headers.authorization === 'Bearer first') {
      assert.equal(model, models.qwen4);
      switched++;
      return Response.json({ error: { message: 'OpenRouter: rate limited upstream' } }, { status: 429 });
    }
    if (step === turns.length)
      return Response.json({ error: { message: 'Vercel AI Gateway: no providers available' } }, { status: 429 });
    assert.equal(headers.authorization, 'Bearer second');
    assert.equal(model, vercelModels.qwen4);
    assert.equal(reasoning.effort, 'high');
    assert.ok(tools.find((t) => t.function.name === 'edit'));
    const { text = [], name, args } = turns[step](messages.at(-1));
    const events = text.map((content) => ({ choices: [{ delta: { content }, finish_reason: null }] }));
    if (name) {
      const encoded = JSON.stringify(args);
      const call = (extra) => ({ choices: [{ delta: { tool_calls: [{ index: 0, ...extra }] }, finish_reason: null }] });
      events.push(call({ id: 'tool' + step, type: 'function', function: { name, arguments: encoded.slice(0, 5) } }));
      events.push(call({ function: { arguments: encoded.slice(5) } }));
    }
    events.at(-1).choices[0].finish_reason = name ? 'tool_calls' : 'stop';
    events.push({
      choices: [],
      usage: { cost: 0.001, prompt_tokens: 500, completion_tokens: 50, prompt_tokens_details: { cached_tokens: 250 } },
    });
    step++;
    return new Response(events.map((e) => 'data: ' + JSON.stringify(e) + '\n\n').join('') + 'data: [DONE]\n\n', {
      headers: { 'content-type': 'text/event-stream' },
    });
  } catch (error) {
    failure ??= error;
    return Response.json({}, { status: 400 });
  }
}
const env = {
  PILOT_ADMIN_SHA256: createHash('sha256').update(operator).digest('hex'),
  OPENROUTER_API_KEY: 'first',
  AI_GATEWAY_API_KEY: 'second',
};
const api = createServer(handler(store, env, supplier));
api.listen(0, '127.0.0.1');
await once(api, 'listening');
const base = 'http://127.0.0.1:' + api.address().port + '/v1';
async function admin(op, body = {}) {
  const response = await fetch(base + '/admin/' + op, {
    method: 'POST',
    headers: { authorization: 'Bearer ' + operator, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  assert.equal(response.status, 200, await response.clone().text());
  return response.json();
}
const temp = await mkdtemp(join(tmpdir(), 'sasta-webkit-'));
const picked = process.argv.slice(2);
try {
  await admin('configure', { limit: 5000000, seats: 10 });
  await admin('resume', { confirmed: true });
  for (const name of picked.length ? picked : ['ui', 'bridge', 'agent']) {
    stage = name;
    const { invite } = (await admin('issue')).invites[0];
    const script = join(temp, name + '.js');
    await writeFile(
      script,
      'const invite = ' + JSON.stringify(invite) + ';\n' + (await readFile('native/' + name + '-smoke.js', 'utf8')),
    );
    const { stdout } = await promisify(execFile)(
      '.build/Smoke.app/Contents/MacOS/Sastakode',
      ['--script', script, '--snapshot', '.build/smoke-' + name + '.png'],
      { timeout: 60000, env: { ...process.env, SASTAKODE_DEV_GATEWAY: base } },
    ).catch((error) => {
      throw failure ?? Error(name + ': ' + (error.stdout + error.stderr || error.message));
    });
    console.log(stdout.trim());
    if (name !== 'agent') continue;
    assert.equal(step, turns.length);
    assert.equal(switched, turns.length + 1);
    const { spent, models: rows, pending } = await admin('status');
    // Both suppliers refused the last request, so only four turns are billed.
    assert.equal(spent, 4000);
    assert.ok(rows.every((r) => r.calls === 0 || r.provider === 'Vercel' || r.cost === 0));
    assert.equal(pending?.length ?? 0, 0);
  }
} finally {
  api.closeAllConnections();
  api.close();
  await rm(temp, { recursive: true, force: true });
}
