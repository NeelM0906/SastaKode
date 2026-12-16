import { freeModels } from './free.js';
// Lightweight, database-free pilot metrics. Only fixed model/provider buckets
// and numeric aggregates are kept on user.metrics; raw provider data is dropped.
import { models, vercelModels, router } from './provider.js';

const ALIASES = ['flash', 'qwen38', 'qwen4', 'inkling', ...Object.keys(freeModels)];
const PROVIDERS = ['OpenRouter', 'Vercel'];
const LIMIT = Number.MAX_SAFE_INTEGER;

const aliasesById = new Map();
for (const source of [models, vercelModels, freeModels]) {
  for (const [alias, id] of Object.entries(source)) {
    aliasesById.set(id.toLowerCase(), alias);
  }
}

function modelAlias(model) {
  if (typeof model !== 'string') return null;
  const name = model.trim().toLowerCase();
  if (ALIASES.includes(name)) return name;
  return aliasesById.get(name) ?? aliasesById.get(name.replace(/:(tee|free)$/, '')) ?? null;
}

function providerName(provider) {
  if (typeof provider !== 'string') return null;
  const name = provider.trim().toLowerCase().replace(/\/+$/, '');
  if (name === 'openrouter' || name === router || name.includes('openrouter.ai'))
    return 'OpenRouter';
  if (name === 'vercel' || name.includes('vercel')) return 'Vercel';
  return null;
}

function number(value) {
  return Number.isFinite(value) && value >= 0 ? value : 0;
}

function count(value) {
  return Number.isSafeInteger(value) && value >= 0 ? Math.min(value, LIMIT) : 0;
}

function add(total, value) {
  const sum = total + number(value);
  return Number.isFinite(sum) ? Math.min(sum, LIMIT) : LIMIT;
}

function bucket(user, alias, provider) {
  const metrics = user.metrics && typeof user.metrics === 'object' ? user.metrics : (user.metrics = {});
  const byModel =
    metrics[alias] && typeof metrics[alias] === 'object' ? metrics[alias] : (metrics[alias] = {});
  const cell =
    byModel[provider] && typeof byModel[provider] === 'object'
      ? byModel[provider]
      : (byModel[provider] = {});
  return cell;
}

export function record(user, model, provider, usage, elapsedMs, now = Date.now()) {
  if (!user || typeof user !== 'object') return;
  const alias = modelAlias(model);
  const name = providerName(provider);
  if (!alias || !name) return;
  const cell = bucket(user, alias, name);
  cell.calls = Math.min(count(cell.calls) + 1, LIMIT);
  cell.input = add(number(cell.input), usage?.prompt_tokens);
  cell.cached = add(number(cell.cached), usage?.prompt_tokens_details?.cached_tokens);
  cell.output = add(number(cell.output), usage?.completion_tokens);
  cell.cost = add(number(cell.cost), usage?.cost);
  cell.ms = add(number(cell.ms), elapsedMs);
  if (Number.isFinite(now) && now >= 0) cell.updated = now;
  return cell;
}

export function report(users) {
  const list = Array.isArray(users)
    ? users
    : users && typeof users[Symbol.iterator] === 'function'
      ? users
      : users
        ? [users]
        : [];
  const rows = new Map();
  for (const user of list) {
    const metrics = user?.metrics;
    if (!metrics || typeof metrics !== 'object') continue;
    for (const model of ALIASES) {
      const byModel = metrics[model];
      if (!byModel || typeof byModel !== 'object') continue;
      for (const provider of PROVIDERS) {
        const cell = byModel[provider];
        if (!cell || typeof cell !== 'object') continue;
        const calls = count(cell.calls);
        if (!calls) continue;
        let row = rows.get(model + '\0' + provider);
        if (!row) {
          row = { model, provider, calls: 0, input: 0, cached: 0, output: 0, cost: 0, ms: 0 };
          rows.set(model + '\0' + provider, row);
        }
        row.calls = Math.min(row.calls + calls, LIMIT);
        row.input = add(row.input, cell.input);
        row.cached = add(row.cached, cell.cached);
        row.output = add(row.output, cell.output);
        row.cost = add(row.cost, cell.cost);
        row.ms = add(row.ms, cell.ms);
      }
    }
  }
  return [...rows.values()].map(({ ms, ...row }) => ({
    ...row,
    meanMs: row.calls ? ms / row.calls : 0,
  }));
}
