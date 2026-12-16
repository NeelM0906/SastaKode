import { realpath } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout, stderr } from 'node:process';
import { session, runTurn } from './agent.js';
import { clean } from './tools.js';

export const tty = Boolean(stdin.isTTY && stderr.isTTY);
export const log = (s) => stderr.write(clean(s) + '\n');

// One terminal session. The caller supplies the models and the connection.
export async function terminal({ task, demo, plan: readOnly, model: choice, models, resolve, config, generate, budget = 0, notice }) {
  const state = session();
  const demoKit = demo ? await import('./demo.js') : null;
  const root = demo ? await demoKit.fixture() : await realpath(process.cwd());
  const plan = !demo && Boolean(readOnly || !tty);
  const model = demo ? 'scripted demo' : resolve(choice);
  if (!tty && !task) throw Error('Provide a task or use an interactive terminal.');
  const rl = tty ? createInterface({ input: stdin, output: stderr }) : null;
  const controller = new AbortController();
  rl?.on('SIGINT', () => {
    controller.abort();
    rl.close();
  });
  rl?.on('close', () => controller.abort());
  const ask = (question) => rl.question(question, { signal: controller.signal });
  async function approve(preview) {
    log(preview);
    if (demo) return true;
    if (!tty) return false;
    return (await ask('Approve once? [y/N] ')).trim().toLowerCase() === 'y';
  }
  try {
    log(
      'sastakode  /  ' +
        (models[model] ?? model) +
        '  ·  ' +
        (plan ? 'read only' : demo ? 'offline · auto-approve demo only' : 'ask before changes'),
    );
    log(root);
    if (!demo) log(notice);
    const opts = {
      model,
      config,
      plan,
      budget,
      root,
      signal: controller.signal,
      approve,
      log,
      write: (t) => stdout.write(clean(t)),
      generate: demo ? demoKit.scripted : generate,
    };
    if (task) return await runTurn(state, task, opts);
    log('/clear   /plan   /build   /model NAME   /quit');
    while (!controller.signal.aborted) {
      const prompt = (await ask(opts.plan ? 'plan › ' : '› ')).trim();
      if (!prompt) continue;
      if (prompt === '/quit' || prompt === '/exit') break;
      if (prompt === '/usage') {
        log('Session usage details are unavailable.');
        continue;
      }
      if (prompt === '/clear') {
        state.turns = [];
        log('Context cleared.');
        continue;
      }
      if (prompt === '/plan' || prompt === '/build') {
        opts.plan = prompt === '/plan';
        log(opts.plan ? 'Read only.' : 'Approval required for each change and command.');
        continue;
      }
      if (prompt.startsWith('/model ')) {
        const alias = prompt.slice(7).trim();
        if (!Object.hasOwn(models, alias)) {
          log('Choose ' + Object.keys(models).join(', '));
          continue;
        }
        opts.model = resolve(alias);
        state.turns = [];
        log(models[alias] + ' · context cleared');
        continue;
      }
      try {
        await runTurn(state, prompt, opts);
      } catch (e) {
        if (!controller.signal.aborted) log(e.message);
      }
    }
  } finally {
    rl?.close();
  }
}
