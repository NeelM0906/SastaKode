import { readFileSync, writeFileSync } from 'node:fs';
const dir = 'benchmarks/pilot/';
const s = JSON.parse(readFileSync(dir + 'summary.json', 'utf8'));
const money = (n, precision = 4) => '$' + n.toFixed(precision);
const pc = (n) => (n * 100).toFixed(1) + '%';
const fmt = (n) => n.toLocaleString('en-US');
const routeNames = ['OpenRouter', 'Vercel'];
const agents = ['sastakode', 'opencode'];
const labels = { sastakode: 'Sastakode', opencode: 'OpenCode' };
const names = {
  flash: 'Flash 1214',
  qwen4: 'Qwen4 35B A3B',
  qwen38: 'Qwen3.8 27B',
  inkling: 'Inkling 2 Mini',
  flash1017: 'Flash 1017',
};
const caps = { flash: 60, qwen38: 30, qwen4: 20, inkling: 10 };

const lines = [
  '# Sastakode vs OpenCode · December 15, 2026',
  '',
  '## Head-to-head results',
  '',
  s.paired +
    ' matched pairs across six synthetic JavaScript tasks. This compares paid inference through the same two gateways. No competitor plan was purchased or queried.',
  '',
  '| Agent | Tests passed | Clean solves | Total API cost | API cost / clean solve | Median | p90 | Median first delta |',
  '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
  ...agents.map((key) => {
    const m = s.byAgent[key];
    return (
      '| ' +
      [
        labels[key],
        m.passed + '/' + m.n,
        m.solved + '/' + m.n,
        money(m.usd, 5),
        money(m.perSolve, 6),
        m.medianSeconds.toFixed(2) + 's',
        m.p90Seconds.toFixed(2) + 's',
        m.firstMs + ' ms',
      ].join(' | ') +
      ' |'
    );
  }),
  '',
  'Both solved ' +
    (s.outcomes.both || 0) +
    ' pairs cleanly. Only Sastakode solved ' +
    (s.outcomes.sastaOnly || 0) +
    ', only OpenCode solved ' +
    (s.outcomes.openOnly || 0) +
    ' and neither solved ' +
    (s.outcomes.neither || 0) +
    '. Sastakode was cheaper on ' +
    s.cheaper +
    ' and faster on ' +
    s.faster +
    ' of ' +
    s.paired +
    ' attempts. Costs include failed work. First delta is measured upstream and can include reasoning or a tool call.',
  '',
  '| Agent | Model requests | Tool calls | Input | Cached | Uncached | Output | Cache share |',
  '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
  ...agents.map((k) => {
    const r = s.byAgent[k];
    return (
      '| ' +
      [
        labels[k],
        r.calls,
        r.tools,
        fmt(r.input),
        fmt(r.cached),
        fmt(r.input - r.cached),
        fmt(r.output),
        r.cache,
      ].join(' | ') +
      ' |'
    );
  }),
  '',
  '## Model and route details',
  '',
  '| Model | Route | Agent | Clean solves | Cost / clean solve | Median | p90 | Input | Output |',
  '| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |',
];
for (const [model, label] of Object.entries(names))
  for (const p of routeNames)
    for (const agent of agents) {
      const r = s.byModel[[model, p, agent].join(' ')];
      if (!r) continue;
      lines.push(
        '| ' +
          [
            label,
            p,
            labels[agent],
            r.solved + '/' + r.n,
            r.solved ? money(r.perSolve, 6) : '—',
            r.medianSeconds.toFixed(1) + 's',
            r.p90Seconds.toFixed(1) + 's',
            fmt(r.input),
            fmt(r.output),
          ].join(' | ') +
          ' |',
      );
    }
