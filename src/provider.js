import { personal, freePolicy, freeModels } from './free.js';
import { createParser } from 'eventsource-parser';

export const models = {
  flash: 'deepseek/deepseek-v4.1-flash-1214',
  qwen4: 'qwen/qwen4-35b-a3b',
  qwen38: 'qwen/qwen3.8-27b',
  inkling: 'thinkingmachines/inkling-2-mini',
};
export const router = 'https://openrouter.ai/api/v1';

// Keep the conservative fallback for unverified endpoints and smaller models.
export function outputLimit(base, model) {
  if (base === router && model === models.flash) return 32000;
  if ((base === router || base === personal) && model === freeModels.flint) return 32000;
  return 8192;
}

export const vercel = 'https://ai-gateway.vercel.sh/coding-agent/v1';
export const vercelModels = {
  ...models,
  qwen4: 'alibaba/qwen4-35b-a3b',
  qwen38: 'alibaba/qwen3.8-27b',
};

function isVercel(base) {
  return base === vercel || base === 'https://ai-gateway.vercel.sh/v1';
}

export function modelsAt(base) {
  return isVercel(base?.replace(/\/+$/, '')) ? vercelModels : models;
}

function providerMessage(reason, key) {
  if (typeof reason !== 'string') return '';
  // Some upstream errors include account balances or exact request sizes.
  if (/\d/.test(reason) && /tokens?\b|\$|\b(usd|credits?|cost|balance|spend)\b/i.test(reason))
    return 'The provider declined the request. Check your account or try a shorter prompt.';
  return (key ? reason.replaceAll(key, '[redacted]') : reason).slice(0, 350);
}

export function connection(env = process.env) {
  const url = new URL(env.SASTAKODE_BASE_URL || router);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !(url.protocol === 'https:' || (local && url.protocol === 'http:'))
  ) {
    throw Error(
      'Use an HTTPS base URL or HTTP on loopback, without credentials or query parameters.',
    );
  }
  const base = url.href.replace(/\/+$/, '');
  const keyName =
    base === router
      ? 'OPENROUTER_API_KEY'
      : isVercel(base)
        ? 'AI_GATEWAY_API_KEY'
        : 'SASTAKODE_API_KEY';
  const key =
    env[keyName] ||
    (base === 'https://ai-gateway.vercel.sh/v1' ? env.SASTAKODE_API_KEY : undefined);
  if (!key && !local) throw Error('Set ' + keyName + ' or run sastakode demo.');
  return { base, key };
}

export async function request({ base, key }, payload, signal) {
  if (base === personal) {
    // No raw request pass-through on OAuth keys. Only fixed model IDs,
    // text chat and local function tools can use this credential.
    const {model,messages,tools,max_tokens}=payload;
    if (!Array.isArray(messages) || messages.some(m=>m.content!==null&&m.content!==undefined&&typeof m.content!=='string') ||
        (tools && (!Array.isArray(tools)||tools.some(t=>t.type!=='function'))))
      throw Error('Only text and local tools are supported on Free.');
    payload={model,messages,tools,max_tokens:Math.min(outputLimit(base, model),max_tokens||8192),stream:true,
      stream_options:{include_usage:true},provider:freePolicy(model)};
    base=router;
  }
  const headers = { 'content-type': 'application/json' };
  if (key) headers.authorization = 'Bearer ' + key;
  const response = await fetch(base + '/chat/completions', {
    method: 'POST',
    redirect: 'error',
    signal,
    headers,
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const reason = providerMessage((await response.json().catch(() => null))?.error?.message, key);
    throw Object.assign(
      Error('Provider HTTP ' + response.status + (reason ? ' · ' + reason : '')),
      {
        status: response.status,
      },
    );
  }
  return response;
}

// Buffer only the current SSE event. UTF-8 sequences and JSON may span TCP chunks.
export async function* events(response) {
  if (response.headers.get('content-type')?.includes('application/json')) {
    yield await response.json();
    return;
  }
  let queue = [];
  const parser = createParser({
    maxBufferSize: 2_000_000,
    onEvent: ({ data }) => queue.push(data),
  });
  for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
    parser.feed(chunk);
    for (const data of queue) {
      if (data.trim() === '[DONE]') return;
      yield JSON.parse(data);
    }
    queue = [];
  }
  throw Error('Interrupted model stream. No pending tool calls were executed.');
}

