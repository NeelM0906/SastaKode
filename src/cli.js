#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { realpath } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout, stderr } from 'node:process';
import { modelsAt, connection, vercel, router } from './provider.js';
import { session, runTurn, meter } from './agent.js';
import { clean } from './tools.js';

const tty = Boolean(stdin.isTTY && stderr.isTTY);
const log = (s) => stderr.write(clean(s) + '\n');
const help = `sastakode [--model flash|qwen4|qwen38|inkling|ID] [--plan] [--budget USD] [task]
  --provider    vercel (AI_GATEWAY_API_KEY) or openrouter (OPENROUTER_API_KEY)
  No task       Interactive session in this directory
  --plan        Read-only, no commands or edits (automatic without a TTY)
  --budget      Stop before the next call once reported session spend reaches USD
  demo          Scripted offline repair inside a new temporary project
  models        Show model IDs
  gateway       Local key management and metered Chat Completions API

Set OPENROUTER_API_KEY, or use SASTAKODE_BASE_URL and SASTAKODE_API_KEY.
File contents and tool output are shared with the selected provider.`;

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      help: { short: 'h', type: 'boolean' },
      plan: { type: 'boolean' },
      provider: { type: 'string' },
      model: { short: 'm', type: 'string' },
      budget: { type: 'string' },
    },
  });
  if (values.help) return console.log(help);
  const [cmd, ...rest] = positionals;
  if (cmd === 'gateway') return (await import('./gateway.js')).gateway(rest);
  if (values.provider !== undefined && !['vercel', 'openrouter'].includes(values.provider))
    throw Error('Choose --provider vercel or --provider openrouter.');
  const base =
    values.provider === 'vercel'
      ? vercel
      : values.provider === 'openrouter'
        ? router
        : process.env.SASTAKODE_BASE_URL;
  const models = modelsAt(base);
  if (cmd === 'models' && !rest.length)
    return console.log(
      Object.entries(models)
        .map(([k, v]) => k.padEnd(10) + v)
        .join('\n'),
    );
  const demo = cmd === 'demo' && !rest.length;
  const budget = Number(values.budget ?? 0);
  if (values.budget !== undefined && !(Number.isFinite(budget) && budget > 0))
    throw Error('Provide a positive USD budget.');
  if (!demo && !cmd && !base && !process.env.OPENROUTER_API_KEY) {
    console.log(
      'sastakode  /  setup\n\n  sastakode demo      Try a repair offline\n  sastakode models    List supported models\n  sastakode --help    Commands and options\n\nSet OPENROUTER_API_KEY to start coding, or point SASTAKODE_BASE_URL at your own endpoint.',
    );
    return;
  }
  const config = demo ? { base: 'offline' } : connection({ ...process.env, SASTAKODE_BASE_URL: base });
  const state = session();
  const demoKit = demo ? await import('./demo.js') : null;
  const root = demo ? await demoKit.fixture() : await realpath(process.cwd());
  const plan = !demo && Boolean(values.plan || !tty);
  const choice = values.model || process.env.SASTAKODE_MODEL || 'flash';
  const model = demo ? 'scripted demo' : Object.hasOwn(models, choice) ? models[choice] : choice;
  if (!tty && !cmd) throw Error('Provide a task or use an interactive terminal.');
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
        model +
        '  ·  ' +
        (plan ? 'read only' : demo ? 'offline · auto-approve demo only' : 'ask before changes'),
    );
    log(root + '  →  ' + config.base);
    if (!demo) log('Project reads and tool output go to this endpoint.');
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
      generate: demoKit?.scripted,
    };
    if (cmd) return await runTurn(state, positionals.join(' '), opts);
    log('/usage   /clear   /plan   /build   /model NAME   /quit');
    while (!controller.signal.aborted) {
      const prompt = (await ask(opts.plan ? 'plan › ' : '› ')).trim();
      if (!prompt) continue;
      if (prompt === '/quit' || prompt === '/exit') break;
      if (prompt === '/usage') {
        log(meter(state));
        continue;
      }
      if (prompt === '/clear') {
        state.turns = [];
        log('Context cleared. Usage retained.');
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
        opts.model = models[alias];
        state.turns = [];
        log(opts.model + ' · context cleared');
        continue;
      }
      try {
        await runTurn(state, prompt, opts);
      } catch (e) {
        if (!controller.signal.aborted) log(e.message);
      }
      log(meter(state));
    }
  } finally {
    if (cmd) log(meter(state));
    rl?.close();
  }
}
main().catch((e) => {
  log(e.name === 'AbortError' ? 'Cancelled.' : e.message);
  process.exitCode = 1;
});
