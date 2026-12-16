import { models, vercelModels } from './provider.js';
import { lists, capacities } from './choices.js';

// These profiles only describe how to use the local tools. They do not
// select a different backend model, alter sampling or load weights.
const freeInstructions = {
  'recursive/flint-v1.1:free':
    'Use short cycles. Start by searching for a distinctive symbol from the request. Batch related reads, then act on the evidence. Use exact replacements with the surrounding whitespace from a fresh read. For a failing check, inspect the first meaningful failure and adjust the implementation. Do not repeat an identical command without a change. Keep the final answer concise.',
};
const profiles = {
  flash:
    'Batch independent reads and act in short cycles and avoid rereading unchanged code. Reproduce the reported behavior where feasible, make small exact edits, then verify the public behavior, callers and regressions. Keep reports short.',
  qwen4:
    'Keep reasoning focused and avoid restating observations. Inspect the closest implementation, then make a concrete, minimal patch in the same style. Batch actions into short cycles. Check requested behavior, defaults, compatibility and regressions, then state the outcome briefly.',
  qwen38:
    'Follow the failing path directly to the implementation and read only needed sections. Act promptly in short batches without repeated inspections or progress narration. Reproduce the behavior where feasible, edit, check the result and regressions, then stop.',
  inkling:
    'Use list, search and read to navigate, edit for existing files, create only for new files. Shell is for authorized checks. Reproduce where feasible and batch actions. Verify behavior and regressions. Respect denials and use known information. Stop once verified without repeated reporting.',
};
export function modelProfile(model, base) {
  const family =
    Object.keys(models).find((k) => model === models[k] || model === vercelModels[k]) ??
    (['deepseek-flash', 'deepseek-v4-pro'].includes(model) ? 'flash' : undefined);
  const limit =
    lists[base]?.find((m) => m.id === model || (family && m.alias === family))?.limit ??
    (family
      ? Object.values(lists)
          .flat()
          .find((m) => m.id === model)?.limit
      : undefined);
  // Leave headroom for responses. The serialized character budget is not
  // a tokenizer and smaller / unknown models retain the prior upper bound.
  const chars = limit
    ? Math.min(1100000, Math.max(32000, Math.floor((limit - 16384) * 3.25)))
    : family
      ? 800000
      : capacities.chars;
  return { instruction: freeInstructions[model] || profiles[family] || '', chars, limit };
}
