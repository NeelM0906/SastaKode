import { createParser } from 'eventsource-parser';

// Transport for the hosted Sastakode service. It sends public model names and
// has no knowledge of where a model runs.
function serviceMessage(reason, key) {
  if (typeof reason !== 'string') return '';
  // Some errors include account balances or exact request sizes.
  if (/\d/.test(reason) && /tokens?\b|\$|\b(usd|credits?|cost|balance|spend)\b/i.test(reason))
    return 'Sastakode declined the request. Check your account status or try a shorter prompt.';
  return (key ? reason.replaceAll(key, '[redacted]') : reason).slice(0, 350);
}

export async function request({ base, key }, payload, signal) {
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
    const reason = serviceMessage((await response.json().catch(() => null))?.error?.message, key);
    throw Object.assign(
      Error(reason || 'Sastakode could not complete this request (HTTP ' + response.status + ').'),
      { status: response.status },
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
  const timeout = config.timeout === false
    ? signal : AbortSignal.any([signal, AbortSignal.timeout(210000)]);
  const body = { ...payload, stream: true };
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
  let finish, usage, cost;
  for await (const event of events(response)) {
    if (event.error)
      throw Error(
        serviceMessage(event.error.message, config.key) || 'Sastakode was interrupted during generation.',
      );
    if (event.usage) usage = event.usage;
    cost = config.cost?.(event) ?? cost;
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
  onUsage(cost === undefined ? usage : { ...usage, cost });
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
