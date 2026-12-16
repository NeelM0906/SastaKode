#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { createInterface } from 'node:readline/promises';
import { stdin, stderr } from 'node:process';
import { activate, deactivate, token } from './account.js';
import { models, knownModel } from './models.js';
import { pilot, pilotRequest } from './pilot.js';
import { terminal, tty, log } from './terminal.js';

const names = Object.fromEntries(Object.entries(models).map(([id, { name }]) => [id, name]));
const help = `sastakode [--model ${Object.keys(models).join('|')}] [--plan] [task]
  No task       Interactive session in this directory
  --plan        Read-only, no commands or edits (automatic without a TTY)
  login         Activate this computer with your invitation code
  logout        Remove the saved activation from this computer
  status        Check your account
  demo          Scripted offline repair inside a new temporary project
  models        Show available models

Sastakode processes file contents and tool output to answer your requests.`;

async function invitation() {
  if (!tty) {
    let text = '';
    for await (const chunk of stdin) if ((text += chunk).length > 1000) break;
    return text;
  }
  const rl = createInterface({ input: stdin, output: stderr });
  try {
    return await rl.question('Invitation code: ');
  } finally {
    rl.close();
  }
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      help: { short: 'h', type: 'boolean' },
      plan: { type: 'boolean' },
      model: { short: 'm', type: 'string' },
    },
  });
  if (values.help) return console.log(help);
  const command = positionals.length === 1 ? positionals[0] : null;
  if (command === 'models')
    return console.log(
      Object.entries(names)
        .map(([id, name]) => id.padEnd(10) + name)
        .join('\n'),
    );
  if (command === 'login') {
    await activate(await invitation());
    return console.log('Activated. Run sastakode in a project to start.');
  }
  if (command === 'logout') {
    await deactivate();
    return console.log('Activation removed from this computer.');
  }
  const demo = command === 'demo';
  const key = demo ? null : await token();
  if (!demo && !key) {
    const setup =
      'sastakode  /  setup\n\n  sastakode login     Activate with your invitation code\n  sastakode demo      Try a repair offline\n  sastakode models    List available models\n  sastakode --help    Commands and options';
    if (!positionals.length) return console.log(setup);
    throw Error('Run sastakode login to activate this computer, or try sastakode demo.');
  }
  if (command === 'status') {
    const { id, end, paused } = await pilotRequest('usage', key);
    return console.log(
      'Account  ' + id + '\nAccess   ' + (paused ? 'paused' : 'until ' + new Date(end).toLocaleDateString()),
    );
  }
  await terminal({
    demo,
    task: demo ? 'demo' : positionals.join(' '),
    plan: values.plan,
    model: values.model || process.env.SASTAKODE_MODEL || 'flash',
    models: names,
    resolve(choice) {
      const id = knownModel(choice);
      if (!id) throw Error('Choose ' + Object.keys(models).join(', ') + '.');
      return id;
    },
    config: demo ? { base: 'offline' } : { base: pilot, key },
    notice: 'Project reads and tool output are processed by Sastakode.',
  });
}
main().catch((e) => {
  log(e.name === 'AbortError' ? 'Cancelled.' : e.message);
  process.exitCode = 1;
});
