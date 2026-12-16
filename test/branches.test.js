import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once, EventEmitter } from 'node:events';
import { access, mkdir, mkdtemp, readFile, realpath, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { Desktop } from '../src/desktop.js';
import { slug } from '../src/branches.js';
import { models } from '../src/models.js';

async function setup(t) {
  const top = await realpath(await mkdtemp(join(tmpdir(), 'sasta-branch-')));
  t.after(() => rm(top, { recursive: true, force: true }));
  const root = join(top, 'project');
  await mkdir(root);
  const git = (...args) =>
    execFileSync(
      '/usr/bin/git',
      ['-c', 'user.name=Local', '-c', 'user.email=test@example.invalid', ...args],
      {
        cwd: root,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { PATH: '/usr/bin:/bin', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' },
      },
    ).trim();
  const events = [],
    bus = new EventEmitter();
  const file = join(top, 'sessions.sqlite');
  const make = () =>
    new Desktop(
      file,
      (event) => {
        events.push(structuredClone(event));
        bus.emit(event.type, event);
      },
      async (base, action) => (action === 'get' ? 'fixture-key' : undefined),
      { worktrees: join(top, 'trees') },
    );
  let app = make();
  t.after(() => app.close());
  const send = (type, extra = {}) => app.handle({ type, id: app.activeId, ...extra });
  const last = (type) => events.findLast((e) => e.type === type);
  const restart = async () => {
    await app.close();
    app = make();
    await send('init');
  };
  await send('init');
  return { top, root, git, events, send, last, restart, bus, file, get app() { return app; } };
}
async function repo(t) {
  const h = await setup(t);
  h.git('init', '-q', '-b', 'main');
  await writeFile(join(h.root, 'a.txt'), 'one\n');
  h.git('add', '.');
  h.git('commit', '-qm', 'one');
  h.git('switch', '-qc', 'other');
  await writeFile(join(h.root, 'a.txt'), 'two\n');
  h.git('commit', '-qam', 'two');
  h.git('switch', '-q', 'main');
  await h.send('new', { root: h.root });
  return h;
}
// Records requests and answers each with a final message.
function model(t, reply = () => ({ message: { content: 'Done.' }, finish_reason: 'stop' })) {
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, { body }) => {
    requests.push(JSON.parse(body));
    return Response.json({ choices: [reply(requests.length)], usage: { cost: 0, prompt_tokens: 1, completion_tokens: 1 } });
  });
  return requests;
}
const finish = (app) => app.runs.get(app.activeId)?.done;

