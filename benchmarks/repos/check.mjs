import { invoke } from './isolated.mjs';
import { cpSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const tasks = JSON.parse(readFileSync('.build/repos/tasks.json'));
for (const task of tasks)
  for (const kind of ['starters', 'reference']) {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'sasta-grade-')));
    try {
      cpSync('.build/repos/' + kind + '/' + task.id, root + '/work', { recursive: true });
      cpSync('.build/repos/private/' + task.id + '/held.mjs', root + '/work/held.mjs');
      for (const f of ['smoke.mjs', 'held.mjs']) {
        const test = await invoke(root, process.execPath, [f], null, {}, 6000);
        const good = test.code === 0 && (f === 'smoke.mjs' || test.output.includes('CHECKS_COMPLETED'));
        if (
          good !== (kind === 'reference') ||
          (!good && !/AssertionError|TypeError|MODULE_NOT_FOUND/.test(test.error))
        ) {
          process.exitCode = 1;
          console.log(task.id, kind, f, test.code, test.error.slice(0, 500));
        }
      }
    } finally {
      rmSync(root, { force: true, recursive: true });
    }
  }
if (!process.exitCode) console.log('All starter failures and reference passes verified', tasks.length);
