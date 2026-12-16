import { randomUUID } from 'node:crypto';
import { mkdir, open, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { denied, entries, readText, resolve } from './tools.js';

export const maxAttachments = 10;
const maxPhoto = 5 * 1024 * 1024;
const maxText = 512 * 1024;
const excluded = 'Hidden files, secrets and generated folders are excluded.';
const unsupported = 'Attach photos up to 5 MB, text files up to 512 KB, or folders.';

// Trust the content, not the extension.
function photoType(bytes) {
  const head = bytes.subarray(0, 12).toString('latin1');
  if (head.startsWith('\x89PNG\r\n\x1a\n')) return 'png';
  if (head.startsWith('\xff\xd8\xff')) return 'jpeg';
  if (/^GIF8[79]a/.test(head)) return 'gif';
  if (head.startsWith('RIFF') && head.slice(8) === 'WEBP') return 'webp';
}
const size = (n) =>
  n < 1024
    ? n + ' B'
    : n < 1048576
      ? Math.round(n / 1024) + ' KB'
      : (n / 1048576).toFixed(1) + ' MB';
const url = (type, bytes) => 'data:image/' + type + ';base64,' + bytes.toString('base64');

async function countFiles(folder) {
  const queue = [folder];
  let count = 0;
  for (let i = 0; i < queue.length && i < 400 && count < 1000; i++)
    for (const item of await entries(queue[i]).catch(() => []))
      if (item.isDirectory()) queue.push(path.join(queue[i], item.name));
      else count++;
  return count >= 1000 || queue.length > 400 ? 'Over ' + count + ' files' : count === 1 ? '1 file' : count + ' files';
}

function fromBytes(name, bytes) {
  const type = photoType(bytes);
  if (type) {
    if (bytes.length > maxPhoto) throw Error(unsupported);
    return { kind: 'photo', name, type, bytes, note: size(bytes.length) };
  }
  if (bytes.length > maxText || bytes.includes(0)) throw Error(unsupported);
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw Error(unsupported);
  }
  return { kind: 'text', name, bytes, note: size(bytes.length) };
}

export async function fromPath(file) {
  const name = path.basename(file);
  const real = await realpath(file);
  if (denied(name) || denied(path.basename(real))) throw Error(excluded);
  const info = await stat(real);
  if (info.isDirectory()) {
    if (real === path.parse(real).root) throw Error('Choose a smaller folder.');
    return { kind: 'folder', name, path: real, note: await countFiles(real) };
  }
  if (!info.isFile() || info.size > maxPhoto) throw Error(unsupported);
  const handle = await open(real);
  const head = Buffer.alloc(12);
  try {
    await handle.read(head, 0, 12, 0);
  } finally {
    await handle.close();
  }
  if (photoType(head)) return fromBytes(name, await readFile(real));
  await readText(real).catch(() => {
    throw Error(unsupported);
  });
  return { kind: 'text', name, path: real, note: size(info.size) };
}

// Dropped files arrive as content. The web view never learns their location.
export function fromData(name, data) {
  if (typeof name !== 'string' || typeof data !== 'string' || denied(name) || /[/\\]/.test(name))
    throw Error(excluded);
  return fromBytes(name, Buffer.from(data, 'base64'));
}

export const preview = ({ kind, name, note, type, bytes }) => ({
  kind,
  name,
  note,
  ...(kind === 'photo' ? { src: url(type, bytes) } : {}),
});

export const loadPhoto = (folder) => async (name) =>
  url(path.extname(name).slice(1), await readFile(path.join(folder, name)));

// Prefer ordinary project paths, so attached project files stay editable.
async function projectPath(roots, file) {
  for (const [i, base] of roots.entries()) {
    const name = path.relative(base, file);
    if (name === '' || name.startsWith('..') || path.isAbsolute(name)) continue;
    if (await resolve(roots[0], name).then(() => true, () => false)) return name;
    if (i === 0) return null;
  }
  return null;
}

// Save what later requests need, and describe the files for the model.
export async function keep(items, { folder, root, project, mounts = {} }) {
  const photos = [],
    lines = [];
  mounts = { ...mounts };
  if (items.some((item) => item.bytes)) await mkdir(folder, { recursive: true, mode: 0o700 });
  for (const item of items) {
    if (item.kind === 'photo') {
      const name = randomUUID() + '.' + item.type;
      await writeFile(path.join(folder, name), item.bytes, { mode: 0o600 });
      photos.push(name);
      continue;
    }
    let { path: file } = item;
    const inside = file && (await projectPath([root, project].filter(Boolean), file));
    if (inside) {
      lines.push('- ' + JSON.stringify(inside) + (item.kind === 'folder' ? ' (project folder)' : ' (project file)'));
      continue;
    }
    if (!file) {
      file = path.join(await realpath(folder), randomUUID() + '.txt');
      await writeFile(file, item.bytes, { mode: 0o600 });
    }
    const { name: stem, ext } = path.parse(item.name);
    let name = item.name;
    for (let n = 2; Object.hasOwn(mounts, name) && mounts[name] !== file; n++)
      name = stem + '-' + n + ext;
    mounts[name] = file;
    lines.push('- ' + JSON.stringify('attached:' + name) + ' (' + (item.kind === 'folder' ? 'folder' : 'text file') + ', read only)');
  }
  return {
    mounts,
    photos,
    intro: lines.length
      ? 'The user attached these. Open them with the list, read and search tools using the exact path shown:\n' +
        lines.join('\n') +
        '\n\n'
      : '',
  };
}

export const forget = (folder) => rm(folder, { recursive: true, force: true });
