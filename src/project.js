import { execFile } from 'node:child_process';
import { realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { createPatch } from 'diff';
import { denied, entries, readText, resolve } from './tools.js';

export async function projectRoot(input) {
  if (typeof input !== 'string' || !path.isAbsolute(input)) throw Error('Select a project folder.');
  const root = await realpath(input);
  if (root === path.parse(root).root || !(await stat(root)).isDirectory())
    throw Error('Select a project folder.');
  return root;
}

export async function checkRoot(root) {
  if ((await projectRoot(root)) !== root) throw Error('This folder moved. Reopen its new location.');
}

const exec = promisify(execFile);
export async function git(root, ...args) {
  const { stdout } = await exec(
    '/usr/bin/git',
    [
      '--no-optional-locks',
      '--literal-pathspecs',
      '-c',
      'core.fsmonitor=false',
      '-c',
      'core.hooksPath=/dev/null',
      ...args,
    ],
    {
      cwd: root,
      timeout: 6000,
      maxBuffer: 2_000_000,
      env: {
        PATH: '/usr/bin:/bin',
        LANG: 'C',
        GIT_NO_LAZY_FETCH: '1',
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_TERMINAL_PROMPT: '0',
      },
    },
  );
  return stdout;
}

export async function repository(root) {
  try {
    const prefix = (await git(root, 'rev-parse', '--show-prefix')).trimEnd();
    const [branch, head, filters] = await Promise.all([
      git(root, 'symbolic-ref', '--quiet', '--short', 'HEAD').catch(() => 'Detached HEAD'),
      git(root, 'rev-parse', '--verify', 'HEAD').catch(() => null),
      git(root, 'config', '--name-only', '--get-regexp', '^filter\\..*\\.(clean|smudge|process)$').catch(
        (e) => {
          if (e.code !== 1) throw e;
          return '';
        },
      ),
    ]);
    // A status/diff in a clone with repository-local filters can execute commands.
    // Treat it as a regular folder for previews rather than running those filters.
    if (filters) return null;
    return { prefix, branch: branch.trim(), head: !!head };
  } catch {
    return null;
  }
}

const visible = (name) => !name.includes('\\') && !name.split('/').some(denied);
const emptyStats = { added: 0, removed: 0 };
function count(text) {
  return text ? text.split('\n').length - Number(text.endsWith('\n')) : 0;
}
async function preview(root, name) {
  return readText(await resolve(root, name));
}

async function changes(root, repo) {
  const [status, counts] = await Promise.all([
    git(
      root,
      'status',
      '--porcelain=v1',
      '-z',
      '--no-renames',
      '--untracked-files=all',
      '--ignore-submodules=all',
      '--',
      '.',
    ),
    repo.head
      ? git(
          root,
          'diff',
          '--no-ext-diff',
          '--no-textconv',
          '--relative',
          '--no-renames',
          '--numstat',
          '-z',
          'HEAD',
          '--',
          '.',
        )
      : '',
  ]);
  const stats = new Map();
  for (const line of counts.split('\0')) {
    const [added, removed, ...parts] = line.split('\t');
    if (parts.length)
      stats.set(parts.join('\t'), { added: Number(added) || 0, removed: Number(removed) || 0 });
  }
  const result = [];
  for (const line of status.split('\0')) {
    if (!line || !line.slice(3).startsWith(repo.prefix)) continue;
    const file = line.slice(3 + repo.prefix.length);
    if (!visible(file)) continue;
    const code = line.slice(0, 2).trim();
    const kind = code === '??' ? 'A' : code[0];
    const entry = { path: file, status: kind, ...(stats.get(file) || emptyStats) };
    result.push(entry);
    if (result.length === 1000) break;
  }
  const untracked = result.filter((e) => e.status === 'A' && !stats.has(e.path)).slice(0, 200);
  for (let i = 0; i < untracked.length; i += 8) {
    await Promise.all(
      untracked.slice(i, i + 8).map(async (entry) => {
        entry.added = count(await preview(root, entry.path).catch(() => ''));
      }),
    );
  }
  return result;
}

// In a folder without Git, retain each edited file's first approved preimage.
// No changes are made by this observer. Arbitrary shell edits need Git to be visible.
export async function remember(data, name, args) {
  if (!['edit', 'create', 'batch_edit'].includes(name)) return;
  if (await repository(data.root)) return;
  const list = name === 'batch_edit' ? args.edits : [args];
  for (const { path: file } of list) {
    if (data.originals.some((e) => e.path === file)) continue;
    const before = name === 'create' ? null : await preview(data.root, file);
    data.originals.push({ path: file, before });
  }
}

function patch(name, before, after) {
  const value = createPatch(name, before || '', after || '', '', '', { timeout: 250 });
  if (!value || value.length > 600000) throw Error('Change too large to preview.');
  return value;
}
async function localChange(data, entry) {
  const { path: file, before } = entry;
  const after = await preview(data.root, file).catch((e) => {
    if (e.code === 'ENOENT') return null;
    throw e;
  });
  if (before === after) return;
  const text = patch(file, before, after);
  const lines = text.split('\n').slice(4);
  return {
    path: file,
    status: before === null ? 'A' : after === null ? 'D' : 'M',
    added: lines.filter((l) => l.startsWith('+')).length,
    removed: lines.filter((l) => l.startsWith('-')).length,
    text,
  };
}

export async function inspect(data, { type, path: name = '.' }) {
  const { id, root } = data;
  await checkRoot(root);
  const result = { type, id, path: name };
  if (type === 'files') {
    const files = await entries(await resolve(root, name));
    result.entries = files
      .map((e) => ({ name: e.name, path: path.join(name, e.name), dir: e.isDirectory() }))
      .sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name));
    return result;
  }
  if (type === 'file') return { ...result, text: await preview(root, name) };
  const repo = await repository(root);
  if (type === 'changes') {
    if (repo) return { ...result, branch: repo.branch, git: true, entries: await changes(root, repo) };
    const entries = [];
    for (const original of data.originals) {
      const change = await localChange(data, original);
      if (change) {
        const { text, ...row } = change;
        entries.push(row);
      }
    }
    return { ...result, git: false, branch: '', entries };
  }
  if (typeof name !== 'string' || !visible(name)) throw Error('Select a visible project file.');
  await resolve(root, name, true);
  if (!repo) {
    const entry = data.originals.find((e) => e.path === name);
    return { ...result, text: (entry && (await localChange(data, entry))?.text) || '' };
  }
  if (repo.head) {
    const text = await git(
      root,
      'diff',
      '--no-ext-diff',
      '--no-textconv',
      '--no-renames',
      '--relative',
      'HEAD',
      '--',
      name,
    );
    if (text) return { ...result, text };
    // A clean tracked file should never be presented as a newly added file.
    const tracked = await git(root, 'ls-files', '--', name);
    if (tracked) return { ...result, text: '' };
  }
  return { ...result, text: patch(name, '', await preview(root, name)) };
}
