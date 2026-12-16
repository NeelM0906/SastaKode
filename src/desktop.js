import { authorize } from './oauth.js';
import { personal, freeModels } from './free.js';
import { pilot, pilotRequest } from './pilot.js';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { runTurn, session } from './agent.js';
import { fixture, scripted } from './demo.js';
import { checkRoot, inspect, projectRoot, remember } from './project.js';
import { connection, models, router } from './provider.js';
import {
  hosts,
  lists,
  defaultPermissions,
  sessionPermissions,
  reasoning,
} from './choices.js';
import { execute } from './tools.js';

const defaults = {
  base: router,
  model: 'flash',
  budget: 0,
  theme: 'system',
  permission: 'ask',
  customBase: '',
};
const message = (e) => e?.message || 'Unexpected error.';
function validateModel(name) {
  if (typeof name !== 'string' || !/^[A-Za-z0-9~][A-Za-z0-9_./:@+-]{0,199}$/.test(name))
    throw Error('Enter a model alias or ID.');
  return name;
}

function endpoint(base, key) {
  try {
    return connection({
      SASTAKODE_BASE_URL: base,
      OPENROUTER_API_KEY: key,
      AI_GATEWAY_API_KEY: key,
      SASTAKODE_API_KEY: key,
    });
  } catch (e) {
    if (e.message.startsWith('Set '))
      throw Error('Connect a provider in Settings or start the offline demo.');
    throw e;
  }
}
function interrupt(data, text) {
  for (const item of data.items) {
    if (item.status === 'running') item.status = 'error';
  }
  data.items.push({ kind: 'error', text });
}

