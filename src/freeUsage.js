// Decode OpenRouter /api/v1/key daily free-model quota.
// Returns only { used, limit, remaining }; errors are generic and never include payload data.

const INVALID = 'Invalid free model usage response';

function plainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function quotaField(source, name) {
  if (!Object.hasOwn(source, name)) throw new Error(INVALID);
  const value = source[name];
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new Error(INVALID);
  }
  return value;
}

export function quota(json) {
  if (!plainObject(json) || !plainObject(json.data)) throw new Error(INVALID);
  const daily = json.data.free_model_daily_requests;
  if (!plainObject(daily)) throw new Error(INVALID);

  const used = quotaField(daily, 'used');
  const limit = quotaField(daily, 'limit');
  const remaining = quotaField(daily, 'remaining');

  if (limit === 0 || used + remaining !== limit) throw new Error(INVALID);

  return { used, limit, remaining };
}
