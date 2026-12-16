#!/usr/bin/env node
// The terminal agent against a supplier account you pay for. Never released.
import { parseArgs } from 'node:util';
import { complete, connection, modelsAt, router, vercel } from './direct.js';
import { terminal, log } from '../src/terminal.js';

const help = `node dev/cli.js [--provider openrouter|vercel] [--model flash|qwen4|qwen38|inkling|ID] [--plan] [--budget USD] [task]
  gateway       Local key management and metered Chat Completions API

Set OPENROUTER_API_KEY or AI_GATEWAY_API_KEY, or use SASTAKODE_BASE_URL and SASTAKODE_API_KEY.`;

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
  if (positionals[0] === 'gateway') return (await import('./gateway.js')).gateway(positionals.slice(1));
  const bases = { vercel, openrouter: router };
  if (values.provider !== undefined && !Object.hasOwn(bases, values.provider))
    throw Error('Choose --provider vercel or --provider openrouter.');
  const budget = Number(values.budget ?? 0);
  if (values.budget !== undefined && !(Number.isFinite(budget) && budget > 0))
    throw Error('Provide a positive USD budget.');
  const config = connection({
    ...process.env,
    SASTAKODE_BASE_URL: bases[values.provider] ?? process.env.SASTAKODE_BASE_URL,
  });
  await terminal({
    task: positionals.join(' '),
    plan: values.plan,
    model: values.model || process.env.SASTAKODE_MODEL || 'flash',
    models: modelsAt(config.base),
    resolve: (choice) => choice,
    config,
    generate: complete,
    budget,
    notice: 'Project reads and tool output go to ' + config.base,
  });
}
main().catch((e) => {
  log(e.name === 'AbortError' ? 'Cancelled.' : e.message);
  process.exitCode = 1;
});
