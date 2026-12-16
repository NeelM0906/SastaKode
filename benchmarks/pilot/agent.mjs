import { session, runTurn } from './src/agent.js';
const prompt = process.argv[2];
const state = session();
try {
  await runTurn(state, prompt, {
    root: process.cwd(),
    config: { base: process.env.PILOT_URL, key: process.env.PILOT_TOKEN },
    signal: AbortSignal.timeout(150000),
    model: process.env.PILOT_MODEL,
    approve: async (_, meta) =>
      meta.name === 'shell'
        ? meta.args.command.trim() === 'node smoke.mjs'
        : ['edit', 'batch_edit', 'create'].includes(meta.name),
    log: () => {},
    onEvent: (e) => {
      if (e.type === 'toolEnd')
        console.log(JSON.stringify({ type: 'tool_use', name: e.name, ok: e.ok }));
    },
  });
} catch (e) {
  console.error(e.message.slice(0, 200));
  process.exitCode = 1;
}
