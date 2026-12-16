import test from 'node:test';
import assert from 'node:assert/strict';
import { realpath } from 'node:fs/promises';
import { execute } from '../src/tools.js';

test('approved commands inherit explicit offline flags and exclude registry settings and secrets', async (t) => {
  const vars = {
    CARGO_NET_OFFLINE: 'true',
    PIP_NO_INDEX: '1',
    UV_OFFLINE: 'true',
    npm_config_offline: 'true',
    GOPROXY: 'off',
    CARGO_REGISTRIES_PRIVATE_TOKEN: 'test-credential',
    PIP_INDEX_URL: 'https://example.invalid',
  };
  const original = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  t.after(() => {
    for (const [k, v] of Object.entries(original)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });
  const options = {
    root: await realpath(process.cwd()),
    signal: AbortSignal.timeout(4000),
    approve: async () => true,
  };
  const call = { function: { name: 'shell', arguments: JSON.stringify({ command: '/usr/bin/env' }) } };
  Object.assign(process.env, vars);
  const output = (await execute(options, call)).split('\n');
  for (const [k, v] of Object.entries(vars).slice(0, 5)) assert.ok(output.includes(k + '=' + v));
  assert.doesNotMatch(output.join('\n'), /test-credential|example\.invalid/);
  for (const k of Object.keys(vars)) process.env[k] = 'disallowed-value';
  assert.doesNotMatch(await execute(options, call), /disallowed-value/);
});
