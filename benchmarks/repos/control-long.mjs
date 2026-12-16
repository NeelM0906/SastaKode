// Supplemental check for the prior engine. Reuse the frozen paid proxy, lock,
// journal and grader. Only the schedule and reporting phase differ.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
assert.deepEqual(process.argv.slice(2), ['long', '--paid']);
const file = new URL('./long-run.mjs', import.meta.url);
const source = readFileSync(file, 'utf8');
const from = "JSON.parse(readFileSync(dir+'long.json'))";
const control = source
  .replace("from './dialogue.mjs'", "from '" + new URL('./dialogue.mjs', file).href + "'")
  .replace("from '../../src/provider.js'", "from '" + new URL('../../src/provider.js', file).href + "'")
  .replace("const revision=phase;", "const revision='control-long';")
  .replace(from, from + ".filter(r=>r.agent==='sastakode').map(r=>({...r,agent:'control'}))");
assert(control.includes("const revision='control-long';"));
assert(control.includes("agent:'control'"));
await import('data:text/javascript;base64,' + Buffer.from(control).toString('base64'));
