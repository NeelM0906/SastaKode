// Direct supplier access for benchmarks and local development only.
// The app and CLI never import this folder, and build.sh rejects a build that contains it.
import { complete as send } from '../src/provider.js';
import { router, vercel, models, vercelModels } from '../cloud/lib/provider.js';
import { freeModels } from '../cloud/lib/free.js';

export { request, events } from '../src/provider.js';
export { router, vercel, models, vercelModels };
export const direct = 'https://api.deepseek.com';
const isVercel = (base) => base === vercel || base === 'https://ai-gateway.vercel.sh/v1';
export const modelsAt = (base) => (isVercel(base?.replace(/\/+$/, '')) ? vercelModels : models);

export function connection(env = process.env) {
  const url = new URL(env.SASTAKODE_BASE_URL || router);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !(url.protocol === 'https:' || (local && url.protocol === 'http:'))
  )
    throw Error(
      'Use an HTTPS base URL or HTTP on loopback, without credentials or query parameters.',
    );
  const base = url.href.replace(/\/+$/, '');
  const keyName =
    base === router ? 'OPENROUTER_API_KEY' : isVercel(base) ? 'AI_GATEWAY_API_KEY' : 'SASTAKODE_API_KEY';
  const key = env[keyName];
  if (!key && !local) throw Error('Set ' + keyName + ' or run the offline demo.');
  return { base, key };
}

function thinking(base, effort) {
  if (!effort) return {};
  if (new URL(base).origin === direct)
    return effort === 'none'
      ? { thinking: { type: 'disabled' } }
      : { thinking: { type: 'enabled' }, reasoning_effort: effort };
  return base === router || isVercel(base) ? { reasoning: { effort } } : { reasoning_effort: effort };
}

// Takes the engine's public model names, or an exact supplier ID.
export function complete(config, { reasoning_effort, ...payload }, ...rest) {
  const { base } = config;
  const names = modelsAt(base);
  const deepseek = new URL(base).origin === direct;
  const alias =
    Object.keys(models).find((name) => [name, models[name]].includes(payload.model)) ?? payload.model;
  const model = Object.hasOwn(names, alias) ? names[alias] : alias;
  if (deepseek && model !== models.flash && Object.values(models).includes(model))
    throw Error('Select Flash or a direct DeepSeek model ID for this endpoint.');
  if (isVercel(base) && !model.includes('/')) throw Error('Vercel AI Gateway needs a provider/model ID.');
  return send(
    {
      ...config,
      // A flowing OpenRouter response may spend minutes in reasoning.
      timeout: base === router ? false : undefined,
      cost: isVercel(base) ? gatewayCost : undefined,
    },
    {
      ...payload,
      ...thinking(base, reasoning_effort),
      model: deepseek && model === models.flash ? 'deepseek-flash' : model,
      // Verified to accept larger output there.
      ...(base === router && [models.flash, freeModels.flint].includes(model) ? { max_tokens: 32000 } : {}),
    },
    ...rest,
  );
}
function gatewayCost(event) {
  const cost =
    event.usage?.cost ?? event.providerMetadata?.gateway?.cost ?? event.provider_metadata?.gateway?.cost;
  if (typeof cost !== 'number' && (typeof cost !== 'string' || !cost.trim())) return;
  const amount = Number(cost);
  if (Number.isFinite(amount) && amount >= 0) return amount;
}
