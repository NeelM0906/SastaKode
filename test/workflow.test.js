import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, writeFile, realpath, rm, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { runTurn, session } from '../src/agent.js';
import { execute } from '../src/tools.js';
import { environment, recovery, workflow } from '../src/workflow.js';

async function folder(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'sasta-workflow-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}
const call = (name, args) => ({ id: 'x', function: { name, arguments: JSON.stringify(args) } });

test('environment identifies fixed markers without executing project scripts or sending paths', async (t) => {
  const root = await folder(t);
  await writeFile(join(root, 'setup.py'), 'raise Exception("private")');
  const result = await environment(root);
  assert.match(result, /setup.py/);
  assert.ok(!result.includes(root) && !result.includes('private'));
});
test('failed commands get specific guidance and no invented success', () => {
  assert.match(recovery('Exit 127\nabc'), /dependencies/);
  assert.match(recovery('Exit 0\nRan 0 tests'), /discovery/);
  assert.match(recovery('Timed out\n'), /Narrow/);
  assert.match(recovery('Exit 1\nOperation not permitted'), /restriction/);
  assert.equal(recovery('Exit 1\nassertion failed'), '');
});
test('only unchanged visible reads are elided, across edits and compaction', () => {
  const feedback = workflow();
  const observe = (content) => feedback(call('read', { path: 'f' }), { content }, true, false, 1);
  const first = observe('a'.repeat(900));
  assert.match(observe(first.content).content, /Identical/);
  first.content = 'shortened';
  assert.equal(observe('a'.repeat(900)).content.length, 900);
  assert.equal(observe('b'.repeat(900)).content[0], 'b');
});
test('ambiguous edit reports candidate lines and preserves data', async (t) => {
  const root = await folder(t),
    text = 'hello\nhello';
  await writeFile(join(root, 'a'), text);
  await assert.rejects(
    execute(
      { root, signal: AbortSignal.timeout(2000) },
      call('edit', { path: 'a', before: 'hello', after: 'hi' }),
    ),
    /1 hello\n2 hello/,
  );
  assert.equal(await readFile(join(root, 'a'), 'utf8'), text);
});
test('last round reserves an honest text response, preserves all paired tool ids', async (t) => {
  const root = await folder(t),
    state = session();
  let step = 0;
  await runTurn(state, 'inspect', {
    root,
    maxSteps: 24,
    plan: true,
    signal: AbortSignal.timeout(5000),
    async generate(_, p) {
      if (++step === 24) {
        assert.equal(p.tools, undefined);
        assert.match(p.messages.at(-1).content, /unfinished work/);
        return { role: 'assistant', content: 'Incomplete.' };
      }
      assert.equal(p.tools.length, 3);
      return {
        role: 'assistant',
        tool_calls: [{ ...call('list', { path: '.' }), id: 'c' + step }],
      };
    },
  });
  assert.equal(step, 24);
  assert.equal(state.turns[0].at(-2).tool_call_id, 'c23');
});
test('long shell output retains an early diagnostic and the final status', async (t) => {
  const root = await folder(t);
  const result = await execute(
    { root, signal: AbortSignal.timeout(3000), approve: async () => true },
    call('shell', { command: "printf 'start %18000s end' x" }),
  );
  assert.match(result, /^Exit 0\nstart .*\n.*shortened.*\n.*end$/);
});
test('literal search returns bounded neighboring lines for a directory and file', async (t) => {
  const root = await folder(t);
  await writeFile(join(root, 'example'), 'before\nneedle\nafter\noutside');
  for (const path of ['.', 'example']) {
    const query = (context) =>
      execute(
        { root, signal: AbortSignal.timeout(3000) },
        call('search', { path, text: 'needle', context }),
      );
    assert.equal(await query(1), '  1| before\nexample:2: needle\n  3| after');
    await assert.rejects(query(6), /context/);
  }
});
