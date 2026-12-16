import '../dev/bench.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { globSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { modelProfile } from '../src/profiles.js';

test('every name a benchmark imports from the engine still resolves', async () => {
  const wanted = new Map();
  for (const file of globSync('benchmarks/*/*.mjs'))
    for (const [, names, path] of readFileSync(file, 'utf8').matchAll(
      /^import\s*\{([^}]+)\}\s*from\s*'(\.\.\/\.\.\/src\/[\w.]+)'/gm,
    ))
      for (const name of names.split(',')) wanted.set(path + ' ' + name.trim(), path);
  assert.ok(wanted.size > 8);
  // Import through a file in benchmarks/, where the loader applies.
  const probe = 'benchmarks/native/.probe-' + process.pid + '.mjs';
  writeFileSync(probe, 'export const load = (path) => import(path);\n');
  try {
    const { load } = await import('../' + probe);
    for (const [key, path] of wanted)
      assert.ok(key.split(' ')[1] in (await load(path)), key);
  } finally {
    rmSync(probe);
  }
});
test('exact supplier IDs get the same guidance as public names', () => {
  assert.equal(modelProfile('alibaba/qwen4-35b-a3b').instruction, modelProfile('qwen4').instruction);
  assert.equal(modelProfile('qwen/qwen4-35b-a3b-mock').instruction, '');
});