export async function complete(config, payload, signal, onText, onUsage) {
  const direct = new URL(config.base).origin === 'https://api.deepseek.com';
  const gateway = isVercel(config.base);
  const preset = gateway && Object.keys(models).find((k) => models[k] === payload.model);
  const model = preset
    ? vercelModels[preset]
    : direct && payload.model === models.flash
      ? 'deepseek-flash'
      : payload.model;
  if (gateway && !model.includes('/')) throw Error('Vercel AI Gateway needs a provider/model ID.');
  if (direct && Object.values(models).includes(model))
    throw Error('Select Flash or a direct DeepSeek model ID for this endpoint.');
  // A flowing OpenRouter response may spend minutes in reasoning. Keep
  // caller cancellation live without terminating a healthy stream.
  const timeout = (config.base === router || config.base === personal || config.transport === router)
    ? signal : AbortSignal.any([signal, AbortSignal.timeout(210000)]);
  const body = { ...payload, model, stream: true };
  let response;
  try {
    response = await request(config, { ...body, stream_options: { include_usage: true } }, timeout);
  } catch (error) {
    // Some compatible servers reject this optional field before generation.
    // Never retry an interrupted or potentially billable request.
    if (![400, 422].includes(error.status) || !/stream_options|include_usage/i.test(error.message))
      throw error;
    response = await request(config, body, timeout);
  }
  const message = { role: 'assistant', content: '' };
  const calls = new Map();
  const reasoning = new Map();
  let finish, usage, gatewayCost;
  for await (const event of events(response)) {
    if (event.error)
      throw Error(
        providerMessage(event.error.message, config.key) || 'Provider failed during generation.',
      );
    if (event.usage) usage = event.usage;
    if (gateway) {
      const cost =
        event.usage?.cost ??
        event.providerMetadata?.gateway?.cost ??
        event.provider_metadata?.gateway?.cost;
      if (typeof cost === 'number' || (typeof cost === 'string' && cost.trim() !== '')) {
        const amount = Number(cost);
        if (Number.isFinite(amount) && amount >= 0) gatewayCost = amount;
      }
    }
    const choice = event.choices?.[0];
    if (!choice) continue;
    const delta = choice.delta ?? choice.message ?? {};
    const text = Array.isArray(delta.content)
      ? delta.content.map((part) => part?.text ?? '').join('')
      : delta.content;
    if (typeof text === 'string' && text.length) {
      message.content += text;
      onText(text);
    }
    const thought = delta.reasoning_content ?? delta.reasoning;
    if (typeof thought === 'string' && thought)
      message.reasoning_content = (message.reasoning_content || '') + thought;
    for (const [position, part] of (delta.reasoning_details ?? []).entries()) {
      const index = part.index ?? position;
      const old = reasoning.get(index) || {};
      const next = { ...old, ...part };
      for (const field of ['text', 'data', 'summary']) {
        if (typeof part[field] === 'string') next[field] = (old[field] || '') + part[field];
      }
      reasoning.set(index, next);
    }
    for (const [position, part] of (delta.tool_calls || []).entries()) {
      const index = part.index ?? position;
      const call = calls.get(index) || { type: 'function', function: { name: '', arguments: '' } };
      if (part.id) call.id = part.id;
      call.function.name += part.function?.name || '';
      const args = part.function?.arguments;
      if (args != null)
        call.function.arguments += typeof args === 'string' ? args : JSON.stringify(args);
      calls.set(index, call);
    }
    if (choice.finish_reason) finish = choice.finish_reason;
  }
  onUsage(gatewayCost === undefined ? usage : { ...usage, cost: gatewayCost });
  if (config.base===personal && !(usage?.cost===0||usage?.cost==='0'))
    throw Error('Could not verify free inference. No tools were executed.');
  if (finish === 'length') throw new OutputLimitError();
  if (!['stop', 'tool_calls'].includes(finish))
    throw Error('Incomplete model response (' + (finish || 'no finish reason') + ').');
  if (reasoning.size) message.reasoning_details = [...reasoning.values()];
  if (calls.size) {
    message.tool_calls = [...calls.values()];
    if (
      message.tool_calls.some((c) => typeof c.id !== 'string' || !c.id || !c.function.name) ||
      new Set(message.tool_calls.map((c) => c.id)).size !== calls.size
    )
      throw Error('Invalid tool call batch.');
  } else if (!message.content) throw Error('Empty model response.');
  return message;
}

// A completed, metered response may still end halfway through an operation.
// Do not attach its tool payload to the error or persist it in the history.
export class OutputLimitError extends Error {
  constructor() {
    super('Generation reached the output limit. No partial tool calls were run.');
    this.name = 'OutputLimitError';
  }
}
