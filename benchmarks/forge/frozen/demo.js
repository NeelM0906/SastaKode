import { mkdtemp, realpath, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

export async function fixture() {
  const dir = await realpath(await mkdtemp(path.join(tmpdir(), 'sastakode-')));
  await writeFile(
    path.join(dir, 'sum.cjs'),
    'function sum(a, b) {\n  return a - b;\n}\n\nmodule.exports = sum;\n',
  );
  await writeFile(
    path.join(dir, 'test.cjs'),
    `const assert = require('node:assert/strict');
const sum = require('./sum.cjs');

const cases = [[2, 3, 5], [5, -2, 3], [0, 0, 0]];
for (const [a, b, expected] of cases) {
  assert.equal(sum(a, b), expected);
  console.log('✓ sum(%d, %d) = %d', a, b, expected);
}
console.log('3 checks passed');
`,
  );
  return dir;
}

// Offline, deterministic decisions. All reads, the edit, and the test go
// through the real tools and the desktop's normal approval flow.
export async function scripted(_, payload, signal, write, usage) {
  signal.throwIfAborted();
  const last = payload.messages.at(-1);
  usage({ cost: 0 });
  const call = (name, args) => ({
    id: 'demo-' + name,
    type: 'function',
    function: { name, arguments: JSON.stringify(args) },
  });
  function reply(content, ...calls) {
    write(content);
    return { role: 'assistant', content, ...(calls.length ? { tool_calls: calls } : {}) };
  }
  if (last.role === 'user') {
    return reply(
      'I’ll compare the addition function with its tests.',
      call('read', { path: 'sum.cjs' }),
      { ...call('read', { path: 'test.cjs' }), id: 'demo-tests' },
    );
  }
  if (last.tool_call_id === 'demo-tests') {
    const implementation = payload.messages.at(-2).content;
    if (implementation.includes('a - b')) {
      if (!payload.tools.some((tool) => tool.function.name === 'edit'))
        return reply(
          'The function subtracts the second argument. Switch to Build to replace `a - b` with `a + b` and run the tests.',
        );
      return reply(
        'The first case expects 5, but `2 - 3` returns −1. I’ll change the operator in `sum.cjs`.',
        call('edit', { path: 'sum.cjs', before: 'a - b', after: 'a + b' }),
      );
    }
    if (implementation.includes('a + b')) return reply('The addition fix is already in place.');
  }
  if (last.content.split('\n', 1)[0] === 'Saved sum.cjs')
    return reply(
      'I’ll check positive, negative and zero inputs.',
      call('shell', { command: 'node test.cjs' }),
    );
  if (last.content === 'User declined change.') return reply('I left the original function unchanged.');
  if (last.content === 'User declined command.')
    return reply('Saved `sum.cjs`. The test command was declined, so the change is unverified.');
  if (last.content.startsWith('Exit 0\n'))
    return reply('Fixed the subtraction bug in `sum.cjs`. The test passed for all three cases.');
  return reply('The demo stopped before I could verify the fix.');
}
