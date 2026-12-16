import { pilot, pilotRequest } from './pilot.js';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { runTurn, session } from './agent.js';
import { fixture, scripted } from './demo.js';
import {
  forget,
  fromData,
  fromPath,
  keep,
  loadPhoto,
  maxAttachments,
  preview,
} from './attachments.js';
import {
  addWorktree,
  branches,
  createBranch,
  discardWorktree,
  switchBranch,
} from './branches.js';
import { checkRoot, inspect, projectRoot, remember } from './project.js';
import { catalog, knownModel, models, reasoning } from './models.js';
import { defaultPermissions, sessionPermissions } from './choices.js';
import { execute } from './tools.js';

const defaults = { model: 'flash', theme: 'system', permission: 'ask' };
// Projects inside one Git checkout share its branch. A linked worktree has its
// own .git file, so it stays separate even when nested in another project.
function checkout(root) {
  for (let dir = root; ; dir = path.dirname(dir)) {
    if (existsSync(path.join(dir, '.git'))) return dir;
    if (dir === path.dirname(dir)) return root;
  }
}
const message = (e) => e?.message || 'Unexpected error.';
function validateModel(id) {
  if (typeof id !== 'string' || !Object.hasOwn(models, id)) throw Error('Choose an available model.');
  return id;
}
// Photos stay off until the service can read them. A model with `images` set
// accepts them, and nothing else has to change.
const acceptsPhotos = (model) => !!models[model].images;
const photosReady = () => Object.keys(models).some(acceptsPhotos);
function interrupt(data, text) {
  for (const item of data.items) {
    if (item.status === 'running') item.status = 'error';
  }
  data.items.push({ kind: 'error', text });
}

