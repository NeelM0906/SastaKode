import { lstat, mkdir, open, readdir, realpath, rename, unlink } from 'node:fs/promises';
import { constants } from 'node:fs';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { createPatch } from 'diff';

const str = { type: 'string' };
const int = { type: 'integer', minimum: 1 };
function tool(name, description, properties, required = Object.keys(properties)) {
  return {
    type: 'function',
    function: {
      name,
      description,
      parameters: { type: 'object', properties, required, additionalProperties: false },
    },
  };
}
export const tools = [
  tool('list', 'List project files and folders one level deep. Use . for root.', { path: str }),
  tool(
    'read',
    'Read a text file. Optional start and end are inclusive 1-based lines. Use short ranges in long files. Default 100 lines, max 250.',
    { path: str, start: int, end: int },
    ['path'],
  ),
  tool(
    'search',
    'Find literal text under a file or directory. Optional context adds up to 5 adjacent lines each side. Optional suffix keeps only files whose names end in it (e.g. .ts). Implementation folders are searched before tests, docs and fixtures, and tests are still searched when scoped to them. Use . for root.',
    {
      path: str,
      text: str,
      context: { ...int, minimum: 0, maximum: 5 },
      suffix: { type: 'string' },
    },
    ['path', 'text'],
  ),
  tool(
    'edit',
    'Replace one exact unique substring in an existing file. Include surrounding lines to disambiguate.',
    { path: str, before: str, after: str },
  ),
  tool('create', 'Create a new text file and any missing parent directories.', {
    path: str,
    content: str,
  }),
  tool(
    'batch_edit',
    'Review a group of exact replacements together. Changes apply in order within each existing file.',
    {
      edits: {
        type: 'array',
        minItems: 1,
        maxItems: 8,
        items: {
          type: 'object',
          properties: { path: str, before: str, after: str },
          required: ['path', 'before', 'after'],
          additionalProperties: false,
        },
      },
    },
  ),
  tool(
    'shell',
    'Request approval to run a shell command at the project root. Use for tests and builds.',
    { command: str },
  ),
];
const skipped = new Set([
  'node_modules',
  'target',
  'dist',
  'build',
  'vendor',
  '__pycache__',
  'coverage',
  'Pods',
  'DerivedData',
  'venv',
]);
// Directories likely to hold implementation, ranked so they are searched
// first; noise directories (tests, docs, fixtures) are searched last so a
// bounded read budget reaches source before it is spent. Both are still
// searched - only their order changes, and an explicitly scoped root is
// always searched first.
const implDirs = new Set([
  'src',
  'source',
  'lib',
  'libs',
  'app',
  'apps',
  'main',
  'internal',
  'pkg',
  'packages',
  'core',
  'engine',
  'runtime',
  'modules',
  'components',
  'server',
  'client',
  'bin',
  'cmd',
]);
const noiseDirs = new Set([
  'test',
  'tests',
  '__tests__',
  'testing',
  'spec',
  'specs',
  'docs',
  'doc',
  'documentation',
  'examples',
  'example',
  'fixture',
  'fixtures',
  'samples',
  'sample',
  'demo',
  'demos',
  'e2e',
  'storybook',
  'playground',
  'snapshot',
  'snapshots',
  'mock',
  'mocks',
  'testdata',
  'benchmark',
  'benchmarks',
  'bench',
  'scratch',
]);
const dirRank = (name) => (implDirs.has(name) ? 0 : noiseDirs.has(name) ? 2 : 1);

export const denied = (name) =>
  !name ||
  name.startsWith('.') ||
  /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(name) ||
  skipped.has(name) ||
  /^(id_rsa|id_ed25519|credentials(\..*)?|secrets?(\..*)?)$|\.(pem|p12|key|pfx|sqlite(-wal|-shm)?|db|env(\..*)?)$/i.test(
    name,
  );
const maxFile = 512 * 1024;
const maxText = 12000;
const crop = (s) => (s.length <= maxText ? s : s.slice(0, maxText) + '\n[truncated]');

export function clean(s) {
  return String(s).replace(
    /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,
    (c) => JSON.stringify(c).slice(1, -1).replace(c, '�'),
  );
}

