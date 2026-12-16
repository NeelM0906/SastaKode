import { models, vercelModels } from './provider.js';

const efforts = new Set(['low', 'medium', 'high']);
const roles = new Set(['system', 'user', 'assistant', 'tool']);
const forbiddenMessageFields = new Set([
  'image',
  'images',
  'image_url',
  'audio',
  'attachments',
  'file',
  'files',
]);

function fail() {
  throw Object.assign(new Error('Invalid request.'), { status: 400 });
}

function plain(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function content(value) {
  if (typeof value === 'string' || value === null) return value;
  fail();
}

function toolCall(call) {
  if (!plain(call) || call.type !== 'function' || !plain(call.function)) fail();
  const { name, arguments: args } = call.function;
  if (typeof call.id !== 'string' || !call.id) fail();
  if (typeof name !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(name)) fail();
  if (typeof args !== 'string') fail();
  return { id: call.id, type: 'function', function: { name, arguments: args } };
}

function messages(value) {
  if (!Array.isArray(value) || !value.length) fail();
  const pending = new Set();
  const seen = new Set();
  return value.map((message) => {
    if (!plain(message) || !roles.has(message.role)) fail();
    for (const key of Object.keys(message))
      if (forbiddenMessageFields.has(key)) fail();
    const role = message.role;
    if (message.tool_call_id !== undefined && role !== 'tool') fail();
    if (message.tool_calls !== undefined && role !== 'assistant') fail();
    if (role === 'tool') {
      if (pending.size === 0) fail();
      if (typeof message.tool_call_id !== 'string' || !message.tool_call_id) fail();
      if (!pending.has(message.tool_call_id)) fail();
      pending.delete(message.tool_call_id);
      return {
        role,
        content: content(message.content),
        tool_call_id: message.tool_call_id,
      };
    }
    if (pending.size) fail();
    if (role === 'assistant' && message.tool_calls !== undefined) {
      if (!Array.isArray(message.tool_calls) || !message.tool_calls.length) fail();
      const calls = message.tool_calls.map(toolCall);
      for (const call of calls) {
        if (seen.has(call.id) || pending.has(call.id)) fail();
        seen.add(call.id);
        pending.add(call.id);
      }
      const out = { role, content: content(message.content ?? null), tool_calls: calls };
      return out;
    }
    if (message.content === undefined) fail();
    return { role, content: content(message.content) };
  }).map((message, index, all) => {
    if (message.role !== 'tool' && pending.size) fail();
    if (index === all.length - 1 && pending.size) fail();
    return message;
  });
}

function tools(value) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) fail();
  return value.map((entry) => {
    if (!plain(entry) || entry.type !== 'function' || !plain(entry.function)) fail();
    const { function: fn } = entry;
    if (typeof fn.name !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(fn.name)) fail();
    if (fn.description !== undefined && typeof fn.description !== 'string') fail();
    if (fn.parameters !== undefined && !plain(fn.parameters)) fail();
    const out = { name: fn.name };
    if (fn.description !== undefined) out.description = fn.description;
    if (fn.parameters !== undefined) {
      try {
        out.parameters = structuredClone(fn.parameters);
      } catch {
        fail();
      }
    }
    return { type: 'function', function: out };
  });
}

export function envelope(input, allowed = models) {
  if (!plain(input)) fail();
  if (typeof input.model !== 'string') fail();
  const alias = Object.keys(allowed).find(
    (key) =>
      input.model === key ||
      input.model === allowed[key] ||
      (allowed === models && input.model === vercelModels[key]),
  );
  if (!alias) fail();
  if (input.stream !== undefined && input.stream !== true) fail();
  const max =
    input.max_tokens !== undefined
      ? input.max_tokens
      : input.max_completion_tokens !== undefined
        ? input.max_completion_tokens
        : 8192;
  if (!Number.isSafeInteger(max) || max < 1 || max > 8192) fail();
  const list = messages(input.messages);
  const selected = tools(input.tools);
  let effort;
  if (input.reasoning_effort !== undefined) effort = input.reasoning_effort;
  else if (input.reasoning !== undefined) {
    if (!plain(input.reasoning)) fail();
    effort = input.reasoning.effort;
  }
  if (effort !== undefined && !efforts.has(effort)) fail();
  const body = {
    model: allowed[alias],
    messages: list,
    max_tokens: max,
    stream: true,
    stream_options: { include_usage: true },
  };
  if (selected !== undefined) body.tools = selected;
  if (effort !== undefined) body.reasoning = { effort };
  return { alias, body };
}
