import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const folder = '.build/repos/';
const report = 'benchmarks/repos/';
const load = (f) => JSON.parse(readFileSync(folder + f));
const ledger = readFileSync(folder + 'ledger.jsonl', 'utf8')
  .trim()
  .split('\n')
  .map(JSON.parse);
const charges = ledger.filter((r) => r.kind === 'charge');
const holds = ledger.filter((r) => r.kind === 'reserve');
const results = ledger.filter((r) => r.kind === 'result');
const core = process.argv.includes('--core');
const write = process.argv.includes('--write');
const sum = (a, key) => a.reduce((n, x) => n + (typeof key === 'string' ? x[key] : key(x)), 0);
const pct = (a, b) => (b ? +((100 * a) / b).toFixed(2) : null);
const num = (n, d = 6) => +n.toFixed(d);
const median = (a, key, p = 0.5) => {
  const b = a
    .map((x) => x[key])
    .filter(Number.isFinite)
    .sort((x, y) => x - y);
  if (!b.length) return null;
  const i = (b.length - 1) * p;
  return num(b[Math.floor(i)] * (1 - (i % 1)) + b[Math.ceil(i)] * (i % 1));
};
const rates = {
  flash: [60, 0.15, 0.003, 0.6],
  qwen38: [30, 0.425, 0.085, 2.55],
  qwen4: [20, 0.06, 0.003, 0.36],
  inkling: [10, 0.15, 0.015, 0.5],
};
const prev = JSON.parse(readFileSync('benchmarks/pilot/summary.json')).spending;
const key = (r) => [r.pair, r.agent].join('/');
const schedule = [...load('schedule.json'), ...load('long.json')];
const supplemental = load('long.json')
  .filter((x) => x.agent === 'sastakode')
  .map((x) => ({ ...x, agent: 'control' }));
schedule.push(...supplemental);
const ids = new Set(charges.map((x) => x.id));
assert.equal(ids.size, charges.length);
assert.ok(
  charges.every(
    (c) => c.status !== 200 || (c.generation && c.input >= c.cached && c.cached >= 0 && c.output >= 0),
  ),
);
assert.equal(
  new Set(charges.filter((x) => x.status === 200).map((x) => x.generation)).size,
  charges.filter((x) => x.status === 200).length,
);
assert.equal(new Set(results.map(key)).size, results.length);
const details = results.map((r) => {
  const all = charges.filter((c) => c.run === r.run);
  const calls = all.filter((c) => c.status === 200);
  const [cap, pr, ca, out] = rates[r.alias];
  const passed = Boolean(
    r.passed &&
      r.code === 0 &&
      r.requests === r.calls &&
      r.calls > 0 &&
      !r.timeout &&
      calls.at(-1)?.finish === 'stop',
  );
  const total = (k) => sum(calls, k);
  assert.equal(calls.length, r.calls);
  assert(Math.abs(total('cost') - r.cost) < 1e-8);
  const ref =
    sum(calls, (c) => Math.ceil((c.input - c.cached) * pr + c.cached * ca + c.output * out)) / 1e6;
  return {
    phase: r.revision,
    repo: r.repo,
    task: r.task,
    model: r.alias,
    provider: r.provider,
    repeat: r.repeat,
    agent: r.agent,
    solved: +passed,
    tests: +!!r.passed,
    status: passed ? 'ok' : (r.reason ?? (r.timeout ? 'timeout' : calls.at(-1)?.finish || 'missing')),
    calls: r.calls,
    tools: r.tools ?? 0,
    toolErrors: r.errors ?? null,
    wall: r.wall,
    first: calls[0]?.first ?? null,
    input: total('input'),
    cached: total('cached'),
    output: total('output'),
    usd: num(r.cost, 12),
    reference: ref,
    peak: Math.max(0, ...calls.map((x) => x.input)),
    files: r.changed?.length ?? 0,
    final: calls.at(-1)?.finish ?? null,
    first50k: calls.findIndex((c) => c.input >= 50000) + 1 || null,
    first100k: calls.findIndex((c) => c.input >= 100000) + 1 || null,
    first200k: calls.findIndex((c) => c.input >= 200000) + 1 || null,
  };
});
const data = details.filter((r) => r.phase === 'test');
const long = details.filter((r) => r.phase === 'long');
const by = (d, f) => Object.groupBy(d, f);
const stat = (d) => {
  const solved = sum(d, 'solved'),
    cost = sum(d, 'usd'),
    input = sum(d, 'input'),
    cached = sum(d, 'cached');
  return {
    n: d.length,
    solved,
    tests: sum(d, 'tests'),
    rate: pct(solved, d.length),
    usd: num(cost, 9),
    perSolve: solved ? num(cost / solved, 8) : null,
    medianMs: median(d, 'wall'),
    p90Ms: median(d, 'wall', 0.9),
    firstMs: median(d, 'first'),
    input,
    cached,
    cache: pct(cached, input),
    output: sum(d, 'output'),
    calls: sum(d, 'calls'),
    tools: sum(d, 'tools'),
    errors: sum(d, 'toolErrors'),
    reference: num(sum(d, 'reference')),
    peak: Math.max(0, ...d.map((r) => r.peak)),
    multi: d.filter((r) => r.solved && r.files > 1).length,
  };
};
const group = (a, f = (r) => r.agent) =>
  Object.fromEntries(Object.entries(by(a, f)).map(([k, d]) => [k, stat(d)]));