test('branches list the current one first and switching carries safe uncommitted work', async (t) => {
  const { send, last, root, git } = await repo(t);
  await writeFile(join(root, 'note.txt'), 'mine\n');
  await send('branches');
  assert.deepEqual(last('branches').list.map((b) => [b.name, !!b.current]), [['main', true], ['other', false]]);
  await send('switchBranch', { name: 'other' });
  assert.equal(git('branch', '--show-current'), 'other');
  assert.equal(await readFile(join(root, 'a.txt'), 'utf8'), 'two\n');
  assert.equal(await readFile(join(root, 'note.txt'), 'utf8'), 'mine\n');
  // Project files must not inherit the engine's private file mode.
  assert.equal((await stat(join(root, 'a.txt'))).mode & 0o777, 0o666 & ~process.umask());
});
test('a conflicting switch changes nothing and names the files', async (t) => {
  const { send, root, git } = await repo(t);
  await writeFile(join(root, 'a.txt'), 'unsaved work\n');
  await assert.rejects(send('switchBranch', { name: 'other' }), /Nothing was switched.*a\.txt/);
  assert.equal(git('branch', '--show-current'), 'main');
  assert.equal(await readFile(join(root, 'a.txt'), 'utf8'), 'unsaved work\n');
});
test('create validates names, and unknown or option-like names never reach checkout', async (t) => {
  const { send, git } = await repo(t);
  for (const name of ['', '-f', 'a b', 'x..y', 'HEAD', '@{-1}', null])
    await assert.rejects(send('createBranch', { name }), /name/i);
  await assert.rejects(send('createBranch', { name: 'other' }), /already exists/);
  for (const name of ['--orphan', 'missing', undefined])
    await assert.rejects(send('switchBranch', { name }), /no longer exists/);
  await send('createBranch', { name: 'feat/x' });
  assert.equal(git('branch', '--show-current'), 'feat/x');
});
test('a remote branch becomes a local tracking branch', async (t) => {
  const { send, last, git, top } = await repo(t);
  git('clone', '-q', '--bare', '.', join(top, 'remote.git'));
  git('remote', 'add', 'origin', join(top, 'remote.git'));
  git('fetch', '-q');
  git('branch', '-qD', 'other');
  await send('branches');
  assert.deepEqual(last('branches').list.map((b) => b.name), ['main', 'origin/other']);
  await send('switchBranch', { name: 'origin/other' });
  assert.equal(last('switched').name, 'other');
  assert.equal(git('rev-parse', '--abbrev-ref', 'other@{upstream}'), 'origin/other');
});
test('a worktree session starts from the chosen branch and leaves the project alone', async (t) => {
  const h = await repo(t);
  const { send, last, root, git } = h;
  const requests = model(t);
  await writeFile(join(root, 'a.txt'), 'unsaved work\n');
  await send('send', { text: 'Fix the Login bug, please!', worktree: 'other' });
  await finish(h.app);
  const data = h.app.get(h.app.activeId);
  assert.equal(data.worktree.branch, 'sasta/fix-the-login-bug-please');
  assert.equal(data.worktree.from, 'other');
  assert.notEqual(data.root, root);
  assert.equal(await readFile(join(data.root, 'a.txt'), 'utf8'), 'two\n');
  assert.equal(await readFile(join(root, 'a.txt'), 'utf8'), 'unsaved work\n');
  assert.equal(git('branch', '--show-current'), 'main');
  assert.equal(requests.length, 1);
  // It is listed under the project, not as a project of its own.
  const { projects } = last('state');
  assert.deepEqual(projects.map((p) => p.root), [root]);
  assert.equal(projects[0].sessions[0].worktree, 'sasta/fix-the-login-bug-please');
  assert.equal(last('session').project, root);
  await send('branches');
  assert.equal(last('branches').list.find((b) => b.name === 'main').open, 'project');
  await assert.rejects(send('switchBranch', { name: 'main' }), /another folder/);
  await assert.rejects(send('send', { text: 'again', worktree: 'main' }), /new session/);
  // Deleting the conversation never deletes the work.
  await send('delete');
  await access(join(data.root, 'a.txt'));
  await h.restart();
  assert.deepEqual(last('state').projects, []);
});
test('a rejected message creates no branch, folder or saved session', async (t) => {
  const h = await repo(t);
  model(t);
  await assert.rejects(h.send('send', { text: ' ', worktree: 'main' }), /prompt/);
  await assert.rejects(h.send('send', { text: 'x', worktree: 'missing' }), /no longer exists/);
  await assert.rejects(h.send('send', { text: 'x', worktree: 'main', effort: 'bogus' }), /thinking/);
  assert.equal(h.git('worktree', 'list').split('\n').length, 1);
  assert.equal(h.git('branch', '--list', 'sasta/*'), '');
  assert.deepEqual(h.last('state').projects[0].sessions, []);
});
test('worktrees keep a project that is a folder inside a repository', async (t) => {
  const h = await repo(t);
  const inner = join(h.root, 'packages');
  await mkdir(inner);
  await writeFile(join(inner, 'b.txt'), 'b\n');
  h.git('add', '.');
  h.git('commit', '-qm', 'packages');
  model(t);
  await h.send('new', { root: inner });
  await assert.rejects(h.send('send', { text: 'x', worktree: 'other' }), /does not contain/);
  assert.equal(h.git('worktree', 'list').split('\n').length, 1);
  await h.send('send', { text: 'x', worktree: 'main' });
  await finish(h.app);
  assert.equal(await readFile(join(h.app.get(h.app.activeId).root, 'b.txt'), 'utf8'), 'b\n');
});
test('branches cannot change under a running task, and tasks wait for a branch change', async (t) => {
  const h = await repo(t);
  t.mock.method(globalThis, 'fetch', (_, { signal }) => new Promise((_, no) => signal.addEventListener('abort', () => no(signal.reason))));
  await h.send('send', { text: 'wait' });
  const first = h.app.activeId;
  await h.send('new', { root: h.root });
  await assert.rejects(h.send('switchBranch', { name: 'other' }), /Stop running/);
  // A worktree has its own folder and can run at the same time.
  await h.send('send', { text: 'parallel', worktree: 'main' });
  assert.equal(h.app.runs.size, 2);
  const runs = [...h.app.runs.values()];
  for (const id of h.app.runs.keys()) await h.send('stop', { id });
  await Promise.all(runs.map((r) => r.done));
  const moving = h.send('switchBranch', { id: first, name: 'other' });
  while (!h.app.switching.size) await new Promise(setImmediate);
  await assert.rejects(h.send('send', { id: first, text: 'x' }), /branch change/);
  await moving;
});
test('projects in one Git folder share the branch lock, and nested worktrees do not', async (t) => {
  const h = await repo(t);
  const inner = join(h.root, 'packages');
  await mkdir(inner);
  await writeFile(join(inner, 'b.txt'), 'b\n');
  const nested = join(h.root, 'nested');
  h.git('worktree', 'add', '-q', '-b', 'third', nested);
  t.mock.method(globalThis, 'fetch', (_, { signal }) => new Promise((_, no) => signal.addEventListener('abort', () => no(signal.reason))));
  const top = h.app.activeId;
  await h.send('new', { root: inner });
  const inside = h.app.activeId;
  const run = async (id) => {
    await h.send('send', { id, text: 'wait' });
    return async () => {
      const { done } = h.app.runs.get(id);
      await h.send('stop', { id });
      await done;
    };
  };
  let stop = await run(inside);
  await assert.rejects(h.send('switchBranch', { id: top, name: 'other' }), /Stop running/);
  await stop();
  stop = await run(top);
  await assert.rejects(h.send('createBranch', { id: inside, name: 'new' }), /Stop running/);
  await stop();
  assert.equal(h.git('branch', '--show-current'), 'main');
  await h.send('new', { root: nested });
  const apart = h.app.activeId;
  stop = await run(apart);
  const moving = h.send('switchBranch', { id: top, name: 'other' });
  while (!h.app.switching.size) await new Promise(setImmediate);
  await assert.rejects(h.send('send', { id: inside, text: 'x' }), /branch change/);
  await assert.rejects(h.send('command', { id: inside, command: 'true' }), /branch change/);
  await assert.rejects(h.send('switchBranch', { id: inside, name: 'other' }), /already running/);
  await moving;
  assert.equal(h.git('branch', '--show-current'), 'other');
  await stop();
});
test('a checkout never runs commands configured by the project', async (t) => {
  const { send, git, top, root } = await repo(t);
  await writeFile(join(root, '.git/hooks/post-checkout'), '#!/bin/sh\ntouch ' + join(top, 'ran') + '\n', { mode: 0o755 });
  await send('switchBranch', { name: 'other' });
  await send('switchBranch', { name: 'main' });
  git('config', 'filter.x.smudge', 'touch ' + join(top, 'ran') + '; cat');
  await writeFile(join(root, '.git/info/attributes'), '* filter=x\n');
  await assert.rejects(send('switchBranch', { name: 'other' }), /unavailable/);
  await assert.rejects(send('send', { text: 'x', worktree: 'other' }), /unavailable/);
  await assert.rejects(access(join(top, 'ran')));
});
test('folders without usable Git report it instead of listing branches', async (t) => {
  const { send, root } = await setup(t);
  await send('new', { root });
  await assert.rejects(send('branches'), /unavailable/);
});
test('slugs are short, safe and never empty', () => {
  assert.equal(slug('Fix: the `--force` flag/../x now'), 'fix-the-force-flag-x');
  assert.equal(slug('修正'), 'session');
  assert.ok(slug('a'.repeat(300)).length <= 40);
});

