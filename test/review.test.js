import test from 'node:test';
import assert from 'node:assert/strict';
import { checkEvidence } from '../src/checks.js';
import { session, runTurn } from '../src/agent.js';
import { realpath } from 'node:fs/promises';
test('mixed, zero and double digit summaries are distinguished', () => {
  for (const [cmd, output, expected] of [
    ['pytest', '10 passed in 1s', 'passed'],
    ['pytest', '2 passed, 1 failed', 'failed'],
    ['echo pytest', '10 passed', 'unknown'],
    ['cargo test', 'test result: ok. 0 passed; 0 failed', 'empty'],
    ['node --test', 'ℹ pass 3\nℹ fail 0', 'passed'],
    ['python -m unittest', 'Ran 0 tests in 0.1s\nOK', 'empty'],
    ['python -m unittest', 'Ran 3 tests in 0.1s\nOK', 'passed'],
  ])
    assert.equal(checkEvidence(cmd, 'Exit 0\n' + output), expected, cmd);
});
test('alternating duplicate commands respect an explicit limit and keep progress private', async () => {
  let n = 0;
  const state = session();
  await runTurn(state, 'check', {
    maxSteps: 24,
    root: await realpath(process.cwd()),
    signal: AbortSignal.timeout(10000),
    approve: async () => true,
    async generate(_, p) {
      for (const m of p.messages) assert.ok(!('progress' in m || 'progressKey' in m));
      if (++n === 24) {
        assert.equal(p.tools, undefined);
        return { role: 'assistant', content: 'done' };
      }
      return {
        role: 'assistant',
        tool_calls: [
          {
            id: 'c' + n,
            function: { name: 'shell', arguments: JSON.stringify({ command: 'echo ' + (n % 2) }) },
          },
        ],
      };
    },
  });
  assert.doesNotMatch(JSON.stringify(state), /progressKey/);
});
