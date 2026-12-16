import { test } from 'node:test';
import assert from 'node:assert/strict';
import { outcome, totals } from '../lib/outcomes.js';

const EVENTS = ['helpful', 'partial', 'missed', 'completed', 'interrupted', 'retried', 'kept', 'reverted'];

test('counts each of the eight fixed events', () => {
  const user = {};
  let now = 1000;
  for (const event of EVENTS) {
    assert.equal(outcome(user, event, now), 1);
    now += 1000;
  }
  assert.deepEqual(user.outcomes, Object.fromEntries(EVENTS.map((event) => [event, 1])));
});

test('rejects unknown or non-string events with status 400', () => {
  const user = {};
  for (const bad of ['unknown', '', 'HELPFUL', null, undefined, 1, {}, []]) {
    assert.throws(() => outcome(user, bad, 1000), (error) => error.status === 400);
  }
  assert.deepEqual(user, {});
});

test('rate limits to 20 events per minute with status 429', () => {
  const user = {};
  for (let i = 0; i < 20; i++) outcome(user, 'helpful', 1000 + i);
  assert.throws(() => outcome(user, 'helpful', 1020), (error) => error.status === 429);
  assert.equal(user.outcomes.helpful, 20);
  // After the window slides, events are accepted again.
  assert.equal(outcome(user, 'helpful', 62_000), 21);
});

test('eventTimes stays bounded to the recent window', () => {
  const user = {};
  outcome(user, 'kept', 1000);
  outcome(user, 'kept', 70_000);
  assert.equal(user.eventTimes.length, 1);
  assert.equal(user.eventTimes[0], 70_000);
});

test('totals aggregates all fixed event counts across users', () => {
  const a = {};
  const b = {};
  outcome(a, 'helpful', 1000);
  outcome(a, 'missed', 2000);
  outcome(b, 'helpful', 1000);
  outcome(b, 'reverted', 2000);
  const result = totals([a, b, null, {}]);
  assert.deepEqual(result, {
    helpful: 2,
    partial: 0,
    missed: 1,
    completed: 0,
    interrupted: 0,
    retried: 0,
    kept: 0,
    reverted: 1,
  });
  assert.deepEqual(totals([]), Object.fromEntries(EVENTS.map((event) => [event, 0])));
});
