import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdir, realpath } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { git, repository } from './project.js';

// The desktop engine narrows its own umask after loading. Files that Git checks
// out for the user keep the permissions they would get in a terminal.
const umask = process.umask();
const exec = promisify(execFile);

// Previews in project.js ignore user configuration. A checkout the user asked
// for needs it, or line endings and Git LFS files would be written incorrectly.
// repository() already rejects filters defined by the project itself.
async function change(root, ...args) {
  const own = process.umask(umask);
  let running;
  try {
    running = exec(
      '/usr/bin/git',
      ['-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', ...args],
      {
        cwd: root,
        timeout: 600000,
        maxBuffer: 4_000_000,
        env: {
          PATH: process.env.PATH || '/usr/bin:/bin',
          HOME: process.env.HOME,
          LANG: 'C',
          GIT_TERMINAL_PROMPT: '0',
          GIT_NO_LAZY_FETCH: '1',
        },
      },
    );
  } finally {
    process.umask(own);
  }
  return running.catch((error) => {
    const reason = String(error.stderr || '');
    if (/would be overwritten/.test(reason)) {
      const files = reason
        .split('\n')
        .filter((line) => line.startsWith('\t'))
        .map((line) => line.trim());
      throw Error(
        'Nothing was switched. Commit or move these files first: ' +
          files.slice(0, 5).join(', ') +
          (files.length > 5 ? ' and ' + (files.length - 5) + ' more' : ''),
      );
    }
    const line = reason.split('\n').find((s) => /^(error|fatal): /.test(s));
    throw Error(line ? 'Git: ' + line.replace(/^\w+: /, '').slice(0, 300) : 'Git could not finish.');
  });
}

async function open(root) {
  const repo = await repository(root);
  if (!repo) throw Error('Branches are unavailable in this folder.');
  return repo;
}

const maxBranches = 300;
export async function branches(root) {
  const repo = await open(root);
  const [top, trees, refs] = await Promise.all([
    git(root, 'rev-parse', '--show-toplevel'),
    git(root, 'worktree', 'list', '--porcelain'),
    git(
      root,
      'for-each-ref',
      '--sort=-committerdate',
      '--format=%(refname)%00%(committerdate:unix)%00%(worktreepath)%00%(symref)',
      'refs/heads',
      'refs/remotes',
    ),
  ]);
  const here = top.trimEnd();
  const main = trees.split('\n', 1)[0].replace(/^worktree /, '');
  const local = [],
    remote = [];
  for (const line of refs.split('\n')) {
    const [ref, time, tree, symref] = line.split('\0');
    if (!ref || symref) continue;
    const row = { ref, updated: Number(time) * 1000 };
    if (ref.startsWith('refs/heads/')) {
      row.name = ref.slice(11);
      row.current = row.name === repo.branch;
      // Git allows a branch to be checked out in one folder at a time.
      if (tree && tree !== here) row.open = tree === main ? 'project' : 'worktree';
      local.push(row);
    } else {
      row.name = ref.slice(13);
      row.remote = true;
      row.local = row.name.slice(row.name.indexOf('/') + 1);
      remote.push(row);
    }
  }
  const names = new Set(local.map((b) => b.name));
  local.sort((a, b) => Number(b.current) - Number(a.current));
  return {
    current: repo.branch,
    commits: repo.head,
    list: [...local, ...remote.filter((b) => !names.has(b.local))].slice(0, maxBranches),
  };
}

async function find(root, name) {
  const { list, ...rest } = await branches(root);
  return { ...rest, target: list.find((b) => b.name === name) };
}

export async function switchBranch(root, name) {
  const { target } = await find(root, name);
  if (!target) throw Error('That branch no longer exists.');
  if (target.open) throw Error(name + ' is already open in another folder.');
  if (target.current) return name;
  if (target.remote) await change(root, 'switch', '-c', target.local, '--track', target.name);
  else await change(root, 'switch', '--no-guess', name);
  return target.local ?? name;
}

export async function createBranch(root, name) {
  await open(root);
  if (typeof name !== 'string' || !name || name.startsWith('-') || name === 'HEAD')
    throw Error('Choose another branch name.');
  await git(root, 'check-ref-format', 'refs/heads/' + name).catch(() => {
    throw Error('Branch names cannot contain spaces or special characters.');
  });
  await change(root, 'switch', '-c', name);
  return name;
}

const exists = (root, branch) =>
  git(root, 'show-ref', '--verify', '--quiet', 'refs/heads/' + branch).then(
    () => true,
    () => false,
  );

export function slug(text) {
  const words = text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  return words.slice(0, 5).join('-').slice(0, 40).replace(/-$/, '') || 'session';
}

// Create a new branch from the reference and check it out in its own folder.
// The project folder, including uncommitted work, is never touched.
export async function addWorktree(root, { from, text, home }) {
  const { prefix } = await open(root);
  const { target, current, commits } = await find(root, from);
  if (!commits) throw Error('Make a first commit before using a worktree.');
  const detached = !target && from === current;
  if (!target && !detached) throw Error('That branch no longer exists.');
  const base = ((await exists(root, 'sasta')) ? 'sasta-' : 'sasta/') + slug(text);
  let branch = base;
  for (let n = 2; await exists(root, branch); n++) branch = base + '-' + n;
  const parent = path.join(home, path.basename(root));
  await mkdir(parent, { recursive: true });
  const folder = path.join(
    await realpath(parent),
    slug(text) + '-' + randomBytes(3).toString('hex'),
  );
  await change(
    root,
    'worktree',
    'add',
    '--no-track',
    '-b',
    branch,
    folder,
    detached ? 'HEAD' : target.ref,
  );
  const made = { path: folder, branch, from: detached ? 'HEAD' : from, project: root };
  try {
    // A project can be a folder inside a larger repository.
    return { ...made, root: await realpath(path.join(folder, prefix)) };
  } catch {
    await discardWorktree(made);
    throw Error(from + ' does not contain this project folder.');
  }
}

// Only for a worktree that was just created and never used by a session.
export async function discardWorktree({ project, path: folder, branch }) {
  await change(project, 'worktree', 'remove', '--force', folder);
  await change(project, 'branch', '-D', branch);
}
