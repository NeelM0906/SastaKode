// Bounded, dependency-free outcome counters. Only the eight fixed event types
// are accepted and stored on user.outcomes; unknown strings are rejected.
const EVENTS = [
  'helpful',
  'partial',
  'missed',
  'completed',
  'interrupted',
  'retried',
  'kept',
  'reverted',
];
const WINDOW_MS = 60_000;
const MAX_PER_MINUTE = 20;
const LIMIT = Number.MAX_SAFE_INTEGER;

function fail(status, message) {
  const error = new Error(message);
  error.status = status;
  throw error;
}

function count(value) {
  return Number.isSafeInteger(value) && value >= 0 ? Math.min(value, LIMIT) : 0;
}

export function outcome(user, event, now = Date.now()) {
  if (typeof event !== 'string' || !EVENTS.includes(event)) fail(400, 'unknown outcome event');
  if (!user || typeof user !== 'object') fail(400, 'invalid user');
  if (!Number.isFinite(now) || now < 0) fail(400, 'invalid now');

  const times = Array.isArray(user.eventTimes) ? user.eventTimes : (user.eventTimes = []);
  const cutoff = now - WINDOW_MS;
  const recent = times.filter((time) => Number.isFinite(time) && time > cutoff);
  if (recent.length >= MAX_PER_MINUTE) {
    user.eventTimes = recent;
    fail(429, 'outcome rate limit reached');
  }
  recent.push(now);
  user.eventTimes = recent;

  const counts =
    user.outcomes && typeof user.outcomes === 'object' ? user.outcomes : (user.outcomes = {});
  const total = Math.min(count(counts[event]) + 1, LIMIT);
  counts[event] = total;
  return total;
}

export function totals(users) {
  const list = Array.isArray(users)
    ? users
    : users && typeof users[Symbol.iterator] === 'function'
      ? users
      : users
        ? [users]
        : [];
  const result = {};
  for (const event of EVENTS) result[event] = 0;
  for (const user of list) {
    const outcomes = user?.outcomes;
    if (!outcomes || typeof outcomes !== 'object') continue;
    for (const event of EVENTS) {
      result[event] = Math.min(result[event] + count(outcomes[event]), LIMIT);
    }
  }
  return result;
}
