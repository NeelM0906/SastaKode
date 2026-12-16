import { access, lstat } from 'node:fs/promises';
import { constants } from 'node:fs';
import { join, isAbsolute } from 'node:path';
import { checkEvidence } from './checks.js';
import { compactDiagnostics } from './diagnostics.js';

const manifests = [
  [
    ['pyproject.toml', 'setup.py', 'requirements.txt', 'pytest.ini'],
    ['python3', 'python', 'pytest', 'uv'],
  ],
  [['package.json'], ['node', 'npm', 'bun', 'pnpm', 'yarn']],
  [['Cargo.toml'], ['cargo', 'rustc']],
  [['go.mod'], ['go']],
  [['Makefile'], ['make']],
  [['Package.swift'], ['swift']],
];

// Inspect only fixed filenames. Never evaluate project scripts or send paths,
// versions, registry settings or environment values to a provider.
export async function environment(root) {
  if (!root) return '';
  const found = async (name) => lstat(join(root, name)).catch(() => null);
  const names = manifests.flatMap(([files]) => files);
  const present = new Set(
    (
      await Promise.all(names.map(async (name) => ((await found(name))?.isFile() ? name : null)))
    ).filter(Boolean),
  );
  if (!present.size) return '';
  const commands = manifests
    .filter(([files]) => files.some((f) => present.has(f)))
    .flatMap(([, bins]) => bins);
  const paths = (process.env.PATH || '').split(':').filter(isAbsolute);
  const available = (
    await Promise.all(
      commands.map(async (bin) => {
        for (const dir of paths) {
          try {
            await access(join(dir, bin), constants.X_OK);
            return bin;
          } catch {
            /* Try the next directory. */
          }
        }
      }),
    )
  ).filter(Boolean);
  const dirs = [];
  for (const dir of ['.venv', 'node_modules'])
    if ((await found(dir))?.isDirectory()) dirs.push(dir);
  const offline = ['CARGO_NET_OFFLINE', 'UV_OFFLINE', 'PIP_NO_INDEX', 'npm_config_offline'].filter(
    (key) => ['1', 'true'].includes(process.env[key]),
  );
  if (process.env.GOPROXY === 'off') offline.push('GOPROXY');
  return (
    'Root markers: ' +
    [...present, ...dirs].join(', ') +
    '. Detected on PATH: ' +
    (available.join(', ') || 'none of the usual tools') +
    '.' +
    (offline.length ? ' Offline restrictions: ' + offline.join(', ') + '.' : '')
  );
}

export function recovery(result) {
  if (result.startsWith('Timed out'))
    return 'Narrow the check to the affected case. Avoid repeating the full command.';
  if (
    /permission denied|operation not permitted|network is unreachable|could not resolve host|offline mode|network access is disabled/i.test(
      result,
    )
  )
    return 'Respect the environment restriction. Try a local check with available dependencies or report the blocker.';
  if (
    /moduleNotFoundError|no module named|cannot find (package|module)|command not found|not found in .?PATH|^Exit 127\n|no matching package named/i.test(
      result,
    )
  )
    return 'Check the project runner, working directory and local dependencies. Prefer an existing environment or a minimal reproduction. Do not install packages without permission.';
  if (/no tests ran|no tests collected|no tests found|found 0 tests|ran 0 tests\b/i.test(result))
    return 'Check discovery and the test selector. Zero tests do not verify the change.';
  return '';
}

export function workflow() {
  let edited = false,
    commandSinceEdit = false,
    previousFailure,
    lastReminder;
  const seen = new Map();
  return function feedback(call, message, ok, declined, step, plan, maxSteps = 24) {
    const { name, arguments: args } = call.function;
    const text = message.content;
    const key = name + args;
    let hint = '';
    if (
      !declined &&
      ['edit', 'create', 'batch_edit'].includes(name) &&
      /^(Tool error: )?Saved /.test(text)
    ) {
      edited = true;
      commandSinceEdit = false;
      if (ok) hint = 'Verify the changed behavior with a focused check now.';
    }
    if (name === 'shell' && !declined && !text.startsWith('Tool error:')) {
      commandSinceEdit = edited;
      let command = '';
      try {
        command = JSON.parse(args).command ?? '';
      } catch {
        /* command unknown */
      }
      const evidence = checkEvidence(command, text);
      if (text.startsWith('Timed out')) hint = recovery(text);
      else if (evidence === 'empty')
        hint =
          'No positive test evidence. Check the selector and discovery before claiming success.';
      else if (evidence === 'passed' || evidence === 'failed') {
        // Clear test output: compact only when long.
        if (text.length > 5000) message.content = compactDiagnostics(text);
        if (evidence === 'passed')
          hint = edited
            ? 'This command reported passing tests. Check that they cover the requested behavior and regressions, then finish.'
            : 'This command reported passing tests.';
        else
          hint = 'Tests failed. Fix the remaining failures and re-run the check before finishing.';
      } else if (
        !ok ||
        /no tests ran|no tests collected|no tests found|found 0 tests|ran 0 tests\b/i.test(text)
      )
        hint = recovery(text);
      else if (edited)
        hint =
          'Exit 0 alone is insufficient. If the requested behavior and regressions are covered, finish now. State what actually ran.';
    }
    if (!ok && !declined) {
      if (key === previousFailure)
        hint += ' This action failed again. Change approach or report the limitation.';
      previousFailure = key;
    } else previousFailure = undefined;
    if (ok && ['list', 'read', 'search'].includes(name) && text.length > 800) {
      // The operation still ran. Only elide an exact result that is still
      // available in this turn, including after context compaction.
      const last = seen.get(key);
      if (last?.content === text)
        message.content =
          'Identical to the earlier result of this call in this turn. Use that result.';
      else seen.set(key, message);
    }
    if (
      !plan &&
      !edited &&
      !declined &&
      [6, 11].includes(step) &&
      lastReminder !== step &&
      ['list', 'read', 'search'].includes(name)
    ) {
      lastReminder = step;
      hint +=
        ' For implementation requests, focus on the cause now. If located, make the smallest complete fix and check it. Otherwise use one targeted query to resolve the missing evidence.';
    }
    const toolRounds = maxSteps - 1 - step;
    if (
      lastReminder !== step &&
      ([16, 20, 22].includes(step) || (step === 23 && plan) || (step > 24 && toolRounds <= 4))
    ) {
      lastReminder = step;
      hint +=
        ' ' +
        toolRounds +
        ' tool rounds left. ' +
        (edited && !commandSinceEdit ? 'Latest edits have no subsequent command. ' : '') +
        (toolRounds === 0
          ? 'Give an honest handoff including unfinished work and failed or missing checks.'
          : 'Prioritize the requested fix and focused verification.');
    }
    if (hint) message.content += '\n[Agent guidance] ' + hint.trim();
    return message;
  };
}
