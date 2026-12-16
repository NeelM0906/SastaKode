import { randomUUID } from 'node:crypto';

const WINDOW_MS = 60_000;
const MAX_PENDING = 8;
const MAX_PER_USER_MINUTE = 30;

function fail(status, message) {
  const error = new Error(message);
  error.status = status;
  throw error;
}

function isInt(value) {
  return typeof value === 'number' && Number.isSafeInteger(value);
}

function requireInt(value, status, label) {
  if (!isInt(value) || value < 0) fail(status, label + ' must be a nonnegative integer');
}

function checkState(state) {
  if (!state || typeof state !== 'object') fail(500, 'invalid state');
  if (!Array.isArray(state.users) || !Array.isArray(state.pending)) fail(500, 'invalid state');
  requireInt(state.limit, 500, 'state.limit');
}

function findUser(state, id) {
  return state.users.find((user) => user && user.id === id);
}

function recentEntries(state) {
  const history = Array.isArray(state.history) ? state.history : [];
  return history.filter(
    (entry) => entry && typeof entry.ticket === 'string' && typeof entry.id === 'string' && isInt(entry.started),
  );
}

function countInWindow(state, id, now) {
  const cutoff = now - WINDOW_MS;
  const tickets = new Set();
  for (const entry of recentEntries(state)) {
    if (entry.id === id && entry.started > cutoff) tickets.add(entry.ticket);
  }
  for (const row of state.pending) {
    if (row && row.id === id && isInt(row.started) && row.started > cutoff) tickets.add(row.ticket);
  }
  return tickets.size;
}

function newTicket(state, history) {
  const used = new Set(history.map((entry) => entry.ticket));
  for (const row of state.pending) if (row && typeof row.ticket === 'string') used.add(row.ticket);
  for (let i = 0; i < 10; i++) {
    const ticket = randomUUID();
    if (!used.has(ticket)) return ticket;
  }
  fail(500, 'could not allocate ticket');
}

export function reserve(state, id, model, provider, hold, now) {
  checkState(state);
  if (typeof id !== 'string' || id.length === 0) fail(400, 'invalid id');
  if (typeof model !== 'string' || typeof provider !== 'string') fail(400, 'invalid model or provider');
  if (!isInt(now) || now < 0) fail(400, 'invalid now');
  if (!isInt(hold) || hold <= 0) fail(400, 'hold must be a positive integer');
  if (state.paused) fail(503, 'usage is paused');
  if (!isInt(state.end) || now >= state.end) fail(403, 'cohort has ended');

  const user = findUser(state, id);
  if (!user || user.disabled) fail(403, 'account is revoked');
  requireInt(user.spent, 500, 'user.spent');
  requireInt(user.limit, 500, 'user.limit');

  let spentTotal = 0;
  let pendingTotal = 0;
  let userPendingTotal = 0;
  let userPendingCount = 0;
  for (const row of state.pending) {
    if (!row || typeof row.id !== 'string' || !isInt(row.hold) || row.hold < 0) fail(500, 'invalid pending row');
    pendingTotal += row.hold;
    if (row.id === id) {
      userPendingTotal += row.hold;
      userPendingCount++;
    }
  }
  for (const item of state.users) {
    if (!item || typeof item.id !== 'string') fail(500, 'invalid user');
    requireInt(item.spent, 500, 'user.spent');
    spentTotal += item.spent;
  }

  if (userPendingCount > 0) fail(429, 'user already has an in-flight request');
  if (state.pending.length >= MAX_PENDING) fail(429, 'global concurrency limit reached');
  if (spentTotal + pendingTotal + hold > state.limit) fail(402, 'cohort budget exceeded');
  if (user.spent + userPendingTotal + hold > user.limit) fail(402, 'user budget exceeded');
  if (countInWindow(state, id, now) >= MAX_PER_USER_MINUTE) fail(429, 'user minute limit reached');

  const history = recentEntries(state).filter((entry) => entry.started > now - WINDOW_MS);
  const ticket = newTicket(state, history);
  const row = { ticket, id, model, provider, hold, started: now };
  state.pending.push(row);
  history.push({ ticket, id, started: now });
  state.history = history;
  return ticket;
}

export function settle(state, ticket, charged) {
  checkState(state);
  if (typeof ticket !== 'string' || ticket.length === 0) fail(400, 'invalid ticket');
  if (!isInt(charged) || charged < 0) fail(400, 'charged must be a nonnegative integer');

  const index = state.pending.findIndex((row) => row && row.ticket === ticket);
  if (index === -1) fail(404, 'unknown ticket');
  const row = state.pending[index];
  if (typeof row.id !== 'string' || !isInt(row.hold) || row.hold < 0) fail(500, 'invalid pending row');
  const user = findUser(state, row.id);
  if (!user) fail(403, 'account is revoked');
  requireInt(user.spent, 500, 'user.spent');
  requireInt(user.limit, 500, 'user.limit');

  user.spent += charged;
  state.pending.splice(index, 1);
  if (charged > row.hold) state.paused = true;
  return row;
}
