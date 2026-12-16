import { createHash, randomBytes } from 'node:crypto';

const MAX_SEATS = 100;
const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function forbidden(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function requireNow(now) {
  if (!Number.isInteger(now)) throw new TypeError('now must be integer milliseconds');
}

function hash(value) {
  return createHash('sha256').update(value).digest('hex');
}

function cap(state) {
  return Math.min(Number.isInteger(state.seats) ? state.seats : 0, MAX_SEATS);
}

function activeCount(state) {
  return state.users.filter((u) => !u.disabled).length;
}

export function issue(state, now) {
  requireNow(now);
  if (now >= state.end) throw forbidden(403, 'pilot has ended');
  if (activeCount(state) >= cap(state)) throw forbidden(409, 'seat cap reached');

  const id = randomBytes(16).toString('hex');
  const invite = randomBytes(32).toString('hex');
  state.users.push({
    id,
    inviteHash: hash(invite),
    expires: now + INVITE_TTL_MS,
    tokenHash: null,
    joined: null,
    disabled: false,
  });
  return { id, invite };
}

export function redeem(state, invite, now) {
  requireNow(now);
  if (now >= state.end) throw forbidden(403, 'pilot has ended');
  if (typeof invite !== 'string' || invite.length === 0) throw forbidden(401, 'invalid invite');

  const inviteHash = hash(invite);
  const user = state.users.find((u) => u.inviteHash === inviteHash);
  if (!user) throw forbidden(401, 'invalid invite');
  if (user.disabled) throw forbidden(403, 'user is disabled');
  if (now >= user.expires) throw forbidden(401, 'invite expired');
  if (user.tokenHash !== null || user.joined !== null) throw forbidden(409, 'invite already redeemed');
  if (activeCount(state) > cap(state)) throw forbidden(409, 'seat cap reached');

  const token = randomBytes(32).toString('hex');
  user.tokenHash = hash(token);
  user.joined = now;
  return { id: user.id, token };
}

export function authenticate(state, token, now) {
  requireNow(now);
  if (now >= state.end) throw forbidden(403, 'pilot has ended');
  if (typeof token !== 'string' || token.length === 0) throw forbidden(401, 'invalid token');

  const tokenHash = hash(token);
  const user = state.users.find((u) => u.tokenHash === tokenHash);
  if (!user) throw forbidden(401, 'invalid token');
  if (user.disabled) throw forbidden(403, 'user is disabled');
  return { ...user };
}

export function revoke(state, id) {
  const user = state.users.find((u) => u.id === id);
  if (!user) throw forbidden(401, 'unknown user');
  user.disabled = true;
  user.inviteHash = null;
  user.tokenHash = null;
  return user;
}
