import test from 'node:test';
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtemp, realpath, writeFile, mkdir, rm } from 'node:fs/promises';
import { execute } from '../src/tools.js';

async function folder(t) {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'sasta-nav-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}
async function put(root, rel, content) {
  await mkdir(join(root, dirname(rel)), { recursive: true });
  await writeFile(join(root, rel), content);
}
const call = (name, args) => ({ id: 'x', function: { name, arguments: JSON.stringify(args) } });
const find = (root, args) =>
  execute({ root, signal: AbortSignal.timeout(5000) }, call('search', args));

test('implementation folders are searched before docs and tests, deterministically', async (t) => {
  const root = await folder(t);
  // Readdir order is filesystem-dependent. Lexical order is docs < src < test,
  // so a naive walk would report docs first. Priority ordering must lead with src.
  await put(root, 'src/a.js', 'M src');
  await put(root, 'test/b.js', 'M test');
  await put(root, 'docs/c.md', 'M docs');
  const result = await find(root, { path: '.', text: 'M' });
  assert.equal(result, 'src/a.js:1: M src\ndocs/c.md:1: M docs\ntest/b.js:1: M test');
});

test('an explicitly scoped test folder is still searched', async (t) => {
  const root = await folder(t);
  await put(root, 'test/only.js', 'M scoped');
  await put(root, 'src/impl.js', 'M impl');
  const result = await find(root, { path: 'test', text: 'M' });
  assert.equal(result, 'test/only.js:1: M scoped');
});

test('a basename suffix restricts which files spend the read budget', async (t) => {
  const root = await folder(t);
  await put(root, 'src/alpha.ts', 'M alpha');
  await put(root, 'src/beta.js', 'M beta');
  await put(root, 'src/gamma.ts', 'M gamma');
  const all = await find(root, { path: '.', text: 'M' });
  assert.equal(all, 'src/alpha.ts:1: M alpha\nsrc/beta.js:1: M beta\nsrc/gamma.ts:1: M gamma');
  const ts = await find(root, { path: '.', text: 'M', suffix: '.ts' });
  assert.equal(ts, 'src/alpha.ts:1: M alpha\nsrc/gamma.ts:1: M gamma');
  assert.doesNotMatch(ts, /beta/);
  // A directly named file is searched even when its name lacks the suffix.
  const direct = await find(root, { path: 'src/beta.js', text: 'M', suffix: '.ts' });
  assert.equal(direct, 'src/beta.js:1: M beta');
});

test('match budget is retained: 60 results then a limit marker', async (t) => {
  const root = await folder(t);
  for (let i = 0; i < 70; i++) await put(root, `src/f${String(i).padStart(2, '0')}.js`, 'M hit');
  const result = await find(root, { path: '.', text: 'M' });
  assert.ok(result.endsWith('[limit reached, narrow the directory]'));
  assert.equal(result.split('\n').filter((l) => l.endsWith(':1: M hit')).length, 60);
});

test('an aborted signal stops search and a non-string suffix is rejected', async (t) => {
  const root = await folder(t);
  await put(root, 'src/a.js', 'M');
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    execute({ root, signal: controller.signal }, call('search', { path: '.', text: 'M' })),
    (err) => err.name === 'AbortError',
  );
  await assert.rejects(find(root, { path: '.', text: 'M', suffix: 42 }), /suffix/);
});