export async function resolve(root, name, creating = false) {
  if ((await realpath(root)) !== root) throw Error('Project folder moved. Reopen it to continue.');
  if (name === '.') return root;
  if (
    typeof name !== 'string' ||
    name.includes('\\') ||
    clean(name) !== name ||
    name.split('/').some(denied)
  )
    throw Error(
      'Use a visible, relative project path. Hidden files, secrets and generated folders are excluded.',
    );
  let current = root;
  for (const segment of name.split('/')) {
    current = path.join(current, segment);
    const stat = await lstat(current).catch((e) => {
      if (creating && e.code === 'ENOENT') return null;
      throw e;
    });
    if (stat && !(stat.isDirectory() || stat.isFile()))
      throw Error('Links and special files are excluded.');
    if (stat && (await realpath(current)) !== current) throw Error('Use the exact file path.');
  }
  return current;
}

export async function readText(file) {
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > maxFile)
      throw Error('Expected a regular file up to 512 KiB.');
    const data = await handle.readFile();
    if (data.includes(0)) throw Error('Binary file excluded.');
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data);
  } finally {
    await handle.close();
  }
}

export async function entries(dir) {
  return (await readdir(dir, { withFileTypes: true })).filter(
    (e) => !denied(e.name) && (e.isFile() || e.isDirectory()),
  );
}

async function search(label, dir, text, signal, context = 0, suffix) {
  if (!Number.isSafeInteger(context) || context < 0 || context > 5)
    throw Error('Expected 0–5 lines of context.');
  if (suffix !== undefined && typeof suffix !== 'string') throw Error('Expected a suffix string.');
  function format(file, lines, index, offset) {
    const line = lines[index];
    const match =
      label(file) + ':' + (index + 1) + ': ' + line.slice(offset, offset + 300);
    if (!context) return match;
    const around = (start, end) =>
      lines
        .slice(start, end)
        .map((value, i) => '  ' + (start + i + 1) + '| ' + value.slice(0, 240));
    return [
      ...around(Math.max(0, index - context), index),
      match,
      ...around(index + 1, index + context + 1),
    ].join('\n');
  }
  if (!text) throw Error('Search text cannot be empty.');
  if ((await lstat(dir)).isFile()) {
    const data = await readText(dir);
    const matches = [];
    const lines = data.split('\n');
    for (const [i, line] of lines.entries()) {
      const hit = line.indexOf(text);
      if (hit < 0) continue;
      const start = Math.max(0, hit - 80);
      matches.push(format(dir, lines, i, start));
      if (matches.length === 60) return crop(matches.join('\n') + '\n[limit reached]');
    }
    return crop(matches.join('\n') || 'No matches.');
  }
  // Priority-ordered traversal: implementation folders are drained before
  // ordinary folders, which are drained before test/doc/fixture folders. Each
  // priority level is a FIFO queue with a read cursor, and each directory's
  // children are sorted, so the visit order is deterministic regardless of
  // readdir order without re-sorting the whole queue. The explicitly scoped
  // root starts at the top priority, so tests are still searched when scoped.
  // Traversal is bounded to 4000 directories and 4000 matching files.
  const queues = [[dir], [], []];
  const cursors = [0, 0, 0];
  const matches = [];
  let count = 0,
    size = 0,
    dirs = 0;
  for (;;) {
    signal.throwIfAborted();
    let current = null;
    for (let rank = 0; rank < 3 && current === null; rank++)
      if (cursors[rank] < queues[rank].length) current = queues[rank][cursors[rank]++];
    if (current === null) break;
    if (dirs >= 4000)
      return crop(matches.join('\n') + '\n[directory limit reached, narrow the directory]');
    dirs++;
    if ((await realpath(current)) !== current) continue;
    const items = await entries(current);
    items.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    const files = [];
    for (const item of items) {
      const file = path.join(current, item.name);
      if (item.isDirectory()) queues[dirRank(item.name)].push(file);
      else files.push(file);
    }
    // Keep a bounded number of files open, read in small batches, and stop on
    // cancellation or any budget limit. A suffix skips non-matching files so
    // they do not spend the read budget.
    for (let start = 0; start < files.length; start += 6) {
      signal.throwIfAborted();
      if (count >= 4000 || size >= 24000000 || matches.length >= 60)
        return crop(matches.join('\n') + '\n[limit reached, narrow the directory]');
      const readable = files
        .slice(start, start + 6)
        .filter((file) => !suffix || file.endsWith(suffix))
        .slice(0, 4000 - count);
      if (!readable.length) continue;
      count += readable.length;
      const contents = await Promise.all(readable.map((file) => readText(file).catch(() => null)));
      for (let i = 0; i < contents.length; i++) {
        const data = contents[i];
        if (!data) continue;
        size += data.length;
        if (!data.includes(text)) continue;
        const lines = data.split('\n');
        for (let j = 0; j < lines.length && matches.length < 60; j++) {
          const hit = lines[j].indexOf(text);
          if (hit < 0) continue;
          const offset = Math.max(0, hit - 80);
          matches.push(format(readable[i], lines, j, offset));
        }
      }
    }
  }
  return crop(matches.join('\n') || 'No matches.');
}

