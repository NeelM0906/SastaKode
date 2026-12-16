import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reserve, settle } from '../lib/limits.js';

function makeState(overrides = {}) {
  return {
    paused: false,
    end: 2_000_000_000_000,
    limit: 500_000_000,
    users: [
      { id: 'alice', disabled: false, spent: 0, limit: 5_000_000 },
      { id: 'bob', disabled: false, spent: 0, limit: 5_000_000 },
    ],
    pending: [],
    ...overrides,
  };
}

function throwsStatus(fn, status) {
  assert.throws(fn, (error) => {
    assert.ok(error instanceof Error);
    assert.equal(typeof error.status, 'number');
    if (status !== undefined) assert.equal(error.status, status);
    return true;
  });
}

const NOW = 1_800_000_000_000;

test('reserve returns unique ticket and records pending row', () => {
  const state = makeState();
  const ticket = reserve(state, 'alice', 'flash', 'openrouter', 1000, NOW);
  assert.equal(typeof ticket, 'string');
  assert.ok(ticket.length > 0);
  assert.deepEqual(state.pending, [
    { ticket, id: 'alice', model: 'flash', provider: 'openrouter', hold: 1000, started: NOW },
  ]);
  assert.equal(reserve(state, 'bob', 'flash', 'openrouter', 1000, NOW).length > 0, true);
});

test('reserve enforces paused, end, revoked and hold validation', () => {
  const paused = makeState({ paused: true });
  throwsStatus(() => reserve(paused, 'alice', 'flash', 'openrouter', 1, NOW));
  assert.equal(paused.pending.length, 0);

  const ended = makeState({ end: NOW });
  throwsStatus(() => reserve(ended, 'alice', 'flash', 'openrouter', 1, NOW));
  const beforeEnd = makeState({ end: NOW + 1 });
  reserve(beforeEnd, 'alice', 'flash', 'openrouter', 1, NOW);

  const disabled = makeState({ users: [{ id: 'alice', disabled: true, spent: 0, limit: 5_000_000 }] });
  throwsStatus(() => reserve(disabled, 'alice', 'flash', 'openrouter', 1, NOW));
  const missing = makeState();
  throwsStatus(() => reserve(missing, 'carol', 'flash', 'openrouter', 1, NOW));

  for (const hold of [0, -1, 1.5, '5', null, undefined, NaN, Infinity]) {
    const state = makeState();
    throwsStatus(() => reserve(state, 'alice', 'flash', 'openrouter', hold, NOW));
    assert.equal(state.pending.length, 0);
  }
});

test('reserve enforces cohort and user budgets including all pending holds', () => {
  const state = makeState({ limit: 1000, users: [{ id: 'alice', disabled: false, spent: 0, limit: 1000 }] });
  reserve(state, 'alice', 'flash', 'openrouter', 400, NOW);
  settle(state, state.pending[0].ticket, 400);
  reserve(state, 'alice', 'flash', 'openrouter', 600, NOW);
  // 400 spent + 600 pending = 1000, next hold exceeds total
  throwsStatus(() => reserve(state, 'alice', 'flash', 'openrouter', 1, NOW));
  assert.equal(state.pending.length, 1);
  assert.equal(state.paused, false);
});

test('reserve enforces per-user budget and concurrency limits', () => {
  const state = makeState({ users: [{ id: 'alice', disabled: false, spent: 0, limit: 100 }] });
  reserve(state, 'alice', 'flash', 'openrouter', 60, NOW);
  throwsStatus(() => reserve(state, 'alice', 'flash', 'openrouter', 1, NOW)); // in-flight
  settle(state, state.pending[0].ticket, 60);
  throwsStatus(() => reserve(state, 'alice', 'flash', 'openrouter', 41, NOW));
  reserve(state, 'alice', 'flash', 'openrouter', 40, NOW);

  const many = makeState();
  for (let i = 0; i < 8; i++) {
    many.users.push({ id: 'u' + i, disabled: false, spent: 0, limit: 1_000_000 });
    reserve(many, 'u' + i, 'flash', 'openrouter', 1, NOW);
  }
  throwsStatus(() => reserve(many, 'alice', 'flash', 'openrouter', 1, NOW));
  assert.equal(many.pending.length, 8);
});

