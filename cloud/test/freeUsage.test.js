import test from 'node:test';
import assert from 'node:assert/strict';
import { quota } from '../lib/freeUsage.js';

function payload(overrides = {}) {
  return {
    data: {
      label: 'private-key-label',
      limit: 999,
      usage: 12,
      free_model_daily_requests: { used: 3, limit: 50, remaining: 47, ...overrides },
    },
  };
}

const INVALID = 'Invalid free model usage response';

test('extracts the three quota numbers and nothing else', () => {
  const result = quota(payload());
  assert.deepEqual(result, { used: 3, limit: 50, remaining: 47 });
  assert.deepEqual(Object.keys(result).sort(), ['limit', 'remaining', 'used']);
});

test('accepts exhausted quota', () => {
  assert.deepEqual(quota(payload({ used: 50, limit: 50, remaining: 0 })), {
    used: 50,
    limit: 50,
    remaining: 0,
  });
});

test('accepts boundary safe integers', () => {
  const max = Number.MAX_SAFE_INTEGER;
  assert.deepEqual(
    quota(payload({ used: max - 1, limit: max, remaining: 1 })),
    { used: max - 1, limit: max, remaining: 1 },
  );
});

test('rejects missing containers and fields with a generic error', () => {
  const cases = [
    undefined,
    null,
    42,
    'secret-account-label',
    [],
    {},
    { data: null },
    { data: [] },
    { data: {} },
    { data: { free_model_daily_requests: null } },
    { data: { free_model_daily_requests: [] } },
    { data: { free_model_daily_requests: { used: 1, limit: 2 } } },
    { data: { free_model_daily_requests: { used: 1, remaining: 1 } } },
    { data: { free_model_daily_requests: { limit: 2, remaining: 1 } } },
  ];
  for (const input of cases) {
    assert.throws(() => quota(input), { message: INVALID });
  }
});

test('rejects non-safe, negative and non-integer numbers', () => {
  const bad = [
    -1,
    1.5,
    NaN,
    Infinity,
    -Infinity,
    Number.MAX_SAFE_INTEGER + 1,
    '3',
    true,
    null,
    undefined,
  ];
  for (const value of bad) {
    for (const key of ['used', 'limit', 'remaining']) {
      assert.throws(() => quota(payload({ [key]: value })), { message: INVALID });
    }
  }
});

test('rejects limit 0 and inconsistent totals', () => {
  const zero = { data: { free_model_daily_requests: { used: 0, limit: 0, remaining: 0 } } };
  assert.throws(() => quota(zero), { message: INVALID });

  assert.throws(() => quota(payload({ used: 4, remaining: 47 })), { message: INVALID });
  assert.throws(() => quota(payload({ used: 3, remaining: 46 })), { message: INVALID });
  assert.throws(() => quota(payload({ used: 51, remaining: 0 })), { message: INVALID });
  assert.throws(() => quota(payload({ used: 50, remaining: 1 })), { message: INVALID });
});

test('generic errors do not leak keys or account metadata', () => {
  const privateInput = {
    data: {
      api_key: 'sk-or-v1-supersecret',
      label: 'private-account@example.com',
      free_model_daily_requests: { used: 1, limit: 2, remaining: 'secret-token-value' },
    },
  };
  try {
    quota(privateInput);
    assert.fail('expected quota to throw');
  } catch (error) {
    assert.equal(error.message, INVALID);
    for (const leaked of ['sk-or-v1-supersecret', 'private-account@example.com', 'secret-token-value']) {
      assert.equal(String(error.stack).includes(leaked), false);
    }
  }
});
