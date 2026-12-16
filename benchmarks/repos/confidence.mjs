import { readFileSync, writeFileSync } from 'node:fs';
const file = 'benchmarks/repos/summary.json';
const s = JSON.parse(readFileSync(file));
const tasks = [...new Set(Object.keys(s.task).map((k) => k.split(' ')[0]))];
let state = 882;
function draw() {
  state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
  return tasks[Math.floor((state / 4294967296) * tasks.length)];
}
const delta = [],
  savings = [];
for (let i = 0; i < 10000; i++) {
  const sample = tasks.map(draw);
  const stats = (agent) =>
    sample.reduce(
      (a, t) => {
        const item = s.task[t + ' ' + agent];
        return { cost: a.cost + item.usd, solved: a.solved + item.solved, n: a.n + item.n };
      },
      { solved: 0, cost: 0, n: 0 },
    );
  const a = stats('sastakode'),
    b = stats('opencode');
  delta.push((100 * (a.solved - b.solved)) / a.n);
  if (a.solved && b.solved) savings.push(100 * (1 - a.cost / a.solved / (b.cost / b.solved)));
}
function interval(a) {
  a.sort((x, y) => x - y);
  return [0.025, 0.975].map((q) => +a[Math.floor(a.length * q)].toFixed(1));
}
const estimates = {
  clusters: tasks.length,
  replicates: 10000,
  seed: 882,
  passDeltaPoints: interval(delta),
  costReductionPct: interval(savings),
};
console.log(estimates);
writeFileSync('benchmarks/repos/intervals.json', JSON.stringify(estimates, null, 2) + '\n');