export class Desktop {
  constructor(file, emit, credential, authorizeFree = authorize) {
    this.authorizeFree = authorizeFree;
    this.emit = emit;
    this.credential = credential;
    this.runs = new Map();
    this.commands = new Map();
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA busy_timeout=3000;
      PRAGMA secure_delete=ON;
      CREATE TABLE IF NOT EXISTS chats(
        id TEXT PRIMARY KEY,root TEXT,title TEXT,updated INTEGER,demo INTEGER,
        running INTEGER,body TEXT);
      CREATE TABLE IF NOT EXISTS meta(name TEXT PRIMARY KEY, value TEXT);
    `);
    this.activeId = this.meta('activeId') ?? null;
    this.settings = { ...defaults, ...this.meta('settings') };
    if (!hosts.includes(this.settings.base)) this.settings.customBase = this.settings.base;
    this.saved = new Set();
    for (const { id } of this.db.prepare('SELECT id FROM chats WHERE running=1').all()) {
      const data = this.get(id);
      interrupt(data, 'Sastakode closed during this task. Check the project before continuing.');
      this.store(data);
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
  }
  get(id) {
    if (this.runs.has(id)) return this.runs.get(id).data;
    const row = this.db.prepare('SELECT * FROM chats WHERE id=?').get(id ?? '');
    if (!row) throw Error('Session no longer exists.');
    const { root, title, updated, demo, body } = row;
    return { id, root, title, updated, demo: !!demo, ...JSON.parse(body) };
  }
  async discover() {
    const bases = [...hosts, this.settings.customBase].filter(Boolean);
    for (const base of bases) {
      if (base === this.settings.base) continue;
      const has = await this.credential(base, 'has');
      if (has === true) this.saved.add(base);
      else this.saved.delete(base);
    }
  }
  settingsView() {
    const { budget, ...visible } = this.settings;
    return { ...visible, hasKey: Boolean(this.key), saved: [...this.saved] };
  }
  state() {
    const projects = new Map();
    for (const row of this.db
      .prepare('SELECT id,root,title,demo,updated FROM chats ORDER BY updated DESC')
      .all()) {
      const { id, root, title, updated } = row;
      const demo = !!row.demo;
      if (!projects.has(root)) projects.set(root, { root, demo, sessions: [] });
      projects.get(root).sessions.push({ id, title, updated, demo, busy: this.runs.has(id) });
    }
    this.emit({
      type: 'state',
      activeId: this.activeId,
      settings: this.settingsView(),
      projects: [...projects.values()],
    });
  }
  snapshot(data) {
    const { id, root, title, demo, model, plan, items } = data;
    const run = this.runs.get(id);
    this.emit({
      type: 'session',
      id,
      root,
      title,
      demo,
      model,
      plan,
      base: data.base ?? this.settings.base,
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
    this.state();
    if (data) this.snapshot(data);
  }
  async create(folder, demo, title) {
    const root = await projectRoot(folder);
    const data = {
      id: randomUUID(),
      root,
      title: title ?? (demo ? 'Fix a failing test' : 'New session'),
      updated: Date.now(),
      demo,
      base: this.settings.base,
      model: this.settings.model,
      plan: false,
      items: [],
      originals: [],
      agent: session(),
    };
    this.store(data);
    this.select(data.id);
    return data;
  }

  // Show only free models until an activated account advertises other options.
  async pilotCatalog(token) {
    const version=this.catalogVersion=(this.catalogVersion||0)+1;
    let available=lists[personal];
    if(token){
      try {
        const ids=await pilotRequest('models',token);
        available=lists[pilot].filter(m=>ids.includes(m.id));
      } catch { /* Offline. Keep the free-only default, never assume paid access. */ }
    }
    if(version===this.catalogVersion)this.emit({type:'catalog',lists:{...lists,[pilot]:available}});
  }
  async configure(input) {
    const base = endpoint(input.base?.trim() || this.settings.base, 'placeholder').base;
    const budget = Number(input.budget ?? this.settings.budget);
    if (!Number.isFinite(budget) || budget < 0)
      throw Error('Budget must be zero or a positive dollar amount.');
    const theme = input.theme ?? this.settings.theme;
    if (!['system', 'light', 'dark'].includes(theme)) throw Error('Choose System, Light or Dark.');
    const model = validateModel(input.model ?? this.settings.model);
    const permission = input.permission ?? this.settings.permission;
    if (!defaultPermissions.includes(permission)) throw Error('Invalid default permissions.');
    let customBase = this.settings.customBase;
    if (input.customBase !== undefined)
      customBase = input.customBase.trim() ? endpoint(input.customBase.trim(), 'placeholder').base : '';
    if (!hosts.includes(base)) customBase = base;
    if (hosts.includes(customBase)) throw Error('Use the built-in provider for that endpoint.');
    const changes = new Map();
    for (const change of input.keyChanges ?? []) {
      if (!hosts.includes(change.base) && change.base !== customBase) throw Error('Unknown provider.');
      if (typeof change.key !== 'string' || (change.key !== '' && !change.key.trim()))
        throw Error('Enter a key or select Remove.');
      changes.set(change.base, change.key.trim());
    }
    if (input.key !== undefined) changes.set(base, input.key.trim());
    for (const key of changes.values()) {
      if (key !== undefined && (key.length > 8192 || /[^!-~]/.test(key)))
        throw Error('Check the API key format.');
    }
    if (changes.get(personal)) throw Error('Use OpenRouter sign-in to link your free account.');
    if (base === personal && !Object.values(freeModels).includes(model)) throw Error('Choose a curated free model.');
    if (changes.get(pilot)) {
      const invite = changes.get(pilot);
      if (!/^[a-f0-9]{64}$/.test(invite)) throw Error('Paste the 64-character invitation code.');
      const account = await pilotRequest('redeem', invite);
      changes.set(pilot, account.token);
    }
    for (const [target, key] of changes) {
      await this.credential(target, key ? 'save' : 'delete', key);
      if (key) this.saved.add(target);
      else this.saved.delete(target);
      if (target === this.settings.base) this.key = key;
    }
    const secret =
      changes.get(base) ?? (base === this.settings.base ? this.key : await this.credential(base, 'get'));
    this.settings = { base, model, budget, theme, customBase, permission };
    this.key = secret;
    if (secret) this.saved.add(base);
    else this.saved.delete(base);
    this.meta('settings', this.settings);
    this.state();
    this.emit({ type: 'settingsSaved', settings: this.settingsView() });
    if(changes.has(pilot)) await this.pilotCatalog(changes.get(pilot));
  }
  remove({ type, id, root }) {
    const forget = type === 'forget';
    const rows = this.db.prepare('SELECT id,root FROM chats ORDER BY updated DESC').all();
    const targets = rows.filter((row) => (forget ? row.root === root : row.id === id));
    if (targets.some((row) => this.runs.has(row.id) || this.commands.has(row.id)))
      throw Error('Stop running tasks before removing them.');
    if (!targets.length) throw Error('No matching session.');
    this.db
      .prepare('DELETE FROM chats WHERE ' + (forget ? 'root' : 'id') + '=?')
      .run(forget ? root : id);
    if (targets.some((row) => row.id === this.activeId)) {
      const remaining = rows.filter((row) => !targets.includes(row));
      this.select((remaining.find((row) => row.root === targets[0].root) ?? remaining[0])?.id ?? null);
    } else this.state();
  }
  async handle(input) {
    const { id, type } = input;
    switch (type) {
      case 'init': {
        try {
          this.key = await this.credential(this.settings.base, 'get');
          if (this.key) this.saved.add(this.settings.base);
        } catch (e) {
          this.emit({ type: 'error', message: message(e) });
        }
        if (!this.db.prepare('SELECT 1 FROM chats WHERE id=?').get(this.activeId)) this.activeId = null;
        return this.select(this.activeId);
      }
      case 'linkFree': {
        if (this.linking) return;
        const controller = new AbortController();
        this.linking = controller;
        this.emit({type:'freeLink',pending:true});
        this.authorization=this.authorizeFree({signal:controller.signal}).then(async key=>{
          if(controller.signal.aborted)return;
          await this.credential(personal,'save',key);
          this.saved.add(personal);
          if(this.settings.base===personal)this.key=key;
          this.emit({type:'freeLink',connected:true,settings:this.settingsView()});
        }).catch(()=>this.emit({type:'freeLink',message:controller.signal.aborted?'Sign-in cancelled.':'Sign-in failed or expired. Check Keychain and try again.'}))
          .finally(()=>{this.linking=null});
        return;
      }
      case 'unlinkFree':
        if(this.linking)throw Error('Cancel sign-in before disconnecting.');
        await this.credential(personal,'delete');
        if(this.settings.base===personal)this.key=undefined;
        this.saved.delete(personal);
        this.emit({type:'freeLink',settings:this.settingsView(),message:'Disconnected locally. Revoke the grant in OpenRouter to invalidate the key.'});
        return;
      case 'cancelFree':
        this.linking?.abort();
        return;
      case 'pilotStatus':
      case 'pilotFeedback': {
        const token = this.settings.base === pilot ? this.key : await this.credential(pilot, 'get');
        if (!token) throw Error('Activate your invitation in Settings first.');
        if (type === 'pilotStatus') {
          this.emit({ type, status: await pilotRequest('usage', token) });
        } else {
          await pilotRequest('feedback', { token, rating: input.rating });
          this.emit({ type });
        }
        return;
      }
      case 'catalog':
        await this.pilotCatalog();
        await this.discover();
        this.state();
        if (this.saved.has(pilot)) {
          const token=this.settings.base===pilot?this.key:await this.credential(pilot,'get');
          await this.pilotCatalog(token);
        }
        return;
      case 'settings':
        return this.configure(input);
      case 'new':
        await this.create(input.root, false);
        return;
      case 'practice': {
        const data = await this.create(await fixture(), false, 'Test the connected model');
        this.emit({
          type: 'prefill',
          id: data.id,
          text: 'Read sum.cjs and test.cjs. Fix the addition bug in sum.cjs with the edit tool, then run node test.cjs and report the result. Leave the tests unchanged.',
        });
        return;
      }
      case 'demo': {
        const data = await this.create(await fixture(), true);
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
        const base = input.base ?? this.settings.base;
        if (!base || (!hosts.includes(base) && base !== this.settings.customBase))
          throw Error('Select a configured provider.');
        const key = base === this.settings.base ? this.key : await this.credential(base, 'get');
        this.start(data, input, base, key);
        return;
      }
      case 'command': {
        const data = this.get(id);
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

  start(data, input, base = this.settings.base, key) {
    const { id, root, demo } = data;
    const text = input.text?.trim();
    if (!text || text.length > 100000) throw Error('Enter a prompt up to 100,000 characters.');
    if ([...this.runs.values()].some((run) => run.data.root === root))
      throw Error('Another task is running in this project.');
    const { budget } = this.settings;
    const config = demo ? {} : endpoint(base, key);
    const model = validateModel(input.model || data.model);
    const permission = demo ? 'ask' : (input.permission ?? this.settings.permission);
    if (!sessionPermissions.includes(permission)) throw Error('Unknown permissions.');
    const effort = input.effort ?? 'auto';
    const options = reasoning(base, model, effort);
    const plan = !!input.plan;
    data.effort = effort;
    data.permission = permission === 'full' ? 'ask' : permission;
    if (!data.items.length && data.title === 'New session')
      data.title = text.replace(/\s+/g, ' ').slice(0, 64);
    data.updated = Date.now();
    data.plan = plan;
    // Never replay previous provider reasoning/tool payloads to a newly selected provider.
    if (data.base && (data.base !== base || data.model !== model)) {
      data.agent.turns = [];
      data.agent.context = null;
    }
    data.base = base;
    data.model = model;
    data.items.push({ kind: 'user', text });
    const run = { controller: new AbortController(), data, permission, options };
    this.runs.set(id, run);
    this.store(data);
    this.state();
    this.snapshot(data);
    run.done = this.drive(run, config, budget, text);
  }

  async drive(run, config, budget, text) {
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
        signal,
        plan: plan || run.permission === 'read',
        reasoning: run.options,
        config,
        // Pilot limits are enforced by the gateway, which keeps receipts private.
        budget: demo || data.base === pilot || data.base === personal ? 0 : budget,
        write,
        onEvent,
        approve,
        log: () => {},
        generate: demo ? scripted : undefined,
        model: Object.hasOwn(models, model) ? models[model] : model,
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
    this.linking?.abort();
    await this.authorization;
    const tasks = [...this.runs.values()];
    for (const task of tasks) task.controller.abort();
    for (const command of this.commands.values()) command.abort();
    await Promise.allSettled(tasks.map((t) => t.done));
    this.db.close();
  }
}

// The host intercepts credential envelopes on a private pipe. Neither the
// returned secret nor the save request is part of a web view update.
function main() {
  process.umask(0o077);
  const home =
    process.env.SASTAKODE_HOME || path.join(homedir(), 'Library', 'Application Support', 'Sastakode');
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
  const app = new Desktop(path.join(home, 'sessions.sqlite'), emit, credential);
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
    // File previews never block cancellation, approvals or navigation.
    if (['changes', 'files', 'file', 'diff'].includes(input.type)) void handle();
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