test('blank sessions are never saved or listed, and reopening returns to the same one', async (t) => {
  const h = await setup(t);
  const { send, last, root, file } = h;
  await send('new', { root });
  const id = h.app.activeId;
  await send('new', { root });
  await send('new', { root });
  assert.equal(h.app.activeId, id);
  assert.deepEqual(last('state').projects, [{ root, demo: false, sessions: [] }]);
  await h.restart();
  // The project and its blank session come back without any saved row.
  assert.equal(last('session').root, root);
  const db = new DatabaseSync(file);
  assert.equal(db.prepare('SELECT count(*) AS n FROM chats').get().n, 0);
  db.close();
  model(t);
  await send('send', { text: 'Hello there' });
  await finish(h.app);
  assert.deepEqual(last('state').projects[0].sessions.map((s) => s.title), ['Hello there']);
  await send('new', { root });
  assert.equal(last('session').items.length, 0);
  await send('forget', { root });
  assert.deepEqual(last('state').projects, []);
});
test('blank sessions saved by earlier versions are hidden, not deleted', async (t) => {
  const h = await setup(t);
  const old = { ...h.app.build(h.root, false), id: 'old' };
  h.app.store(old);
  h.app.store({ ...old, id: 'named', title: 'Kept by name' });
  await h.restart();
  const [project] = h.last('state').projects;
  assert.deepEqual(project.sessions.map((s) => s.id), ['named']);
  assert.equal(h.app.get('old').title, 'New session');
});