export class Desktop {
  constructor(file, emit, credential, { base = pilot, worktrees } = {}) {
    this.base = base;
    this.home = path.dirname(file);
    this.worktrees = worktrees ?? path.join(this.home, 'worktrees');
    this.emit = emit;
    this.credential = credential;
    this.runs = new Map();
    this.commands = new Map();
    // A new session stays in memory until its first message is sent.
    this.drafts = new Map();
    this.attachments = new Map();
    this.starting = new Set();
    this.switching = new Set();
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA busy_timeout=3000;
      PRAGMA secure_delete=ON;
      CREATE TABLE IF NOT EXISTS chats(
        id TEXT PRIMARY KEY,root TEXT,title TEXT,updated INTEGER,demo INTEGER,
        running INTEGER,body TEXT);
      CREATE TABLE IF NOT EXISTS meta(name TEXT PRIMARY KEY, value TEXT);
    `);
    this.migrate();
    // What the sidebar needs from each conversation, without parsing them all again.
    this.facts = new Map(
      this.db
        .prepare(
          `SELECT id, json_array_length(body,'$.items') AS items,
            json_extract(body,'$.worktree.branch') AS branch,
            json_extract(body,'$.worktree.project') AS project FROM chats`,
        )
        .all()
        .map(({ id, ...fact }) => [id, fact]),
    );
    this.activeId = this.meta('activeId') ?? null;
    this.settings = { ...defaults, ...this.meta('settings') };
    for (const { id } of this.db.prepare('SELECT id FROM chats WHERE running=1').all()) {
      const data = this.get(id);
      interrupt(data, 'Sastakode closed during this task. Check the project before continuing.');
      this.store(data);
    }
  }

  // Version 0.4.1 and earlier stored an endpoint with the settings and every
  // session. Keep the sessions, and drop model state from any other endpoint.
  migrate() {
    if (this.meta('version') === 2) return;
    const old = { ...defaults, ...this.meta('settings') };
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.meta('settings', {
        model: knownModel(old.model) ?? defaults.model,
        theme: old.theme,
        permission: old.permission,
      });
      const update = this.db.prepare('UPDATE chats SET body=? WHERE id=?');
      for (const { id } of this.db.prepare('SELECT id FROM chats').all()) {
        const { base, ...body } = JSON.parse(
          this.db.prepare('SELECT body FROM chats WHERE id=?').get(id).body,
        );
        if (base !== pilot && body.agent) Object.assign(body.agent, { turns: [], context: null });
        body.model = knownModel(body.model) ?? defaults.model;
        if (!models[body.model].efforts.includes(body.effort)) body.effort = 'auto';
        update.run(JSON.stringify(body), id);
      }
      this.meta('version', 2);
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }
  // Remove keys that earlier versions saved for other endpoints. A failure is
  // silent and retried at the next launch.
  async prune() {
    if (this.meta('pruned')) return;
    try {
      await this.credential(this.base, 'prune');
      this.meta('pruned', true);
    } catch {
      /* Try again next time. */
    }
  }

  meta(name, value) {
    if (value === undefined)
      return JSON.parse(
        this.db.prepare('SELECT value FROM meta WHERE name=?').get(name)?.value ?? 'null',
      );
    this.db.prepare('INSERT OR REPLACE INTO meta VALUES (?,?)').run(name, JSON.stringify(value));
  }
  store(data) {
    const { id, root, title, updated, demo, ...body } = data;
    this.db
      .prepare('INSERT OR REPLACE INTO chats VALUES (?,?,?,?,?,?,?)')
      .run(id, root, title, updated, Number(demo), Number(this.runs.has(id)), JSON.stringify(body));
    this.drafts.delete(id);
    this.facts.set(id, {
      items: body.items.length,
      branch: body.worktree?.branch,
      project: body.worktree?.project,
    });
  }
  folder(id) {
    return path.join(this.home, 'attachments', id);
  }
  get(id) {
    if (this.runs.has(id)) return this.runs.get(id).data;
    if (this.drafts.has(id)) return this.drafts.get(id);
    const row = this.db.prepare('SELECT * FROM chats WHERE id=?').get(id ?? '');
    if (!row) throw Error('Session no longer exists.');
    const { root, title, updated, demo, body } = row;
    return { id, root, title, updated, demo: !!demo, ...JSON.parse(body) };
  }
  settingsView() {
    return { ...this.settings, connected: Boolean(this.key) };
  }
  state() {
    const projects = new Map();
    const project = (root, demo = false) => {
      if (!projects.has(root)) projects.set(root, { root, demo, recent: 0, sessions: [] });
      return projects.get(root);
    };
    for (const row of this.db
      .prepare('SELECT id,root,title,demo,updated FROM chats ORDER BY updated DESC')
      .all()) {
      const { id, root, title, updated } = row;
      const demo = !!row.demo;
      const fact = this.facts.get(id);
      const group = project(fact.project ?? root, demo);
      group.recent = Math.max(group.recent, updated);
      // Earlier versions saved every blank session. Keep them, but out of the way.
      if (!fact.items && title === 'New session') continue;
      group.sessions.push({
        id,
        root,
        title,
        updated,
        demo,
        busy: this.runs.has(id),
        worktree: fact.branch ?? null,
      });
    }
    // A project stays listed after it is opened, before its first message.
    for (const [root, opened] of Object.entries(this.meta('projects') ?? {})) {
      const group = project(root);
      if (!group.sessions.length) group.recent = Math.max(group.recent, opened);
    }
    this.emit({
      type: 'state',
      activeId: this.activeId,
      settings: this.settingsView(),
      projects: [...projects.values()]
        .sort((a, b) => b.recent - a.recent)
        .map(({ recent, ...group }) => group),
    });
  }
  snapshot(data) {
    const { id, root, title, demo, model, plan, items } = data;
    const run = this.runs.get(id);
    this.emit({
      type: 'session',
      id,
      root,
      project: data.worktree?.project ?? root,
      worktree: data.worktree ? { branch: data.worktree.branch, from: data.worktree.from } : null,
      title,
      demo,
      model,
      plan,
      effort: data.effort ?? 'auto',
      permission: run?.permission ?? data.permission ?? this.settings.permission,
      items,
      busy: !!run,
      approval: run?.approval ?? null,
    });
  }
  select(id) {
    const data = id ? this.get(id) : null;
    const previous = this.runs.get(this.activeId);
    if (this.activeId !== id && previous?.permission === 'full') previous.permission = 'ask';
    this.activeId = id;
    this.meta('activeId', id);
    const draft = this.drafts.get(id);
    this.meta('activeRoot', draft && !draft.practice ? draft.root : null);
    this.state();
    if (data) this.snapshot(data);
  }
  build(root, demo, title) {
    return {
      id: randomUUID(),
      root,
      title: title ?? (demo ? 'Fix a failing test' : 'New session'),
      updated: Date.now(),
      demo,
      model: this.settings.model,
      plan: false,
      items: [],
      originals: [],
      agent: session(),
    };
  }
  // Return to the project's unsent session instead of adding another one.
  async open(folder) {
    const root = await projectRoot(folder);
    let data = [...this.drafts.values()].find((d) => d.root === root && !d.practice);
    if (data) data.model = this.settings.model;
    else {
      data = this.build(root, false);
      this.drafts.set(data.id, data);
    }
    this.meta('projects', { ...this.meta('projects'), [root]: Date.now() });
    this.select(data.id);
    return data;
  }
  // The service decides which models this account can use. Until it answers,
  // offer the full public list. It rejects anything the account cannot use.
  async refreshCatalog() {
    const version = (this.catalogVersion = (this.catalogVersion || 0) + 1);
    const show = (usable) =>
      this.emit({ type: 'catalog', models: catalog.map((m) => ({ ...m, available: usable(m.id) })) });
    show(() => true);
    if (!this.key) return;
    try {
      const ids = (await pilotRequest('models', this.key, fetch, this.base)).map(knownModel);
      if (version === this.catalogVersion) show((id) => ids.includes(id));
    } catch {
      /* Offline. */
    }
  }
  async configure(input) {
    const theme = input.theme ?? this.settings.theme;
    if (!['system', 'light', 'dark'].includes(theme)) throw Error('Choose System, Light or Dark.');
    const model = validateModel(input.model ?? this.settings.model);
    const permission = input.permission ?? this.settings.permission;
    if (!defaultPermissions.includes(permission)) throw Error('Invalid default permissions.');
    const invite = input.invite?.trim();
    if (invite) {
      if (!/^[a-f0-9]{64}$/.test(invite)) throw Error('Paste the 64-character invitation code.');
      const account = await pilotRequest('redeem', invite, fetch, this.base);
      await this.credential(this.base, 'save', account.token);
      this.key = account.token;
    } else if (input.signOut === true) {
      await this.credential(this.base, 'delete');
      this.key = undefined;
    }
    this.settings = { model, theme, permission };
    this.meta('settings', this.settings);
    this.state();
    this.emit({ type: 'settingsSaved', settings: this.settingsView() });
    if (invite || input.signOut) await this.refreshCatalog();
  }
  remove({ type, id, root }) {
    const all = type === 'forget';
    const rows = this.db.prepare('SELECT id,root FROM chats ORDER BY updated DESC').all();
    const home = (row) => this.facts.get(row.id)?.project ?? row.root;
    const matches = (row) => (all ? home(row) === root : row.id === id);
    const targets = rows.filter(matches);
    const drafts = [...this.drafts.values()].filter(matches);
    const gone = [...targets, ...drafts];
    if (
      gone.some(
        (row) =>
          this.runs.has(row.id) || this.commands.has(row.id) || this.starting.has(row.id),
      )
    )
      throw Error('Stop running tasks before removing them.');
    const opened = this.meta('projects') ?? {};
    if (!gone.length && !(all && Object.hasOwn(opened, root))) throw Error('No matching session.');
    const remove = this.db.prepare('DELETE FROM chats WHERE id=?');
    const projects = new Set(all ? [root] : gone.map(home));
    const active = gone.some((row) => row.id === this.activeId);
    for (const row of gone) {
      remove.run(row.id);
      this.facts.delete(row.id);
      this.drafts.delete(row.id);
      void forget(this.folder(row.id)).catch(() => {});
    }
    const remaining = rows.filter((row) => !targets.includes(row));
    for (const name of projects)
      if (![...remaining, ...this.drafts.values()].some((row) => home(row) === name))
        delete opened[name];
    this.meta('projects', opened);
    if (active)
      this.select((remaining.find((row) => projects.has(home(row))) ?? remaining[0])?.id ?? null);
    else this.state();
  }

  // Branch changes rewrite files, so nothing else may be using the folder.
  async moveBranch(id, move) {
    const data = this.get(id);
    const { root } = data;
    await checkRoot(root);
    const top = checkout(root);
    const busy = (key) => checkout(this.get(key).root) === top;
    if (this.switching.has(top)) throw Error('A branch change is already running.');
    if ([...this.runs.keys(), ...this.starting].some(busy) || [...this.commands.keys()].some(busy))
      throw Error('Stop running tasks in this project before changing branches.');
    this.switching.add(top);
    try {
      const name = await move(root);
      if (data.worktree) {
        data.worktree.branch = name;
        this.store(data);
        this.state();
        if (id === this.activeId) this.snapshot(data);
      }
      this.emit({ type: 'switched', id, name });
    } finally {
      this.switching.delete(top);
    }
  }
  async attach(id, readers) {
    const items = [],
      skipped = [];
    for (const { name, read } of readers.slice(0, maxAttachments)) {
      try {
        const item = await read();
        if (item.kind === 'photo' && !photosReady()) throw Error('Photos are not supported yet.');
        const key = randomUUID();
        this.attachments.set(key, item);
        items.push({ key, ...preview(item) });
      } catch (e) {
        skipped.push({ name, reason: e.code ? 'It could not be read.' : message(e) });
      }
    }
    for (const { name } of readers.slice(maxAttachments))
      skipped.push({ name, reason: 'Attach up to ' + maxAttachments + ' at a time.' });
    this.emit({ type: 'attached', id, items, skipped });
  }
  claim(list = [], model) {
    if (!Array.isArray(list) || list.length > maxAttachments)
      throw Error('Attach up to ' + maxAttachments + ' files to a message.');
    const items = list.map(({ key, thumb }) => {
      const item = this.attachments.get(key);
      if (!item) throw Error('An attachment is no longer available. Add it again.');
      const small = typeof thumb === 'string' && /^data:image\/png;base64,[A-Za-z0-9+/=]{1,30000}$/.test(thumb);
      return { ...item, thumb: small ? thumb : undefined };
    });
    if (items.some((item) => item.kind === 'photo') && !acceptsPhotos(model))
      throw Error('This model cannot read photos. Choose another one or remove the photo.');
    return items;
  }
  async send(data, input) {
    const { id } = data;
    if (this.starting.has(id)) throw Error('This task is already starting.');
    // Check everything that can fail before creating a branch and folder.
    const { model } = this.prepare(data, input);
    const items = this.claim(input.attachments, model);
    if (input.worktree && (data.items.length || data.worktree))
      throw Error('Start a new session to use a worktree.');
    this.starting.add(id);
    let made;
    try {
      if (input.worktree) {
        made = await addWorktree(data.root, {
          from: input.worktree,
          text: input.text.trim(),
          home: this.worktrees,
        });
        const { root, ...worktree } = made;
        Object.assign(data, { root, worktree });
      }
      const kept = await keep(items, {
        folder: this.folder(id),
        root: data.root,
        project: data.worktree?.project,
        mounts: data.mounts,
      });
      this.start(data, input, { ...kept, items });
    } catch (e) {
      if (made) {
        Object.assign(data, { root: made.project, worktree: undefined });
        await discardWorktree(made).catch(() => {});
      }
      throw e;
    } finally {
      this.starting.delete(id);
    }
    for (const { key } of input.attachments ?? []) this.attachments.delete(key);
  }
  async handle(input) {
    const { id, type } = input;
    switch (type) {
      case 'init': {
        try {
          this.key = await this.credential(this.base, 'get');
        } catch (e) {
          this.emit({ type: 'error', message: message(e) });
        }
        const root = this.meta('activeRoot');
        if (this.db.prepare('SELECT 1 FROM chats WHERE id=?').get(this.activeId))
          this.select(this.activeId);
        else if (!root || !(await this.open(root).catch(() => null))) this.select(null);
        this.cleanup = this.prune();
        return;
      }
      case 'pilotStatus':
      case 'pilotFeedback': {
        if (!this.key) throw Error('Activate your invitation in Settings first.');
        if (type === 'pilotStatus') {
          this.emit({ type, status: await pilotRequest('usage', this.key, fetch, this.base) });
        } else {
          await pilotRequest('feedback', { token: this.key, rating: input.rating }, fetch, this.base);
          this.emit({ type });
        }
        return;
      }
      case 'catalog':
        return this.refreshCatalog();
      case 'settings':
        return this.configure(input);
      case 'new':
        await this.open(input.root);
        return;
      case 'practice': {
        const data = this.build(await fixture(), false, 'Test the connected model');
        data.practice = true;
        this.drafts.set(data.id, data);
        this.select(data.id);
        this.emit({
          type: 'prefill',
          id: data.id,
          text: 'Read sum.cjs and test.cjs. Fix the addition bug in sum.cjs with the edit tool, then run node test.cjs and report the result. Leave the tests unchanged.',
        });
        return;
      }
      case 'demo': {
        const data = this.build(await fixture(), true);
        this.drafts.set(data.id, data);
        this.select(data.id);
        this.start(data, { text: 'Fix the failing addition test and run it again.' });
        return;
      }
      case 'open':
        return this.select(id);
      case 'rename': {
        const data = this.get(id);
        const title = input.title?.trim().slice(0, 120);
        if (!title) throw Error('Enter a session title.');
        data.title = title;
        this.store(data);
        this.state();
        if (id === this.activeId) this.snapshot(data);
        return;
      }
      case 'forget':
      case 'delete':
        return this.remove(input);
      case 'approve': {
        const run = this.runs.get(id);
        if (!run?.approval || run.approval.token !== input.token)
          throw Error('That review is no longer active.');
        run.answer(input.allow === true);
        return;
      }
      case 'stop':
        this.runs.get(id)?.controller.abort();
        return;
      case 'send': {
        const data = this.get(id);
        if (data.demo) throw Error('Start a new demo or choose a project to continue.');
        await checkRoot(data.root);
        return this.send(data, input);
      }
      case 'branches':
        this.emit({ type, id, ...(await branches(this.get(id).root)) });
        return;
      case 'switchBranch':
        return this.moveBranch(id, (root) => switchBranch(root, input.name));
      case 'createBranch':
        return this.moveBranch(id, (root) => createBranch(root, input.name));
      case 'attach':
        return this.attach(
          id,
          input.paths.map((file) => ({ name: path.basename(file), read: () => fromPath(file) })),
        );
      case 'attachData':
        return this.attach(
          id,
          input.files.map(({ name, data }) => ({ name, read: async () => fromData(name, data) })),
        );
      case 'detach':
        this.attachments.delete(input.key);
        return;
      case 'command': {
        const data = this.get(id);
        if (this.switching.has(checkout(data.root))) throw Error('Wait for the branch change to finish.');
        if (this.commands.has(id)) throw Error('A command is already running.');
        const controller = new AbortController();
        this.commands.set(id, controller);
        let output = '',
          timer;
        const flush = () => {
          clearTimeout(timer);
          timer = null;
          if (output) this.emit({ type: 'commandOutput', id, text: output });
          output = '';
        };
        const opts = {
          root: data.root,
          signal: controller.signal,
          approve: async () => true,
          onOutput: (text) => {
            output += text;
            timer ??= setTimeout(flush, 40);
          },
        };
        // Only an explicit command from the terminal control enters this path.
        // Model-originated tools always pass through review() below.
        execute(opts, {
          function: { name: 'shell', arguments: JSON.stringify({ command: input.command }) },
        })
          .catch((e) => (controller.signal.aborted ? 'Stopped.' : message(e)))
          .then((text) => {
            flush();
            this.commands.delete(id);
            this.emit({ type: 'commandDone', id, text });
          });
        return;
      }
      case 'stopCommand':
        this.commands.get(id)?.abort();
        return;
      case 'changes':
      case 'diff':
      case 'files':
      case 'file':
        this.emit(await inspect(this.get(id), input));
        return;
      default:
        throw Error('Unknown desktop request.');
    }
  }

  prepare(data, input) {
    const { root, demo } = data;
    const text = input.text?.trim();
    if (!text || text.length > 100000) throw Error('Enter a prompt up to 100,000 characters.');
    if (this.switching.has(checkout(root))) throw Error('Wait for the branch change to finish.');
    // A worktree has its own folder, so it can run beside the project.
    if (!input.worktree && [...this.runs.values()].some((run) => run.data.root === root))
      throw Error('Another task is running in this project.');
    if (!demo && !this.key)
      throw Error('Activate your invitation in Settings or start the offline demo.');
    const config = demo ? {} : { base: this.base, key: this.key };
    const model = validateModel(input.model || data.model);
    const permission = demo ? 'ask' : (input.permission ?? this.settings.permission);
    if (!sessionPermissions.includes(permission)) throw Error('Unknown permissions.');
    const effort = input.effort ?? 'auto';
    return { text, config, model, permission, effort, options: reasoning(model, effort) };
  }
  start(data, input, attached) {
    const { id } = data;
    const { text, config, model, permission, effort, options } = this.prepare(data, {
      ...input,
      worktree: undefined,
    });
    const plan = !!input.plan;
    data.effort = effort;
    data.permission = permission === 'full' ? 'ask' : permission;
    if (!data.items.length && data.title === 'New session')
      data.title = text.replace(/\s+/g, ' ').slice(0, 64);
    data.updated = Date.now();
    data.plan = plan;
    // Never replay one model's reasoning and tool payloads to another.
    if (data.model !== model) {
      data.agent.turns = [];
      data.agent.context = null;
    }
    data.model = model;
    if (attached) data.mounts = attached.mounts;
    data.items.push({
      kind: 'user',
      text,
      ...(attached?.items.length
        ? { files: attached.items.map(({ kind, name, thumb }) => ({ kind, name, thumb })) }
        : {}),
    });
    const run = { controller: new AbortController(), data, permission, options };
    this.runs.set(id, run);
    this.store(data);
    this.state();
    this.snapshot(data);
    run.done = this.drive(run, config, (attached?.intro ?? '') + text, attached?.photos);
  }

  async drive(run, config, text, photos) {
    const { data, controller } = run;
    const { id, root, plan, model, demo } = data;
    const { signal } = controller;
    const tools = new Map();
    let buffer = '',
      timer;
    const flush = () => {
      clearTimeout(timer);
      timer = null;
      if (!buffer) return;
      const text = buffer;
      buffer = '';
      if (data.items.at(-1)?.kind === 'assistant') data.items.at(-1).text += text;
      else data.items.push({ kind: 'assistant', text });
      this.emit({ type: 'delta', id, text });
    };
    const write = (chunk) => {
      buffer += chunk;
      timer ??= setTimeout(flush, 32);
    };
    const onEvent = (e) => {
      if (e.type === 'usage') return;
      flush();
      if (e.type === 'toolStart') {
        const { name, args } = e;
        const paths = Array.isArray(args?.edits)
          ? args.edits
              .slice(0, 8)
              .map((x) => x?.path)
              .filter((p) => typeof p === 'string')
          : [];
        const item = {
          kind: 'tool',
          toolId: e.id,
          name,
          status: 'running',
          text: '',
          path: (typeof args?.path === 'string' ? args.path : paths.join(', ')).slice(0, 1024),
          command: typeof args?.command === 'string' ? args.command.slice(0, 4000) : undefined,
        };
        tools.set(e.id, item);
        data.items.push(item);
        this.emit({ type: 'item', id, item });
        return;
      }
      const item = tools.get(e.id);
      if (!item) return;
      if (e.type === 'toolOutput') item.text = (item.text + e.text).slice(-12000);
      if (e.type === 'toolEnd') {
        item.text = e.result;
        item.status = e.declined ? 'declined' : e.ok ? 'ok' : 'error';
        if (['edit', 'create', 'batch_edit', 'shell'].includes(item.name)) this.store(data);
      }
      this.emit({ type: 'tool', id, item });
    };
    const approve = async (preview, { id: toolId, name, args }) => {
      signal.throwIfAborted();
      const token = randomUUID();
      const item = tools.get(toolId);
      if (item) item.preview = preview;
      if (plan || run.permission === 'read') return false;
      if (
        run.permission === 'full' ||
        (run.permission === 'edits' && ['edit', 'create', 'batch_edit'].includes(name))
      ) {
        await remember(data, name, args);
        return true;
      }
      run.approval = { token, preview, name, toolId };
      this.store(data);
      const accepted = await new Promise((resolve) => {
        const stop = () => run.answer(false);
        run.answer = (allow) => {
          signal.removeEventListener('abort', stop);
          run.answer = null;
          run.approval = null;
          resolve(allow);
        };
        signal.addEventListener('abort', stop, { once: true });
        this.emit({ type: 'approval', id, ...run.approval });
      });
      signal.throwIfAborted();
      if (accepted) await remember(data, name, args);
      return accepted;
    };
    try {
      await runTurn(data.agent, text, {
        root,
        mounts: data.mounts,
        photos,
        loadPhoto: loadPhoto(this.folder(id)),
        signal,
        plan: plan || run.permission === 'read',
        reasoning: run.options,
        config,
        write,
        onEvent,
        approve,
        log: () => {},
        generate: demo ? scripted : undefined,
        model,
      });
    } catch (e) {
      flush();
      const failure = signal.aborted ? 'Task stopped.' : message(e);
      interrupt(data, config.key ? failure.replaceAll(config.key, '[redacted]') : failure);
    } finally {
      flush();
      this.runs.delete(id);
      data.updated = Date.now();
      this.store(data);
      this.state();
      this.snapshot(data);
    }
  }
  async close() {
    await this.cleanup;
    const tasks = [...this.runs.values()];
    for (const task of tasks) task.controller.abort();
    for (const command of this.commands.values()) command.abort();
    await Promise.allSettled(tasks.map((t) => t.done));
    this.db.close();
  }
}

// Requests that run beside the queue.
const unqueued = new Set([
  'changes',
  'files',
  'file',
  'diff',
  'branches',
  'switchBranch',
  'createBranch',
  'attach',
]);
// The host intercepts credential envelopes on a private pipe. Neither the
// returned secret nor the save request is part of a web view update.
export function main(base) {
  process.umask(0o077);
  const isolated = process.env.SASTAKODE_HOME;
  const home =
    isolated || path.join(homedir(), 'Library', 'Application Support', 'Sastakode');
  mkdirSync(home, { recursive: true, mode: 0o700 });
  const emit = (event) => process.stdout.write(JSON.stringify(event) + '\n');
  const pending = new Map();
  const credential = (base, action, key) =>
    new Promise((resolve, reject) => {
      const request = randomUUID();
      const timer = setTimeout(() => {
        pending.delete(request);
        reject(Error('Keychain timed out.'));
      }, 60000);
      pending.set(request, (response) => {
        clearTimeout(timer);
        pending.delete(request);
        if (response.error) reject(Error(response.error));
        else resolve(response.key);
      });
      emit({ type: 'credential', request, base, action, key });
    });
  // Build tools often fail on the space in "Application Support".
  const worktrees = path.join(isolated || path.join(homedir(), '.sastakode'), 'worktrees');
  const app = new Desktop(path.join(home, 'sessions.sqlite'), emit, credential, {
    base,
    worktrees,
  });
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
  let queue = Promise.resolve();
  lines.on('line', (line) => {
    let input;
    try {
      input = JSON.parse(line);
    } catch {
      return;
    }
    if (!input || typeof input.type !== 'string') return;
    if (input.type === 'credentialResult') return pending.get(input.request)?.(input);
    const handle = () =>
      app.handle(input).catch((e) => emit({ type: 'error', id: input.id, message: message(e) }));
    // File previews and Git checkouts never block cancellation, approvals or navigation.
    if (unqueued.has(input.type) || (input.type === 'send' && input.worktree)) void handle();
    else queue = queue.then(handle);
  });
  const shutdown = async () => {
    for (const respond of pending.values()) respond({ error: 'Closing.' });
    await app.close();
    process.exit(0);
  };
  process.once('SIGTERM', shutdown);
  lines.once('close', shutdown);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
