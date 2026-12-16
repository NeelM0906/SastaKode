import { createHash, randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { homedir } from 'node:os';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { models, router, request, events } from './direct.js';

const efforts = ['none', 'low', 'medium', 'high', 'xhigh', 'max'];

// Reference prices in USD per million tokens. These never replace the provider receipt.
// Each model has its own independent monthly allowance.
const plans = {
  flash: { cap: 60, input: 0.15, cache: 0.003, output: 0.6 },
  qwen38: { cap: 30, input: 0.425, cache: 0.085, output: 2.55 },
  qwen4: { cap: 20, input: 0.06, cache: 0.003, output: 0.36 },
  inkling: { cap: 10, input: 0.15, cache: 0.015, output: 0.5 },
};
const fail = (status, message) => Object.assign(Error(message), { status });
const hash = (key) => createHash('sha256').update(key).digest('hex');
const month = () => new Date().toISOString().slice(0, 7);
const micros = (usd) => Math.ceil(usd * 1e6);

export class Ledger {
  constructor(file) {
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA busy_timeout=3000;
      CREATE TABLE IF NOT EXISTS accounts (
        id TEXT PRIMARY KEY, digest TEXT UNIQUE NOT NULL, ceiling INTEGER NOT NULL, disabled INTEGER DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS calls (
        id INTEGER PRIMARY KEY, account TEXT NOT NULL, period TEXT NOT NULL, model TEXT NOT NULL,
        started INTEGER NOT NULL, prompt INTEGER, cached INTEGER, completion INTEGER,
        reference INTEGER, spend INTEGER, generation TEXT
      );
      CREATE UNIQUE INDEX IF NOT EXISTS one_active ON calls(account) WHERE spend IS NULL;
      CREATE INDEX IF NOT EXISTS monthly ON calls(account,period,model);
    `);
  }
  issue(limit) {
    if (!(Number.isFinite(limit) && limit > 0 && limit <= 10000))
      throw Error('Choose a positive monthly provider limit up to $10000.');
    const key = 'sk-sasta-' + randomBytes(30).toString('base64url');
    const id = randomBytes(8).toString('hex');
    this.db
      .prepare('INSERT INTO accounts(id,digest,ceiling) VALUES(?,?,?)')
      .run(id, hash(key), micros(limit));
    return { id, key };
  }
  auth(key) {
    const account = this.db
      .prepare('SELECT id FROM accounts WHERE digest=? AND disabled=0')
      .get(hash(key));
    if (!account) throw fail(401, 'Invalid or revoked Sastakode key.');
    return account.id;
  }
  usage(id) {
    const account = this.db.prepare('SELECT ceiling,disabled FROM accounts WHERE id=?').get(id);
    if (!account) throw fail(404, 'Unknown account.');
    const period = month();
    const rows = this.db
      .prepare(
        `SELECT model,count(*) calls,sum(spend) spend,sum(reference) ref,
      sum(prompt) prompt,sum(cached) cached,sum(completion) completion FROM calls
      WHERE account=? AND period=? AND spend IS NOT NULL GROUP BY model`,
      )
      .all(id, period);
    const pending = this.db
      .prepare('SELECT id,started FROM calls WHERE account=? AND spend IS NULL')
      .get(id);
    return {
      id,
      period,
      disabled: !!account.disabled,
      pending: pending ?? null,
      provider_limit: account.ceiling / 1e6,
      provider_usd: rows.reduce((s, r) => s + r.spend, 0) / 1e6,
      models: Object.fromEntries(
        Object.entries(plans).map(([alias, p]) => {
          const row = rows.find((r) => r.model === alias);
          return [
            alias,
            {
              reference_limit: p.cap,
              reference_usd: (row?.ref ?? 0) / 1e6,
              provider_usd: (row?.spend ?? 0) / 1e6,
              calls: row?.calls ?? 0,
              input: row?.prompt ?? 0,
              cached: row?.cached ?? 0,
              output: row?.completion ?? 0,
            },
          ];
        }),
      ),
    };
  }
  begin(id, model) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const u = this.usage(id);
      if (u.disabled) throw fail(401, 'Revoked key.');
      if (u.pending) throw fail(429, 'A call is running or needs reconciliation.');
      if (u.provider_usd >= u.provider_limit || u.models[model].reference_usd >= plans[model].cap)
        throw fail(429, 'Monthly limit reached.');
      const result = this.db
        .prepare('INSERT INTO calls(account,period,model,started) VALUES(?,?,?,?)')
        .run(id, u.period, model, Date.now());
      this.db.exec('COMMIT');
      return result.lastInsertRowid;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }
  settle(id, usage, generation) {
    const row = this.db.prepare('SELECT model FROM calls WHERE id=? AND spend IS NULL').get(id);
    if (!row) throw Error('No pending call.');
    const { prompt_tokens: input, completion_tokens: output, cost } = usage ?? {};
    const cached = usage?.prompt_tokens_details?.cached_tokens ?? 0;
    if (
      ![input, output, cached].every((n) => Number.isSafeInteger(n) && n >= 0) ||
      cached > input ||
      !Number.isFinite(cost) ||
      cost < 0
    )
      throw fail(502, 'Missing provider receipt. Key paused for reconciliation.');
    const p = plans[row.model];
    const ref = Math.ceil((input - cached) * p.input + cached * p.cache + output * p.output);
    this.db
      .prepare(
        'UPDATE calls SET prompt=?,cached=?,completion=?,reference=?,spend=?,generation=? WHERE id=? AND spend IS NULL',
      )
      .run(input, cached, output, ref, micros(cost), generation ?? null, id);
  }
}

function json(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}
async function payload(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    if ((size += chunk.length) > 1500000) throw fail(413, 'Request too large.');
    chunks.push(chunk);
  }
  let body;
  try {
    body = JSON.parse(Buffer.concat(chunks));
  } catch {
    throw fail(400, 'Malformed JSON.');
  }
  if (!Array.isArray(body?.messages) || !body.messages.length) throw fail(400, 'Missing messages.');
  const alias = Object.keys(models).find((k) => body.model === k || body.model === models[k]);
  if (!alias) throw fail(400, 'Unsupported model.');
  const max = body.max_tokens ?? body.max_completion_tokens ?? 8192;
  if (!Number.isSafeInteger(max) || max < 1 || max > 16384)
    throw fail(400, 'Invalid output limit.');
  const data = {
    model: models[alias],
    messages: body.messages,
    max_tokens: max,
    stream: body.stream === true,
    provider: { sort: 'price' },
  };
  if (body.reasoning_effort != null) {
    if (!efforts.includes(body.reasoning_effort)) throw fail(400, 'Unsupported thinking effort.');
    data.reasoning = { effort: body.reasoning_effort };
  }
  if (data.stream) data.stream_options = { include_usage: true };
  for (const k of ['temperature', 'top_p', 'stop', 'tools', 'tool_choice', 'parallel_tool_calls']) {
    if (body[k] != null) data[k] = body[k];
  }
  if (data.tools && (!Array.isArray(data.tools) || data.tools.some((t) => t?.type !== 'function')))
    throw fail(400, 'Only function tools are supported.');
  return { alias, data };
}

// Provider receipts and billing metadata belong to the operator ledger only.
function participantResponse({ id, object, created, model, choices }) {
  return { id, object, created, model, choices };
}

export function server(ledger, upstream) {
  return createServer(async (req, res) => {
    let ticket;
    try {
      const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
      const id = ledger.auth(token ?? '');
      if (req.method === 'GET' && req.url === '/v1/models')
        return json(res, 200, {
          object: 'list',
          data: Object.values(models).map((id) => ({ id, object: 'model', owned_by: 'sastakode' })),
        });
      if (req.method !== 'POST' || req.url !== '/v1/chat/completions')
        throw fail(404, 'Unknown API route.');
      const { alias, data } = await payload(req);
      ticket = ledger.begin(id, alias);
      const timeout = AbortSignal.timeout(180000);
      let response;
      try {
        response = await request(upstream, data, timeout);
      } catch (e) {
        if ([400, 401, 402, 403, 404, 413, 422, 429].includes(e.status)) {
          ledger.db.prepare('DELETE FROM calls WHERE id=? AND spend IS NULL').run(ticket);
        }
        throw fail(e.status === 429 ? 429 : 502, 'Upstream request failed.');
      }
      if (!data.stream) {
        const result = await response.json();
        ledger.settle(ticket, result.usage, result.id);
        return json(res, 200, participantResponse(result));
      }
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
      let receipt,
        generation,
        finished = false;
      // Finish accounting even when the downstream CLI disconnects.
      for await (const event of events(response)) {
        if (event.error) throw fail(502, 'Upstream stream failed.');
        if (event.usage) receipt = event.usage;
        if (event.id) generation = event.id;
        if (event.choices?.[0]?.finish_reason) finished = true;
        if (!event.choices?.length) continue;
        if (!res.destroyed && !res.write('data: ' + JSON.stringify(participantResponse(event)) + '\n\n')) {
          await once(res, 'drain', {
            signal: AbortSignal.any([timeout, AbortSignal.timeout(5000)]),
          }).catch(() => res.destroy());
        }
      }
      ledger.settle(ticket, receipt, generation);
      if (!finished) throw fail(502, 'Incomplete provider response.');
      res.end('data: [DONE]\n\n');
    } catch (e) {
      const body = {
        error: {
          message: e.status ? e.message : 'Request failed. Please try again later.',
        },
      };
      if (!res.headersSent) json(res, e.status || 502, body);
      else res.end('data: ' + JSON.stringify(body) + '\n\n');
    }
  });
}

export async function gateway([command, arg, ...args]) {
  if (!['issue', 'usage', 'revoke', 'serve', 'reconcile'].includes(command)) {
    return console.log(
      'gateway issue <monthly-USD> | usage <id> | revoke <id> | serve [port] | reconcile <call-id> <USD> <input> <cached> <output>',
    );
  }
  const dir = process.env.SASTAKODE_HOME || path.join(homedir(), '.sastakode');
  process.umask(0o077);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const ledger = new Ledger(path.join(dir, 'usage.sqlite'));
  if (command === 'issue') return console.log(JSON.stringify(ledger.issue(Number(arg)), null, 2));
  if (command === 'usage') return console.log(JSON.stringify(ledger.usage(arg), null, 2));
  if (command === 'revoke') {
    if (!ledger.db.prepare('UPDATE accounts SET disabled=1 WHERE id=?').run(arg).changes)
      throw Error('Unknown account.');
    return console.log('Revoked ' + arg);
  }
  if (command === 'reconcile') {
    if (args.length !== 4) throw Error('Supply the verified cost, input, cached and output counts.');
    const [cost, prompt_tokens, cached_tokens, completion_tokens] = args.map(Number);
    ledger.settle(
      Number(arg),
      { cost, prompt_tokens, completion_tokens, prompt_tokens_details: { cached_tokens } },
      'manual',
    );
    return console.log('Reconciled ' + arg);
  }
  if (!process.env.OPENROUTER_API_KEY) throw Error('Set OPENROUTER_API_KEY on the gateway.');
  const api = server(ledger, { base: router, key: process.env.OPENROUTER_API_KEY });
  api.listen(Number(arg ?? 7341), '127.0.0.1');
  await once(api, 'listening');
  console.log('sastakode · http://127.0.0.1:' + api.address().port + '/v1');
}