test('one in-flight per user blocks parallel holds', () => {
  const state = makeState();
  reserve(state, 'alice', 'flash', 'openrouter', 10, NOW);
  throwsStatus(() => reserve(state, 'alice', 'flash', 'openrouter', 10, NOW));
  // Bob is unaffected
  reserve(state, 'bob', 'flash', 'openrouter', 10, NOW);
  assert.equal(state.pending.length, 2);
});

test('rolling minute allows 30 requests per user and resets after 60s', () => {
  const state = makeState();
  for (let i = 0; i < 30; i++) {
    const ticket = reserve(state, 'alice', 'flash', 'openrouter', 1, NOW + i);
    settle(state, ticket, 1);
  }
  throwsStatus(() => reserve(state, 'alice', 'flash', 'openrouter', 1, NOW + 30));
  // bob still has his own allowance
  reserve(state, 'bob', 'flash', 'openrouter', 1, NOW + 30);
  // exactly 60s after the first request it leaves the window
  reserve(state, 'alice', 'flash', 'openrouter', 1, NOW + 60_000);
});

test('settle charges actual once, removes hold and returns prior row', () => {
  const state = makeState();
  const ticket = reserve(state, 'alice', 'flash', 'openrouter', 100, NOW);
  const prior = settle(state, ticket, 25);
  assert.equal(prior.ticket, ticket);
  assert.equal(prior.hold, 100);
  assert.equal(state.users[0].spent, 25);
  assert.equal(state.pending.length, 0);
  throwsStatus(() => settle(state, ticket, 25));
  assert.equal(state.users[0].spent, 25);
});

test('invalid settle cost leaves pending untouched', () => {
  const state = makeState();
  const ticket = reserve(state, 'alice', 'flash', 'openrouter', 100, NOW);
  for (const charged of [-1, 1.5, '10', NaN, Infinity, null, undefined]) {
    throwsStatus(() => settle(state, ticket, charged));
    assert.equal(state.pending.length, 1);
    assert.equal(state.users[0].spent, 0);
    assert.equal(state.paused, false);
  }
  settle(state, ticket, 0);
  assert.equal(state.pending.length, 0);
  assert.equal(state.users[0].spent, 0);
});

test('overrun exceeds hold: debits actual, pauses globally and removes hold', () => {
  const state = makeState();
  const ticket = reserve(state, 'alice', 'flash', 'openrouter', 100, NOW);
  const prior = settle(state, ticket, 500);
  assert.equal(prior.hold, 100);
  assert.equal(state.users[0].spent, 500);
  assert.equal(state.pending.length, 0);
  assert.equal(state.paused, true);
  throwsStatus(() => reserve(state, 'bob', 'flash', 'openrouter', 1, NOW + 1));
});

test('failed reserve does not mutate state or history', () => {
  const state = makeState({ users: [{ id: 'alice', disabled: false, spent: 0, limit: 100 }] });
  throwsStatus(() => reserve(state, 'alice', 'flash', 'openrouter', 101, NOW));
  assert.equal(state.pending.length, 0);
  assert.equal(state.history, undefined);
  throwsStatus(() => reserve(state, 'alice', 'flash', 'openrouter', 0, NOW));
  assert.equal(state.pending.length, 0);
});

test('parallel holds share budget and concurrency accounting', () => {
  const state = makeState({ limit: 1000 });
  const t1 = reserve(state, 'alice', 'flash', 'openrouter', 400, NOW);
  const t2 = reserve(state, 'bob', 'flash', 'openrouter', 400, NOW);
  throwsStatus(() => reserve(state, 'alice', 'flash', 'openrouter', 400, NOW)); // in-flight first
  // settle alice then try again: 400 spent + 400 bob pending = 800, 400 exceeds
  settle(state, t1, 400);
  throwsStatus(() => reserve(state, 'alice', 'flash', 'openrouter', 400, NOW));
  // smaller hold fits total (400 + 400 + 200 = 1000)
  const t3 = reserve(state, 'alice', 'flash', 'openrouter', 200, NOW);
  assert.equal(state.pending.length, 2);
  settle(state, t2, 400);
  settle(state, t3, 200);
  assert.equal(state.users[0].spent, 600);
  assert.equal(state.users[1].spent, 400);
});
