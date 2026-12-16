const MAX_COST = 100;

function parseCost(value) {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 && value <= MAX_COST ? value : null;
  }
  if (typeof value === 'string') {
    if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(value)) return null;
    const cost = Number(value);
    return Number.isFinite(cost) && cost >= 0 && cost <= MAX_COST ? cost : null;
  }
  return null;
}

function parseTokens(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

export function receipt(usage, fallbackCost) {
  if (usage === null || typeof usage !== 'object' || Array.isArray(usage)) return null;

  const promptTokens = parseTokens(usage.prompt_tokens);
  const completionTokens = parseTokens(usage.completion_tokens);
  if (promptTokens === null || completionTokens === null) return null;
  if (promptTokens === 0 && completionTokens === 0) return null;

  let cachedRaw;
  if (usage.prompt_tokens_details !== undefined) {
    const details = usage.prompt_tokens_details;
    if (details === null || typeof details !== 'object' || Array.isArray(details)) return null;
    if (details.cached_tokens !== undefined) cachedRaw = details.cached_tokens;
  }
  if (cachedRaw === undefined && usage.prompt_cache_hit_tokens !== undefined) {
    cachedRaw = usage.prompt_cache_hit_tokens;
  }

  const cachedTokens = cachedRaw === undefined ? 0 : parseTokens(cachedRaw);
  if (cachedTokens === null || cachedTokens > promptTokens) return null;

  const rawCost = usage.cost !== undefined ? usage.cost : fallbackCost;
  const cost = parseCost(rawCost);
  if (cost === null) return null;

  return {
    cost,
    prompt_tokens: promptTokens,
    completion_tokens: completionTokens,
    prompt_tokens_details: { cached_tokens: cachedTokens },
  };
}
