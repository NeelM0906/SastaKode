// Deterministic workload replay. Each profile samples the observed requests
// with replacement. The same sequence of work goes to both agents.
import { readFileSync, writeFileSync } from 'node:fs';
const dir = 'benchmarks/repos/';
const ledger = readFileSync('.build/repos/ledger.jsonl', 'utf8').trim().split('\n').map(JSON.parse);
const results = ledger.filter(
  (x) => x.kind === 'result' && ['test', 'long'].includes(x.revision) && x.agent !== 'control',
);
const calls = Object.groupBy(
  ledger.filter((e) => e.kind === 'charge' && e.status === 200),
  (c) => c.run,
);
const caps = {
  flash: [60, 0.15, 0.003, 0.6],
  qwen4: [20, 0.06, 0.003, 0.36],
  inkling: [10, 0.15, 0.015, 0.5],
  qwen38: [30, 0.425, 0.085, 2.55],
};
const agents = ['sastakode', 'opencode'];
for (const x of results) {
  const [cap, i, c, o] = caps[x.alias];
  const events = calls[x.run] || [];
  x.win = !!(
    x.passed &&
    x.code === 0 &&
    !x.timeout &&
    x.requests === x.calls &&
    events.at(-1)?.finish === 'stop'
  );
  x.trace = events.map((e) => ({
    paid: Math.ceil(e.cost * 1e6),
    value: Math.ceil((e.input - e.cached) * i + e.cached * c + e.output * o),
  }));
  x.demand = x.trace.reduce((n, t) => n + t.paid, 0);
}
const groups = Object.groupBy(results, (x) => x.pair);
const standard = Object.values(groups).filter((g) => g[0].revision === 'test');
const review = Object.values(groups).filter((g) => g[0].revision === 'long');
if (standard.length !== 64 || review.length !== 4 || Object.values(groups).some((g) => g.length !== 2))
  throw Error('Incomplete paired data');
const total = (xs, f) => xs.reduce((n, x) => n + f(x), 0);
const priceForFullBuckets = {};
for (const provider of ['pooled','OpenRouter','Vercel']) {
  const estimate = {};
  for (const [model, [budget]] of Object.entries(caps)) {
    const draws = results.filter(x => x.agent === 'sastakode' && x.alias === model &&
      (provider === 'pooled' || x.provider === provider));
    const trace = draws.flatMap(x => x.trace);
    const observedCash = total(trace, c => c.paid) / 1e6;
    const observedReference = total(trace, c => c.value) / 1e6;
    estimate[model] = { observedCash, observedReference, budget,
      projectedCash: +(budget * observedCash / observedReference).toFixed(3) };
  }
  estimate.total = +total(Object.values(estimate), row => row.projectedCash).toFixed(3);
  priceForFullBuckets[provider] = estimate;
}
let seed = 20261215;
const choose = (xs) =>
  xs[Math.floor(((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296) * xs.length)];
const profiles = { light: [22, 2, 1], regular: [22, 10, 4], heavy: [26, 35, 20] };
const output = {};
const months = 5000;
for (const [tier, [days, short, large]] of Object.entries(profiles)) {
  const stats = Object.fromEntries(agents.map((a) => [a, []]));
  for (let i = 0; i < months; i++) {
    const work = [];
    for (let day = 1; day <= days; day++) {
      for (let t = 0; t < short; t++) work.push(choose(standard));
      if (Math.floor((day * large) / days) > Math.floor(((day - 1) * large) / days))
        work.push(choose(review));
    }
    for (const agent of agents) {
      const usage = { flash: 0, qwen4: 0, qwen38: 0, inkling: 0 };
      let demand = 0,
        paid = 0,
        solved = 0,
        interrupted = 0,
        unlimitedSolved = 0;
      for (const pair of work) {
        const x = pair[0].agent === agent ? pair[0] : pair[1];
        demand += x.demand;
        if (x.win) unlimitedSolved++;
        let complete = true;
        for (const request of x.trace) {
          if (paid >= 5000000 || usage[x.alias] >= caps[x.alias][0] * 1e6) {
            complete = false;
            break;
          }
          paid += request.paid;
          usage[x.alias] += request.value;
        }
        if (!complete) interrupted++;
        if (complete && x.win) solved++;
      }
      stats[agent].push({
        demand: demand / 1e6,
        paid: paid / 1e6,
        reference: total(Object.values(usage), x=>x) / 1e6,
        solved,
        unlimitedSolved,
        interrupted,
      });
    }
  }
  output[tier] = { days, perDay: short, reviews: large, attempts: days * short + large };
  for (const agent of agents) {
    const data = stats[agent].sort((a, b) => a.demand - b.demand);
    const mean = (f) => +(data.reduce((n, m) => n + f(m), 0) / months).toFixed(4);
    output[tier][agent] = {
      meanDemand: mean((m) => m.demand),
      p90Demand: data[Math.floor(0.9 * months)].demand,
      meanPaid: mean((m) => m.paid),
      meanReferenceDelivered: mean((m) => m.reference),
      meanSolved: mean((m) => m.solved),
      unlimitedSolved: mean((m) => m.unlimitedSolved),
      meanInterrupted: mean((m) => m.interrupted),
      pctMonthsLimited: mean((m) => (m.interrupted > 0 ? 100 : 0)),
      meanLeftBeforeOverhead: mean((m) => 10 - m.paid),
    };
  }
}
writeFileSync(
  dir + 'months.json',
  JSON.stringify({ months, seed: 20261215, price: 10, providerCeiling: 5, priceForFullBuckets, output }, null, 2) + '\n',
);
console.log(output);