const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(40, 1)]);
test('outside files and folders are readable by name only, and never writable', async (t) => {
  const h = await setup(t);
  const { send, last, root, top } = h;
  await mkdir(join(top, 'reports/q1'), { recursive: true });
  await writeFile(join(top, 'reports/q1/jan.csv'), 'total,42\n');
  await writeFile(join(top, 'reports/.env'), 'SECRET=1');
  await writeFile(join(top, 'error.log'), 'timeout at 12:00\n');
  await writeFile(join(root, 'in.txt'), 'inside\n');
  await send('new', { root });
  await send('attach', { paths: ['error.log', 'reports', 'project/in.txt'].map((p) => join(top, p)) });
  const { items } = last('attached');
  assert.deepEqual(items.map((i) => [i.kind, i.name, i.note]), [
    ['text', 'error.log', '17 B'],
    ['folder', 'reports', '1 file'],
    ['text', 'in.txt', '7 B'],
  ]);
  assert.ok(!JSON.stringify(last('attached')).includes(top));
  const calls = [
    ['read', { path: 'attached:error.log' }],
    ['list', { path: 'attached:reports/' }],
    ['search', { path: 'attached:reports', text: 'total' }],
    ['read', { path: 'attached:reports/../error.log' }],
    ['read', { path: 'attached:reports/.env' }],
    ['read', { path: 'attached:other' }],
    ['edit', { path: 'attached:error.log', before: 'timeout', after: 'x' }],
    ['create', { path: 'attached:reports/new.txt', content: 'x' }],
  ];
  const requests = model(t, (n) =>
    n > 1
      ? { message: { content: 'Done.' }, finish_reason: 'stop' }
      : {
          message: { tool_calls: calls.map(([name, args], i) => ({ id: 'c' + i, type: 'function', function: { name, arguments: JSON.stringify(args) } })) },
          finish_reason: 'tool_calls',
        },
  );
  await send('send', { text: 'Look', permission: 'full', attachments: items.map(({ key }) => ({ key })) });
  await finish(h.app);
  const prompt = requests[0].messages.at(-1).content;
  assert.match(prompt, /"attached:error\.log"[^]*"attached:reports"[^]*"in\.txt" \(project file\)[^]*Look$/);
  const results = requests[1].messages.filter((m) => m.role === 'tool').map((m) => m.content);
  assert.match(results[0], /timeout at 12:00/);
  assert.equal(results[1], 'attached:reports/q1/');
  assert.match(results[2], /^attached:reports\/q1\/jan\.csv:1: total,42/);
  for (const i of [3, 4, 5]) assert.match(results[i], /Tool error/);
  for (const i of [6, 7]) assert.match(results[i], /read only/);
  assert.equal(await readFile(join(top, 'error.log'), 'utf8'), 'timeout at 12:00\n');
  const item = last('session').items[0];
  assert.equal(item.text, 'Look');
  assert.deepEqual(item.files.map((f) => f.name), ['error.log', 'reports', 'in.txt']);
});
test('a link to a secret cannot be attached', async (t) => {
  const { send, last, root, top } = await setup(t);
  await writeFile(join(top, '.env'), 'SECRET=1');
  await symlink(join(top, '.env'), join(top, 'notes.txt'));
  await send('new', { root });
  await send('attach', { paths: [join(top, 'notes.txt')] });
  assert.deepEqual(last('attached').items, []);
  assert.match(last('attached').skipped[0].reason, /secrets/);
});
test('photos reach capable models, stay out of saved history and are removed with the session', async (t) => {
  const h = await setup(t);
  const { send, last, root, top } = h;
  // No hosted model reads photos yet. Turn it on for one model.
  models.flash.images = true;
  t.after(() => delete models.flash.images);
  await send('new', { root });
  await send('attachData', {
    files: [
      { name: 'shot.txt', data: png.toString('base64') },
      { name: 'spec.pdf', data: Buffer.from('%PDF\0').toString('base64') },
      { name: '.env', data: 'YQ==' },
      { name: 'note.md', data: Buffer.from('dropped note').toString('base64') },
    ],
  });
  const { items, skipped } = last('attached');
  assert.deepEqual(items.map((i) => i.kind), ['photo', 'text']);
  assert.deepEqual(skipped.map((s) => s.name), ['spec.pdf', '.env']);
  const attachments = items.map(({ key }) => ({ key, thumb: 'javascript:bad' }));
  const requests = model(t);
  await assert.rejects(send('send', { text: 'See', model: 'qwen4', attachments }), /cannot read photos/);
  assert.equal(requests.length, 0);
  await send('send', { text: 'See', model: 'flash', attachments });
  await finish(h.app);
  await send('send', { text: 'Again', model: 'flash' });
  await finish(h.app);
  for (const [i, request] of requests.entries()) {
    const message = request.messages.find((m) => Array.isArray(m.content));
    assert.ok(message, 'request ' + i);
    assert.ok(!('photos' in message));
    assert.match(message.content[0].text, /attached:note\.md/);
    assert.equal(message.content[1].image_url.url, 'data:image/png;base64,' + png.toString('base64'));
  }
  const saved = JSON.stringify(h.app.get(h.app.activeId));
  assert.ok(!saved.includes(png.toString('base64')) && !saved.includes('javascript:'));
  const folder = join(top, 'attachments', h.app.activeId);
  await access(folder);
  await send('delete');
  await new Promise((r) => setTimeout(r, 50));
  await assert.rejects(access(folder));
});
test('photos are refused by name while no model reads them', async (t) => {
  const { send, last, root } = await setup(t);
  await send('new', { root });
  await send('attachData', {
    files: [
      { name: 'shot.png', data: png.toString('base64') },
      { name: 'note.md', data: Buffer.from('kept').toString('base64') },
    ],
  });
  assert.deepEqual(last('attached').items.map((i) => i.name), ['note.md']);
  assert.deepEqual(last('attached').skipped, [{ name: 'shot.png', reason: 'Photos are not supported yet.' }]);
});
test('sessions from the provider-era build keep their worktree, files and place after migration', async (t) => {
  const h = await setup(t);
  const old = {
    ...h.app.build(h.root, false, 'Old work'),
    id: 'old',
    base: 'https://example.invalid/v1',
    model: 'qwen/qwen3.8-27b',
    effort: 'xhigh',
    worktree: { branch: 'sasta/old', from: 'main', project: join(h.top, 'origin') },
    mounts: { 'error.log': join(h.top, 'error.log') },
    items: [{ kind: 'user', text: 'Hi', files: [{ kind: 'text', name: 'error.log' }] }],
  };
  old.agent.turns = [[{ role: 'user', content: 'Hi', photos: ['x.png'] }]];
  h.app.store(old);
  h.app.meta('settings', { base: 'https://example.invalid/v1', model: 'qwen/qwen3.8-27b', theme: 'dark', permission: 'edits', budget: 2, customBase: '' });
  h.app.meta('version', 1);
  await h.restart();
  const [project] = h.last('state').projects;
  assert.equal(project.root, join(h.top, 'origin'));
  assert.equal(project.sessions[0].worktree, 'sasta/old');
  const data = h.app.get('old');
  assert.ok(!('base' in data));
  assert.deepEqual([data.model, data.effort, data.agent.turns], ['qwen38', 'auto', []]);
  assert.deepEqual([data.mounts, data.items], [old.mounts, old.items]);
  assert.deepEqual(h.app.settings, { model: 'qwen38', theme: 'dark', permission: 'edits' });
});
