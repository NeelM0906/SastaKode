// The only list of upstream suppliers. Developer tooling in dev/ imports it too.
// Nothing here ships in the desktop app or the CLI.
import { createParser } from 'eventsource-parser';

export const models = {
  flash: 'deepseek/deepseek-v4.1-flash-1214',
  qwen4: 'qwen/qwen4-35b-a3b',
  qwen38: 'qwen/qwen3.8-27b',
  inkling: 'thinkingmachines/inkling-2-mini',
};
export const router = 'https://openrouter.ai/api/v1';

export const vercel = 'https://ai-gateway.vercel.sh/coding-agent/v1';
export const vercelModels = {
  ...models,
  qwen4: 'alibaba/qwen4-35b-a3b',
  qwen38: 'alibaba/qwen3.8-27b',
};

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