async function runShell(root, command, signal, onOutput) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const env = Object.fromEntries(
      ['PATH', 'HOME', 'LANG', 'TMPDIR', 'USER']
        .filter((k) => process.env[k])
        .map((k) => [k, process.env[k]]),
    );
    // Keep explicit offline restrictions without passing arbitrary configuration,
    // registry addresses, or credentials into an agent's command.
    for (const key of ['CARGO_NET_OFFLINE', 'UV_OFFLINE', 'PIP_NO_INDEX', 'npm_config_offline']) {
      const value = process.env[key];
      if (value === '1' || value === 'true') env[key] = value;
    }
    if (process.env.GOPROXY === 'off') env.GOPROXY = 'off';
    const child = spawn('/bin/sh', ['-c', command], {
      cwd: root,
      env,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '',
      remaining = 48000,
      timedOut = false,
      killDenied = false,
      clipped = false;
    let head = '';
    let followup;
    function killGroup() {
      if (child.pid) {
        try {
          process.kill(-child.pid, 'SIGKILL');
        } catch {
          if (child.exitCode === null && !child.signalCode) {
            try {
              child.kill('SIGKILL');
            } catch {
              killDenied = true;
            }
          }
        }
      }
    }
    function stop() {
      killGroup();
      // The shell can be forking while a stop arrives. If a descendant still
      // owns the output pipe, signal the same process group one more time.
      clearTimeout(followup);
      followup = setTimeout(() => {
        killGroup();
        // A restricted host may deny signals or leave a detached descendant
        // holding a pipe. Never hang or claim cancellation succeeded.
        if (child.exitCode === null && !child.signalCode) killDenied = true;
        child.stdout.destroy();
        child.stderr.destroy();
        child.unref();
        if (signal.aborted) reject(signal.reason);
        else resolve('Timed out. Some processes may still be running.\n' + output);
        signal.removeEventListener('abort', stop);
        clearTimeout(timer);
      }, 300);
    }
    const timer = setTimeout(() => {
      timedOut = true;
      stop();
    }, 60000);
    signal.addEventListener('abort', stop, { once: true });
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8');
      stream.on('data', (chunk) => {
        if (head.length < 2500) head += chunk.slice(0, 2500 - head.length);
        if (output.length + chunk.length > maxText) clipped = true;
        output = (output + chunk).slice(-maxText);
        if (onOutput && remaining > 0) {
          onOutput(chunk.slice(0, remaining));
          remaining -= chunk.length;
        }
      });
    }
    child.on('error', (err) => {
      if (err.code === 'EPERM' && (signal.aborted || timedOut)) {
        killDenied = true;
        return;
      }
      reject(err);
    });
    child.on('close', (code, sig) => {
      clearTimeout(timer);
      clearTimeout(followup);
      signal.removeEventListener('abort', stop);
      if (signal.aborted) return reject(signal.reason);
      if (clipped) output = head + '\n[... output shortened ...]\n' + output.slice(head.length);
      const timeout = killDenied ? 'Timed out. Termination could not be confirmed.' : 'Timed out';
      resolve((timedOut ? timeout : 'Exit ' + (code ?? sig)) + '\n' + output);
    });
  });
}

