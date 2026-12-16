import test from 'node:test';
import assert from 'node:assert/strict';
import { issue, redeem, authenticate, revoke } from '../lib/accounts.js';

const NOW = 1_700_000_000_000;
const DAY = 24 * 60 * 60 * 1000;

function base(seats = 10, end = NOW + 90 * DAY) {
  return { seats, users: [], end };
}

test('issue, redeem and authenticate round trip without raw credentials in state', () => {
  const state = base();
  const { id, invite } = issue(state, NOW);
  assert.equal(state.users.length, 1);
  assert.equal(state.users[0].id, id);
  assert.equal(state.users[0].expires, NOW + 7 * DAY);
  assert.ok(!JSON.stringify(state).includes(invite));

  const redeemed = redeem(state, invite, NOW + 1000);
  assert.equal(redeemed.id, id);
  assert.ok(!JSON.stringify(state).includes(redeemed.token));

  const user = authenticate(state, redeemed.token, NOW + 2000);
  assert.equal(user.id, id);
  assert.equal(user.joined, NOW + 1000);
  assert.equal(user.disabled, false);
});

test('invite expires after 7 days', () => {
  const state = base();
  const { invite } = issue(state, NOW);
  assert.throws(() => redeem(state, invite, NOW + 7 * DAY + 1), (e) => e.status === 401);
});

test('pilot end blocks issue, redeem and authenticate', () => {
  const state = base();
  const a = issue(state, NOW);
  const b = redeem(state, a.invite, NOW);
  const pending = issue(state, NOW);
  const ended = { ...state, end: NOW + 10 };
  assert.throws(() => issue(ended, NOW + 10), (e) => e.status === 403);
  assert.throws(() => redeem(ended, pending.invite, NOW + 10), (e) => e.status === 403);
  assert.throws(() => authenticate(ended, b.token, NOW + 10), (e) => e.status === 403);
});

test('replay of a redeemed invite fails', () => {
  const state = base();
  const { invite } = issue(state, NOW);
  redeem(state, invite, NOW);
  assert.throws(() => redeem(state, invite, NOW + 1), (e) => e.status === 409);
});

test('revocation disables invitation and token', () => {
  const state = base();
  const { id, invite } = issue(state, NOW);
  const { token } = redeem(state, invite, NOW);
  revoke(state, id);
  assert.throws(() => authenticate(state, token, NOW + 1), (e) => e.status === 401);
  assert.throws(() => redeem(state, invite, NOW + 1), (e) => e.status === 401);
  assert.equal(state.users[0].disabled, true);
});

test('seat cap enforced, never above 100', () => {
  const small = base(1);
  const first = issue(small, NOW);
  assert.throws(() => issue(small, NOW), (e) => e.status === 409);
  revoke(small, first.id);
  assert.equal(issue(small, NOW).invite.length, 64);

  const huge = base(1000, NOW + 1000 * DAY);
  for (let i = 0; i < 100; i += 1) redeem(huge, issue(huge, NOW).invite, NOW);
  assert.throws(() => issue(huge, NOW), (e) => e.status === 409);
});
