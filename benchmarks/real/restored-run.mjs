import { attempt } from './restored.mjs';
import { router, vercel, events, models, vercelModels } from '../../src/provider.js';
import { spawnSync } from 'node:child_process';
import { readFileSync, appendFileSync, openSync, closeSync, unlinkSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { setTimeout as pause } from 'node:timers/promises';

const phase = process.argv[2];
if (
  !['real','grade','calibrate'].includes(phase) ||
  process.argv[3] !== '--paid'
)
  throw Error('Explicit stage and --paid required.');
const dir = '.build/real/';
const lock = dir + 'active.lock';
closeSync(openSync(lock, 'wx'));
process.on('exit', () => unlinkSync(lock));
const schedule = JSON.parse(readFileSync(dir + 'schedule.json'));
const log = dir + 'ledger.jsonl';
appendFileSync(log, '', { mode: 0o600 });
const records = readFileSync(log, 'utf8')
  .split('\n')
  .filter(Boolean)
  .map((x) => JSON.parse(x));
function save(r) {
  appendFileSync(log, JSON.stringify(r) + '\n', { mode: 0o600, flush: true });
  records.push(r);
}
const hosts = { OpenRouter: router, Vercel: vercel };
const limits = phase==='real'?{OpenRouter:27,Vercel:22}:{OpenRouter:60,Vercel:40};
const old=JSON.parse(readFileSync('benchmarks/repos/summary.json'));
const previous=Object.fromEntries(Object.keys(hosts).map(k=>[k,old.prior[k]+old.spent[k]+0.000001]));
const keys = {};
const calls = new Map();
const paid = { ...previous };
const frozen = new Set();
for (const r of records) {
  if (r.kind === 'reserve') calls.set(r.id, r);
  if (r.kind === 'charge') {
    calls.delete(r.id);
    paid[r.provider] += r.cost;
  }
}
// Permanently encumber the full original maximum for the three known
// resets. They stay in calls, so reserved() deducts all three in perpetuity.
// No inference is repeated. Any other unresolved reservation still stops work.
const lost=JSON.parse(readFileSync('benchmarks/real/unresolved.json'));
if(lost.length!==3||calls.size!==3||lost.some(r=>calls.get(r.id)?.hold!==r.hold||
  calls.get(r.id)?.provider!==r.provider||!records.some(x=>x.kind==='result'&&x.run===calls.get(r.id).run&&x.code===1)))
  throw Error('Unrecognized receipt state');
if(records.some(x=>x.kind==='start'&&!records.some(r=>r.kind==='result'&&r.agent===x.agent&&r.pair===x.pair)))
  throw Error('Cannot restart an attempted job');

const reserved = (p) => [...calls.values()].filter((x) => x.provider === p).reduce((n,x)=>n+x.hold,0);
let allowance=Math.max(10, ...records.filter(x=>x.kind==='allowance').map(x=>x.limit));
function available(p,amount){
  if(paid[p]+reserved(p)+amount>limits[p])return false;
  const total=paid.OpenRouter+reserved('OpenRouter')+paid.Vercel+reserved('Vercel')+amount;
  if(total>allowance&&allowance<100){allowance+=5;save({kind:'allowance',limit:allowance});}
  return total<=allowance;
}
const totals = () =>
  Object.keys(hosts)
    .map((p) =>
      [p, paid[p].toFixed(6), 'pending', reserved(p).toFixed(2), frozen.has(p) ? 'paused' : ''].join(
        ' ',
      ),
    )
    .join(' | ');
function credential(p) {
  const result = spawnSync(
    '/usr/bin/security',
    ['find-generic-password', '-s', 'app.sastakode.desktop.provider', '-a', hosts[p], '-w'],
    { encoding: 'utf8', timeout: 90000, stdio: ['ignore', 'pipe', 'ignore'] },
  );
  if (result.status !== 0 || !result.stdout?.trim()) {
    console.log(p, 'Keychain unavailable', result.status);
    frozen.add(p);
    return;
  }
  keys[p] = result.stdout.trim();
  console.log(p, 'credential ready');
}
const api = createServer(async (req, res) => {
  let task, hold;
  const fail = (status, msg) => {
    if (!res.headersSent) res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: { message: msg } }));
  };
  try {
    task = active.get(req.headers.authorization);
    if (!task || req.method !== 'POST' || req.url !== '/v1/chat/completions') return fail(403, 'Denied');
    const { provider: p, modelId, agent, pair } = task.row;
    if (
      frozen.has(p) ||
      task.requests.length >= (24) ||
      task.inflight
    )
      return fail(400, 'Stopped at pilot limit');
    let raw = '';
    req.setEncoding('utf8');
    for await (const data of req) {
      raw += data;
      if (Buffer.byteLength(raw) > 1500000) return fail(400, 'Input limit');
    }
    const b = JSON.parse(raw);
    if (
      b.model !== modelId ||
      !b.stream ||
      !Array.isArray(b.messages) ||
      !Object.values(p === 'OpenRouter' ? models : vercelModels)
        .concat('deepseek/deepseek-v4.1-flash-1017')
        .includes(modelId)
    )
      return fail(400, 'Unexpected request');
    const body = {
      model: modelId,
      messages: b.messages,
      tools: b.tools,
      stream: true,
      stream_options: { include_usage: true },
      max_tokens: outputLimit,
      reasoning: { effort: 'low' },
    };
    if (p === 'OpenRouter') body.provider = { max_price: { prompt: 0.6, completion: 3, request: 0 } };
    const amount=Math.max(.15,Buffer.byteLength(raw)*0.0000007+.06);
    const started = Date.now(),
      id = randomUUID();
    if (task.inflight || frozen.has(p) || !available(p,amount))
      return fail(400, 'Stopped at pilot limit');
    hold = {
      kind: 'reserve',hold:amount,phase,
      id,
      provider: p,
      modelId,
      pair,
      agent,
      started,
      run: task.run,
      bytes: Buffer.byteLength(raw),
    };
    task.requests.push(hold);
    task.inflight = true;
    calls.set(id, hold);
    save(hold);
    const response = await fetch(hosts[p] + '/chat/completions', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + keys[p], 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(150000),
      redirect: 'error',
    });
    const charge = (fields) => {
      const r = { ...hold, kind: 'charge', ms: Date.now() - started, ...fields };
      if (!Number.isFinite(r.cost) || r.cost < 0) throw Error('No verified cost');
      save(r);
      calls.delete(id);
      paid[p] += r.cost;
      task.charges.push(r);
      task.inflight = false;
      hold = null;
      if (r.cost > amount) frozen.add(p);
    };
    if (!response.ok) {
      const e = await response.json().catch(() => ({}));
      const reason = String(e?.error?.message || 'rejected')
        .replaceAll(keys[p], '[hidden]')
        .slice(0, 160);
      console.log(p, response.status, reason);
      if ([400, 401, 402, 403, 404, 422, 429].includes(response.status))
        charge({ cost: 0, status: response.status });
      else throw Error('Unconfirmed generation');
      if ([401,402,403].includes(response.status)) frozen.add(p);
      return fail(400, 'Provider rejected request');
    }
    let usage, gen, first, providerName, finish, metaCost;
    const chunks = [];
    for await (const e of events(response)) {
      if (e.error) throw Error('Upstream stream error');
      if (e.id) gen = e.id;
      if (e.provider) providerName = e.provider;
      usage = e.usage ?? usage;
      metaCost = e.providerMetadata?.gateway?.cost ?? e.provider_metadata?.gateway?.cost ?? metaCost;
      const delta = e.choices?.[0]?.delta;
      if (
        !first &&
        (delta?.content || delta?.tool_calls || delta?.reasoning_content || delta?.reasoning)
      )
        first = Date.now() - started;
      finish = e.choices?.[0]?.finish_reason ?? finish;
      chunks.push('data: ' + JSON.stringify(e) + '\n\n');
    }
    let cost = usage?.cost ?? metaCost;
    if (cost == null && gen) {
      for (const ms of [500, 1800, 3500]) {
        await pause(ms);
        const endpoint = p === 'OpenRouter' ? router : 'https://ai-gateway.vercel.sh/v1';
        const receipt = await fetch(endpoint + '/generation?id=' + encodeURIComponent(gen), {
          headers: { authorization: 'Bearer ' + keys[p] },
          redirect: 'error',
          signal: AbortSignal.timeout(10000),
        });
        const item = (await receipt.json().catch(() => ({})))?.data;
        if (receipt.ok && item?.total_cost != null) {
          cost = item.total_cost;
          break;
        }
      }
    }
    if (
      cost == null ||
      cost === '' ||
      !Number.isFinite(+cost) ||
      !Number.isFinite(usage?.prompt_tokens) ||
      !Number.isFinite(usage?.completion_tokens)
    ) {
      console.log(p, 'unpriced response', Object.keys(usage ?? {}));
      save({ ...hold, kind: 'unpriced', generation: gen });
      throw Error('Missing receipt');
    }
    charge({
      status: 200,
      cost: +cost,
      generation: gen,
      supplier: providerName,
      first,
      finish,
      input: usage.prompt_tokens,
      output: usage.completion_tokens,
      cached: usage.prompt_tokens_details?.cached_tokens ?? usage.prompt_cache_hit_tokens ?? 0,
      thinking: usage.completion_tokens_details?.reasoning_tokens,
    });
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(chunks.join('') + 'data: [DONE]\n\n');
  } catch (e) {
    if (hold) {
      frozen.add(hold.provider);
      console.log(hold.provider, 'receipt pending', e.name, e.cause?.code || '');
      task.inflight = false;
    }
    fail(400, 'Benchmark request stopped');
  }
});
const active = new Map();
// Count every receipt against the budget. Compare only runs on the verified sandbox.
const revision=phase;
const outputLimit=8192;
if(records.filter(r=>r.kind==='result'&&r.stage!=='environment').length!==504)throw Error('Incomplete primary study');
const list=schedule.filter(r=>r.stage==='current'&&r.alias==='flash'&&r.agent!=='control'&&r.repeat===1)
 .map(r=>({...r,stage:'environment',pair:'env-'+r.pair}));