// Files the user attached from outside the project are readable under a name,
// never by absolute path, and never writable.
const attachment = /^attached:([^/]+)(?:\/(.*))?$/;
async function locate(root, mounts, name) {
  const [, mount, rest] = attachment.exec(name) ?? [];
  const label = (base, prefix = '') => (file) =>
    [prefix, path.relative(base, file)].filter(Boolean).join('/');
  if (!mount) return { file: await resolve(root, name), label: label(root) };
  if (!mounts || !Object.hasOwn(mounts, mount)) throw Error('No attachment has that name.');
  const base = mounts[mount];
  if ((await realpath(base)) !== base) throw Error('This attachment moved. Attach it again.');
  return { file: rest ? await resolve(base, rest) : base, label: label(base, 'attached:' + mount) };
}

export async function execute({ root, mounts, approve, plan, signal, onOutput }, call) {
  const name = call.function.name;
  const spec = tools.find((t) => t.function.name === name)?.function.parameters;
  if (!spec) throw Error('Unknown tool.');
  const a = JSON.parse(call.function.arguments);
  if (
    !a ||
    typeof a !== 'object' ||
    spec.required.some((k) =>
      spec.properties[k].type === 'array' ? !Array.isArray(a[k]) : typeof a[k] !== 'string',
    ) ||
    Object.keys(a).some((k) => !Object.hasOwn(spec.properties, k))
  )
    throw Error('Invalid tool arguments.');
  signal.throwIfAborted();
  if (plan && !['read', 'list', 'search'].includes(name)) throw Error('Read-only mode.');
  if (name === 'batch_edit') {
    if (a.edits.length < 1 || a.edits.length > 8) throw Error('Expected 1–8 edits.');
    return editFiles(root, a.edits, false, approve, signal);
  }
  if (name === 'edit' || name === 'create')
    return editFiles(root, [a], name === 'create', approve, signal);
  if (name === 'shell') {
    if (!a.command.trim() || clean(a.command) !== a.command || a.command.length > 4000)
      throw Error('Invalid command.');
    if (!(await approve('Run on this machine, outside any sandbox?\n' + JSON.stringify(a.command))))
      return 'User declined command.';
    await resolve(root, '.');
    return runShell(root, a.command, signal, onOutput);
  }
  // Directory listings mark folders with a trailing slash. Allow the
  // returned spelling on read-only calls. Never normalize parent, hidden,
  // absolute or intermediate components before the usual path checks.
  let visible = a.path;
  if (visible === './') visible = '.';
  else if (visible.startsWith('./')) visible = visible.slice(2);
  if (name !== 'read' && visible.endsWith('/')) visible = visible.slice(0, -1);
  const { file, label } = await locate(root, mounts, visible);
  if (name === 'list')
    return crop(
      (await entries(file))
        .map((e) => label(path.join(file, e.name)) + (e.isDirectory() ? '/' : ''))
        .sort()
        .join('\n') || '(empty)',
    );
  if (name === 'search') return search(label, file, a.text, signal, a.context, a.suffix);
  if (name === 'read') {
    const start = a.start ?? 1;
    if (!Number.isSafeInteger(start) || start < 1) throw Error('Invalid start line.');
    const end = a.end ?? start + 99;
    if (!Number.isSafeInteger(end) || end < start)
      throw Error('End must be an integer at or after start.');
    const lines = (await readText(file)).split('\n');
    return crop(
      'Lines ' +
        start +
        '–' +
        Math.min(lines.length, start + 249, end) +
        ' of ' +
        lines.length +
        '\n' +
        lines.slice(start - 1, Math.min(end, start + 249)).join('\n'),
    );
  }
  throw Error('Unsupported tool.');
}

