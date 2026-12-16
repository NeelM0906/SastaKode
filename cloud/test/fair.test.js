import { test } from 'node:test';
import assert from 'node:assert/strict';
import { take } from '../lib/fair.js';

const DAY = 86400000;
const BASE = Date.UTC(2026, 0, 1, 0, 5, 0);

function denied(fn) {
  assert.throws(fn, (error) => {
    assert.ok(error instanceof Error);
    assert.equal(typeof error.status, 'number');
    assert.equal(error.status, 429);
    return true;
  });
}

test('personal, shared and verified-continuation finish quotas per user', () => {
  const state = {};
  let now = BASE;
  for (let i = 0; i < 70; i++) {
    assert.equal(take(state, 'a1', false, now), 'personal');
    now += 15000;
  }
  for (let i = 0; i < 40; i++) {
    assert.equal(take(state, 'a1', false, now), 'shared');
    now += 15000;
  }
  const before = JSON.stringify(state);
  denied(() => take(state, 'a1', false, now));
  assert.equal(JSON.stringify(state), before);
  for (let i = 0; i < 10; i++) {
    assert.equal(take(state, 'a1', true, now), 'finish');
    now += 15000;
  }
  const after = JSON.stringify(state);
  denied(() => take(state, 'a1', true, now));
  assert.equal(JSON.stringify(state), after);
  assert.deepEqual(state.g, [40, 10]);
});

test('ten fixed seats and global shared and finish pools', () => {
  const state = {};
  const ids = Array.from({ length: 11 }, (_, i) => i.toString(16).padStart(2, '0'));
  let now = BASE;
  const seats = ids.slice(0, 10);
  for (const id of seats) assert.equal(take(state, id, false, now), 'personal');

  const before = JSON.stringify(state);
  denied(() => take(state, ids[10], false, now + 1000));
  assert.equal(JSON.stringify(state), before);

  now += 15000;
  for (const id of seats) {
    for (let i = 0; i < 69; i++) {
      assert.equal(take(state, id, false, now), 'personal');
      now += 15000;
    }
  }
  for (const id of seats) {
    for (let i = 0; i < 20; i++) {
      assert.equal(take(state, id, false, now), 'shared');
      now += 15000;
    }
  }
  denied(() => take(state, seats[0], false, now));
  for (const id of seats) {
    for (let i = 0; i < 10; i++) {
      assert.equal(take(state, id, true, now), 'finish');
      now += 15000;
    }
  }
  assert.deepEqual(state.g, [200, 100]);
  assert.equal(state.s.length, 10);
  const full = JSON.stringify(state);
  denied(() => take(state, seats[0], true, now));
  denied(() => take(state, ids[10], true, now));
  assert.equal(JSON.stringify(state), full);
});

test('strict rolling minute limits per user and globally', () => {
  const state = {};
  const t = BASE;
  for (const offset of [0, 1000, 2000, 3000]) {
    assert.equal(take(state, 'a1', false, t + offset), 'personal');
  }
  const before = JSON.stringify(state);
  denied(() => take(state, 'a1', false, t + 3500));
  assert.equal(JSON.stringify(state), before);
  assert.equal(take(state, 'a1', false, t + 60000), 'personal');
  denied(() => take(state, 'a1', false, t + 60001));

  const pooled = {};
  const users = ['b1', 'b2', 'b3', 'b4', 'b5'];
  for (const id of users) {
    for (let i = 0; i < 4; i++) assert.equal(take(pooled, id, false, BASE), 'personal');
  }
  const snap = JSON.stringify(pooled);
  denied(() => take(pooled, 'b6', false, BASE));
  assert.equal(JSON.stringify(pooled), snap);
  assert.equal(take(pooled, 'b6', false, BASE + 60000), 'personal');
});

test('rolling minute survives UTC midnight while daily quotas reset', () => {
  const midnight = Date.UTC(2026, 0, 2);
  const state = {};
  for (const offset of [-2000, -1500, -1000, -500]) {
    assert.equal(take(state, 'c1', false, midnight + offset), 'personal');
  }
  const before = JSON.stringify(state);
  denied(() => take(state, 'c1', false, midnight + 1000));
  assert.equal(JSON.stringify(state), before);
  assert.equal(take(state, 'c1', false, midnight + 58000), 'personal');
  assert.equal(state.u.c1[0], Math.floor(midnight / DAY));
  assert.equal(state.u.c1[1], 1);
});

test('state is compact JSON and round-trips', () => {
  const state = {};
  assert.equal(take(state, 'd1', false, BASE), 'personal');
  assert.equal(take(state, 'd1', false, BASE + 1000), 'personal');
  const text = JSON.stringify(state);
  assert.ok(text.length < 250);
  const restored = JSON.parse(text);
  assert.equal(take(restored, 'd1', false, BASE + 2000), 'personal');
  assert.equal(take(state, 'd1', false, BASE + 2000), 'personal');
  assert.deepEqual(restored, state);
});