lines.push(
  '',
  '## Where the agents struggled',
  '',
  '| Problem | Sastakode clean solves | OpenCode clean solves |',
  '| --- | ---: | ---: |',
);
for (const task of ['money', 'paging', 'migration', 'coalesce', 'csv', 'windows']) {
  const row = agents
    .map((agent) => s.byTask[task + ' ' + agent])
    .map((r) => (r ? r.solved + '/' + r.n : '—'));
  lines.push('| ' + [task, ...row].join(' | ') + ' |');
}
lines.push(
  '',
  '## Qwen3.8 output limit check',
  '',
  'After reviewing the first results, we repeated just the Qwen3.8 pairs with an 8,192-token output limit. This secondary check is excluded from the primary comparison and plan projections. Variation across generations and routing can affect the result.',
  '',
  '| Limit per call | Agent | Clean solves | Final response hit limit | Total cost | Cost per clean solve | Median |',
  '| --- | --- | ---: | ---: | ---: | ---: | ---: |',
);
for (const limit of [4096, 8192])
  for (const agent of agents) {
    const m = limit === 4096 ? s.modelTotals['qwen38 ' + agent] : s.sensitivity[agent];
    if (!m) continue;
    lines.push(
      '| ' +
        [
          fmt(limit),
          labels[agent],
          m.solved + '/' + m.n,
          m.lengthStops,
          money(m.usd, 5),
          money(m.perSolve, 6),
          m.medianSeconds.toFixed(1) + 's',
        ].join(' | ') +
        ' |',
    );
  }
lines.push(
  '',
  'Across the remaining models at the original limit, ' +
    agents
      .map(
        (k) =>
          labels[k] +
          ' solved ' +
          s.nonQwen38[k].solved +
          '/' +
          s.nonQwen38[k].n +
          ' for ' +
          money(s.nonQwen38[k].usd, 5),
      )
      .join(' and ') +
    '. This breakdown is exploratory.',
);
lines.push(
  '',
  '## Subscription stress test',
  '',
  'The prototype meters four separate model caps. For each model and gateway, multiply its cap by actual API spend divided by the same requests at the prototype reference rates. Add the four values and vary the fraction used. This holds the observed workload and cache mix fixed and assumes equal utilization of the four buckets. Flash 1017 is excluded. The separate $5 provider ceiling is hypothetical and would truncate the nominal allowance.',
  '',
  '| Model | Reference cap | Cost via OpenRouter at full use | Cost via Vercel at full use |',
  '| --- | ---: | ---: | ---: |',
);
const full = [0, 0];
for (const [model, limit] of Object.entries(caps)) {
  const amounts = routeNames.map((p, i) => {
    const r = s.byModel[model + ' ' + p + ' sastakode'];
    if (!r || r.n !== 6 || !r.ref) {
      full[i] = NaN;
      return 'Incomplete';
    }
    const value = (limit * r.usd) / r.ref;
    full[i] += value;
    return money(value, 2);
  });
  lines.push('| ' + [names[model], money(limit, 0), ...amounts].join(' | ') + ' |');
}
if (full.every(Number.isFinite)) {
  lines.push(
    '| All four | $120 | ' + full.map((x) => money(x, 2)).join(' | ') + ' |',
    '',
    '| Scenario | OpenRouter | Vercel |',
    '| --- | ---: | ---: |',
    '| API spend at 15% use | ' + full.map((x) => money(x * 0.15, 2)).join(' | ') + ' |',
    '| Share funded by $5 | ' + full.map((x) => pc(Math.min(1, 5 / x))).join(' | ') + ' |',
    '| Reference usage funded by $5 | ' +
      full.map((x) => money(120 * Math.min(1, 5 / x), 2)).join(' | ') +
      ' |',
  );
}
lines.push(
  '',
  'The 15% assumption is a scenario. No monthly user behavior has been measured. Serving all $120 from $5 requires an average acquisition cost of 4.17 cents per reference dollar. Costs can change dramatically on longer tasks. No payment fees, credit acquisition fees, infrastructure, support or profit are included.',
  '',
  '## Spending reconciliation',
  '',
  'OpenRouter ' +
    money(s.spending.OpenRouter, 6) +
    ' of $6 and Vercel ' +
    money(s.spending.Vercel, 6) +
    ' of $4. Total including setup and exclusions was ' +
    money(s.spending.OpenRouter + s.spending.Vercel, 6) +
    '. Unsettled requests at close were ' +
    s.unsettled +
    '.',
  '',
  'See [methodology](README.md), [all attempts](attempts.csv) and [aggregates](summary.json). API receipts are the source for spend. No comparison to live OpenCode Go or OpenKodo subscriptions is implied.',
);
writeFileSync(dir + 'RESULTS.md', lines.join('\n') + '\n');