async function verify(root, change) {
  const { name, create, old } = change;
  const file = await resolve(root, name, create);
  if (create) {
    if (
      await lstat(file).catch((e) => {
        if (e.code !== 'ENOENT') throw e;
      })
    )
      throw Error('File already exists. Read it and use edit to replace a unique section.');
  } else if ((await readText(file)) !== old) {
    throw Error(name + ' changed during review. Read it again.');
  }
}

// Validate the full batch before showing one patch. Files are committed by atomic
// rename individually, so an I/O failure reports exactly which writes succeeded.
async function editFiles(root, edits, create, approve, signal) {
  const byPath = new Map();
  for (const edit of edits) {
    signal.throwIfAborted();
    if (
      !edit ||
      typeof edit.path !== 'string' ||
      (!create && (typeof edit.before !== 'string' || typeof edit.after !== 'string'))
    )
      throw Error('Invalid edit.');
    const name = edit.path;
    if (name.startsWith('attached:')) throw Error('Attachments are read only.');
    if (!byPath.has(name)) {
      const file = await resolve(root, name, create);
      const old = create ? '' : await readText(file);
      const change = { name, file, old, updated: old, create };
      if (create) await verify(root, change);
      byPath.set(name, change);
    }
    const change = byPath.get(name);
    const text = change.updated;
    if (
      !create &&
      (!edit.before ||
        text.indexOf(edit.before) < 0 ||
        text.indexOf(edit.before) !== text.lastIndexOf(edit.before))
    ) {
      const found = edit.before && text.includes(edit.before);
      // Show candidate locations but never guess which occurrence to modify.
      const anchor = edit.before
        .split('\n')
        .map((s) => s.trim())
        .sort((a, b) => b.length - a.length)[0];
      const locations = [];
      if (anchor.length >= 4) {
        for (const [line, value] of text.split('\n').entries()) {
          if (value.includes(anchor)) locations.push(line + 1 + ' ' + value.slice(0, 180));
          if (locations.length === 4) break;
        }
      }
      throw Error(
        name +
          ': Expected exactly one match. ' +
          (found
            ? 'Multiple matches. Include more surrounding lines.'
            : 'No match. Re-read the current section and copy whitespace exactly.') +
          (locations.length
            ? '\nPossible lines in the pending edit snapshot:\n' + locations.join('\n')
            : ''),
      );
    }
    change.updated = create ? edit.content : text.replace(edit.before, () => edit.after);
    if (Buffer.byteLength(change.updated) > maxFile || change.updated.includes('\0'))
      throw Error('Unsupported file content.');
  }
  const changes = [...byPath.values()].filter((c) => c.create || c.old !== c.updated);
  if (!changes.length) return 'Unchanged.';
  let preview = '';
  for (const c of changes) {
    const patch = createPatch(c.name, c.old, c.updated, '', '', { context: 3, timeout: 500 });
    if (!patch || preview.length + patch.length > 32000)
      throw Error('Change too large to review. Split it up.');
    preview += patch;
  }
  signal.throwIfAborted();
  if (!(await approve(preview))) return 'User declined change.';
  signal.throwIfAborted();
  for (const c of changes) await verify(root, c);
  const saved = [];
  try {
    for (const change of changes) {
      const { name, file, updated } = change;
      signal.throwIfAborted();
      if (create) {
        await mkdir(path.dirname(file), { recursive: true });
        await verify(root, change);
        const out = await open(file, 'wx', 0o644);
        try {
          await out.writeFile(updated);
        } finally {
          await out.close();
        }
      } else {
        await verify(root, change);
        const tmp = path.join(path.dirname(file), '.sastakode-' + randomUUID());
        const out = await open(tmp, 'wx', 0o600);
        try {
          await out.writeFile(updated);
          await out.chmod((await lstat(file)).mode & 0o777);
          await verify(root, change);
          signal.throwIfAborted();
          await rename(tmp, file);
        } finally {
          await out.close();
          await unlink(tmp).catch(() => {});
        }
      }
      saved.push(name);
    }
  } catch (e) {
    if (saved.length)
      throw Error('Saved ' + saved.join(', ') + '. Remaining edits stopped: ' + e.message);
    throw e;
  }
  return 'Saved ' + saved.join(', ');
}