const primary = data.filter((r) => r.agent !== 'control');
const p = group(primary);
const counts = by(primary, (r) => [r.task, r.model, r.repeat].join('-'));
function pairs(rows) {
  const a = rows.find((r) => r.agent === 'sastakode'),
    b = rows.find((r) => r.agent === 'opencode');
  if (!a || !b) return null;
  return { quality: a.solved - b.solved, cheaper: a.usd < b.usd, faster: a.wall < b.wall };
}
const diffs = Object.values(counts).map(pairs).filter(Boolean);
const repeatStats = {};
for (const agent of ['sastakode', 'opencode']) {
  const samples = Object.values(
    by(
      primary.filter((r) => r.agent === agent),
      (r) => r.task + '-' + r.model,
    ),
  ).filter((g) => g.length === 2);
  repeatStats[agent] = {
    both: samples.filter((g) => sum(g, 'solved') === 2).length,
    once: samples.filter((g) => sum(g, 'solved') === 1).length,
    neither: samples.filter((g) => sum(g, 'solved') === 0).length,
  };
}
const summary = {
  spent: Object.fromEntries(
    Object.keys(prev).map((g) => [
      g,
      num(
        sum(
          charges.filter((c) => c.provider === g),
          'cost',
        ),
        10,
      ),
    ]),
  ),
  prior: prev,
  requests: charges.length,
  open: holds.filter((x) => !ids.has(x.id)).length,
  dev: group(details.filter((r) => r.phase === 'dev' || r.phase === 'baseline')),
  primary: p,
  commonFirst: group(data.filter((r) => r.repeat === 1)),
  agentRepeat: group(primary, (r) => r.agent + '-' + r.repeat),
  repeatStats,
  model: group(primary, (r) => r.model + ' ' + r.agent),
  task: group(primary, (r) => r.task + ' ' + r.agent),
  provider: group(primary, (r) => r.provider + ' ' + r.agent),
  repo: group(primary, (r) => r.repo + ' ' + r.agent),
  pair: {
    n: diffs.length,
    better: diffs.filter((d) => d.quality === 1).length,
    worse: diffs.filter((d) => d.quality === -1).length,
    cheaper: diffs.filter((d) => d.cheaper).length,
    faster: diffs.filter((d) => d.faster).length,
  },
  long: group(long),
  longControl: group(details.filter((r) => r.phase === 'control-long')),
  longRoute: group(long, (r) => r.provider + ' ' + r.agent),
};
if (summary.pair.n === 64) {
  const a = p.sastakode,
    b = p.opencode;
  summary.target = {
    quality: a.solved >= b.solved,
    cost: a.perSolve !== null && b.perSolve !== null && a.perSolve <= 0.7 * b.perSolve,
    latency: a.p90Ms <= b.p90Ms,
    costReduction: pct(b.perSolve - a.perSolve, b.perSolve),
  };
}
console.log(
  JSON.stringify({
    spend: summary.spent,
    requests: charges.length,
    primary: p,
    pair: summary.pair,
    target: summary.target,
    control: summary.commonFirst.control,
    long: summary.long,
  }),
);
if (core || write) {
  assert.equal(data.length, 160);
  assert.equal(summary.pair.n, 64);
  assert.equal(details.filter((r) => r.phase === 'dev' || r.phase === 'baseline').length, 24);
}
if (write) {
  assert.equal(summary.open, 0);
  assert.equal(results.length, schedule.length);
  assert.equal(long.length, 8);
  assert.equal(details.filter((r) => r.phase === 'control-long').length, 4);
  assert.ok(schedule.every((x) => results.find((r) => key(x) === key(r))));
  assert(Math.abs(sum(charges, 'cost') - sum(details, 'usd')) < 1e-7);
  assert.ok(Object.keys(prev).reduce((n, k) => n + prev[k] + summary.spent[k], 0) <= 100);
  const clean = charges.map((c) => {
    const r = results.find((x) => x.run === c.run);
    return {
      phase: r.revision,
      pair: r.pair,
      agent: r.agent,
      seq: charges.filter((x) => x.run === c.run).findIndex((x) => x.id === c.id) + 1,
      status: c.status,
      ms: c.ms,
      first: c.first,
      input: c.input,
      cached: c.cached,
      output: c.output,
      thinking: c.thinking,
      cost: c.cost,
      finish: c.finish,
      supplier: c.supplier ?? '',
    };
  });
  const csv = (file, d) => {
    const cols = Object.keys(d[0]);
    const encode = (x) =>
      x == null ? '' : typeof x === 'number' ? x : '"' + String(x).replaceAll('"', '""') + '"';
    writeFileSync(
      report + file + '.csv',
      [cols.join(','), ...d.map((r) => cols.map((k) => encode(r[k])).join(','))].join('\n') + '\n',
    );
  };
  csv('calls', clean);
  csv('attempts', details);
  writeFileSync(report + 'summary.json', JSON.stringify(summary, null, 2) + '\n');
  writeFileSync(
    report + 'review.json',
    JSON.stringify(
      results
        .filter((r) => ['long', 'control-long'].includes(r.revision))
        .map((r) => ({
          agent: r.agent,
          route: r.provider,
          repeat: r.repeat,
          passed: r.passed,
          turns: r.turns,
        })),
      null,
      2,
    ) + '\n',
  );
}
