// The public model list. Clients know these names only. The hosted service
// decides where each one runs.
export const models = {
  flash: { name: 'DeepSeek V4.1 Flash', limit: 1048576, efforts: ['low', 'high'] },
  qwen4: { name: 'Qwen4 35B A3B', limit: 1048576, efforts: ['low', 'high'] },
  inkling: { name: 'Inkling 2 Mini', limit: 1048576, efforts: ['low', 'medium', 'high'] },
  qwen38: { name: 'Qwen3.8 27B', limit: 1024000, efforts: ['low', 'medium'] },
  flint: { name: 'Flint 1.1 · Free', limit: 262144, efforts: [] },
};
export const catalog = Object.entries(models).map(([id, model]) => ({ id, ...model }));

// Sessions and settings saved by 0.4.1 and earlier used longer IDs.
const earlier = {
  'deepseek-v4.1-flash-1214': 'flash',
  'deepseek-flash': 'flash',
  'qwen4-35b-a3b': 'qwen4',
  'qwen3.8-27b': 'qwen38',
  'inkling-2-mini': 'inkling',
  'flint-v1.1': 'flint',
};
export function knownModel(id) {
  if (typeof id !== 'string') return;
  if (Object.hasOwn(models, id)) return id;
  const name = id.split('/').pop().replace(/:free$/, '');
  if (Object.hasOwn(earlier, name)) return earlier[name];
}

export function reasoning(id, effort) {
  if (!effort || effort === 'auto') return {};
  if (!models[id].efforts.includes(effort))
    throw Error('This thinking level is unavailable for the selected model.');
  return { reasoning_effort: effort };
}