if(list.length!==28)throw Error('Environment schedule mismatch');
for (const p of Object.keys(hosts)) {
  if (
    !frozen.has(p) &&
    list.some(
      (row) =>
        row.provider === p &&
        !records.some(
          (x) =>
            x.kind === 'result' &&
            x.revision === revision &&
            x.agent === row.agent &&
            x.pair === row.pair,
        ),
    )
  )
    credential(p);
}
api.listen(0, '127.0.0.1');
await once(api, 'listening');
async function run(row) {
  if (
    frozen.has(row.provider) ||
    records.some(
      (x) =>
        x.kind === 'result' && x.revision === revision && x.agent === row.agent && x.pair === row.pair,
    )
  )
    return;
  const token = randomUUID();
  save({kind:'start',pair:row.pair,agent:row.agent,time:Date.now()});
  const task = { row, requests: [], charges: [], run: randomUUID() };
  active.set('Bearer ' + token, task);
  let result;
  try {result=await attempt(row,api.address().port,token,false,outputLimit)}
  catch(e){console.log('runner exception',row.pair,e.message.slice(0,180));result={passed:false,reason:'runner',code:1}}
  active.delete('Bearer ' + token);
  while (task.inflight) await pause(100);
  const { provider, modelId, pair, agent } = row;
  const charged = task.charges.filter((r) => r.status === 200);
  const cost = charged.reduce((a, c) => a + c.cost, 0);
  const r = {
    kind: 'result',
    stage: row.stage,repeat:row.repeat,task:row.task,alias:row.alias,repo:row.repo,
    revision,
    run: task.run,
    provider,
    modelId,
    pair,
    agent,
    ...result,
    cost,
    calls: charged.length,
    requests: task.requests.length,
  };
  console.log(pair, agent, charged.length, cost.toFixed(6), totals());
  save(r);
}
console.log('Start', phase, totals());
async function lane(p) {
  const jobs = list.filter((x) => x.provider === p);
  const pairs = [...new Set(jobs.map((x) => x.pair))];
  async function work() {
    while (pairs.length && !frozen.has(p) && paid[p]+reserved(p)<limits[p]-1.25) {
      const id = pairs.shift();
      for (const row of jobs.filter((j) => j.pair === id)) await run(row);
    }
  }
  await Promise.all(Array.from({ length: 6 }, work));
}
await Promise.all(Object.keys(hosts).map(lane));
api.close();
console.log('End', totals());
