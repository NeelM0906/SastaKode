import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const path = '.build/pilot/';
const ledger = readFileSync(path + 'ledger.jsonl', 'utf8')
  .trim()
  .split('\n')
  .filter(Boolean)
  .map((l) => JSON.parse(l));
const charges = ledger.filter((r) => r.kind === 'charge');
const source = ledger.filter((r) => r.kind === 'result');
const sum = (a, f) => a.reduce((s, r) => s + f(r), 0);
const pct = (a, b) => (b ? ((a / b) * 100).toFixed(1) + '%' : '—');
const num = (n, k = 6) => +n.toFixed(k);
function percentile(rows, key, p = 0.5) {
  const a = rows
    .map((r) => r[key])
    .filter(Number.isFinite)
    .sort((x, y) => x - y);
  if (!a.length) return null;
  const i = (a.length - 1) * p;
  return a[Math.floor(i)] * (1 - (i % 1)) + a[Math.ceil(i)] * (i % 1);
}
const plans = {
  flash: [60, 0.15, 0.003, 0.6],
  qwen38: [30, 0.425, 0.085, 2.55],
  qwen4: [20, 0.06, 0.003, 0.36],
  inkling: [10, 0.15, 0.015, 0.5],
};
const rows = source.map((r) => {
  const [model, task] = r.pair.split('-');
  const calls = charges.filter((x) => x.run === r.run && x.status === 200);
  const total = (k) => sum(calls, (x) => x[k] ?? 0);
  const ref = plans[model];
  const reference = ref
    ? sum(calls, (c) =>
        Math.ceil((c.input - c.cached) * ref[1] + c.cached * ref[2] + c.output * ref[3]),
      ) / 1e6
    : null;
  assert.equal(r.calls, calls.length);
  assert.ok(Math.abs(total('cost') - r.cost) < 1e-7);
  const solved =
    r.passed && r.code === 0 && !r.timeout && r.calls === r.requests && calls.at(-1)?.finish === 'stop';
  return {
    stage:
      r.revision === 'qwen8k'
        ? 'qwen8k'
        : r.revision === 'rg-verified'
          ? r.stage
          : r.stage
            ? 'excluded'
            : 'setup',
    task,
    model,
    gateway: r.provider,
    agent: r.agent,
    finish: calls.at(-1)?.finish,
    solved: +solved,
    testsPassed: +r.passed,
    reason: solved ? 'ok' : (r.reason ?? (r.timeout ? 'timeout' : 'incomplete')),
    ms: r.wall,
    firstMs: calls[0]?.first,
    calls: r.calls,
    tools: r.tools,
    errors: r.errors,
    input: total('input'),
    cached: total('cached'),
    output: total('output'),
    reasoning: calls.every((c) => Number.isFinite(c.thinking)) ? total('thinking') : null,
    usd: num(r.cost, 12),
    reference,
  };
});
const data = rows.filter((r) => !['setup', 'excluded', 'qwen8k'].includes(r.stage));
const pairKey = (r) => [r.model, r.gateway, r.task].join('/');
const pairs = data
  .filter((r) => r.agent === 'sastakode')
  .map((r) => [r, data.find((x) => x.agent === 'opencode' && pairKey(x) === pairKey(r))])
  .filter((p) => p[1]);
const matched = pairs.flat();
const stats = (a) => {
  const total = (k) => sum(a, (r) => r[k]);
  const solved = total('solved');
  const usd = total('usd');
  return {
    n: a.length,
    solved,
    lengthStops: a.filter((r) => r.finish === 'length').length,
    passed: total('testsPassed'),
    usd: num(usd, 9),
    perSolve: solved ? num(usd / solved, 8) : null,
    medianSeconds: percentile(a, 'ms') / 1000,
    p90Seconds: num(percentile(a, 'ms', 0.9) / 1000, 3),
    firstMs: percentile(a, 'firstMs'),
    input: total('input'),
    cached: total('cached'),
    cache: pct(total('cached'), total('input')),
    output: total('output'),
    calls: total('calls'),
    tools: total('tools'),
    errors: total('errors'),
    ref: num(total('reference')),
  };
};
const grouping = (list, f) =>
  Object.fromEntries(Object.entries(Object.groupBy(list, f)).map(([k, v]) => [k, stats(v)]));
const spending = Object.fromEntries(
  ['OpenRouter', 'Vercel'].map((g) => [
    g,
    num(
      sum(
        charges.filter((r) => r.provider === g),
        (r) => r.cost,
      ),
      10,
    ),
  ]),
);
assert.ok(spending.OpenRouter <= 6 && spending.Vercel <= 4);
const summary = {
  spending,
  sensitivity: grouping(
    rows.filter((r) => r.stage === 'qwen8k'),
    (r) => r.agent,
  ),
  sensitivityRoutes: grouping(
    rows.filter((r) => r.stage === 'qwen8k'),
    (r) => r.gateway + ' ' + r.agent,
  ),
  nonQwen38: grouping(
    matched.filter((r) => r.model !== 'qwen38'),
    (r) => r.agent,
  ),
  setupSpend: grouping(
    rows.filter((r) => ['excluded', 'setup'].includes(r.stage)),
    (r) => r.stage,
  ),
  presets: grouping(
    matched.filter((r) => r.model !== 'flash1017'),
    (r) => r.agent,
  ),
  modelTotals: grouping(matched, (r) => r.model + ' ' + r.agent),
  byTask: grouping(matched, (r) => r.task + ' ' + r.agent),
  unsettled: ledger.filter((r) => r.kind === 'reserve').length - charges.length,
  paired: pairs.length,
  attempted: data.length,
  byAgent: grouping(matched, (r) => r.agent),
  byRoute: grouping(matched, (r) => r.gateway + ' ' + r.agent),
  primary: grouping(
    matched.filter((r) => r.stage === 'pilot'),
    (r) => r.agent,
  ),
  byModel: grouping(matched, (r) => r.model + ' ' + r.gateway + ' ' + r.agent),
  outcomes: Object.fromEntries(
    Object.entries(
      Object.groupBy(pairs, ([a, b]) =>
        a.solved ? (b.solved ? 'both' : 'sastaOnly') : b.solved ? 'openOnly' : 'neither',
      ),
    ).map(([k, v]) => [k, v.length]),
  ),
  cheaper: pairs.filter(([a, b]) => a.usd < b.usd).length,
  faster: pairs.filter(([a, b]) => a.ms < b.ms).length,
};
console.log(
  JSON.stringify({
    spending,
    unsettled: summary.unsettled,
    n: summary.paired,
    attempted: data.length,
    byAgent: summary.byAgent,
    outcomes: summary.outcomes,
    cheaper: summary.cheaper,
    faster: summary.faster,
  }),
);
for (const [k, r] of Object.entries(summary.byModel))
  console.log(k, r.solved + '/' + r.n, r.perSolve, r.medianSeconds);
if (process.argv.includes('--write')) {
  assert.equal(summary.unsettled, 0);
  assert.equal(pairs.length * 2, data.length);
  const cols = Object.keys(rows[0]);
  const csv =
    [cols, ...rows.map((r) => cols.map((c) => r[c]))].map((row) => row.join(',')).join('\n') + '\n';
  writeFileSync('benchmarks/pilot/attempts.csv', csv);
  writeFileSync('benchmarks/pilot/summary.json', JSON.stringify(summary, null, 2) + '\n');
}
