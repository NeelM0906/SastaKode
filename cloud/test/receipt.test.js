import { test } from 'node:test';
import assert from 'node:assert/strict';
import { receipt } from '../lib/receipt.js';

const base = { prompt_tokens: 10, completion_tokens: 5 };

test('receipt normalizes usage and cost string', () => {
  assert.deepEqual(receipt({ ...base, cost: '0.0125' }), {
    cost: 0.0125,
    prompt_tokens: 10,
    completion_tokens: 5,
    prompt_tokens_details: { cached_tokens: 0 },
  });
  assert.deepEqual(receipt({ ...base, cost: 0 }), {
    cost: 0,
    prompt_tokens: 10,
    completion_tokens: 5,
    prompt_tokens_details: { cached_tokens: 0 },
  });
});

test('receipt uses fallback cost only when usage cost is absent', () => {
  const expected = {
    cost: 0.5,
    prompt_tokens: 10,
    completion_tokens: 5,
    prompt_tokens_details: { cached_tokens: 0 },
  };
  assert.deepEqual(receipt(base, '0.5'), expected);
  assert.deepEqual(receipt({ ...base, cost: 0.25 }, 0.5), { ...expected, cost: 0.25 });
  assert.equal(receipt({ ...base, cost: null }, 0.5), null);
  assert.equal(receipt({ ...base, cost: false }, 0.5), null);
  assert.equal(receipt({ ...base, cost: '   ' }, 0.5), null);
  assert.equal(receipt(base), null);
});

test('receipt validates cost values', () => {
  for (const cost of [null, false, true, '', '   ', 'abc', '0x10', '1e2', '-1', -0.01, NaN, Infinity, 100.01, '100.01', [], {}]) {
    assert.equal(receipt({ ...base, cost }), null, `cost ${String(cost)}`);
  }
  assert.equal(receipt({ ...base, cost: 100 }).cost, 100);
  assert.equal(receipt({ ...base, cost: '100.00' }).cost, 100);
  assert.equal(receipt(base, null), null);
  assert.equal(receipt(base, false), null);
  assert.equal(receipt(base, ' '), null);
});

test('receipt validates tokens and rejects empty usage', () => {
  for (const usage of [null, undefined, 'x', [], {}, { prompt_tokens: 10 }, { completion_tokens: 5 }]) {
    assert.equal(receipt(usage, 0.1), null);
  }
  for (const prompt_tokens of [-1, 1.5, '10', NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, null]) {
    assert.equal(receipt({ ...base, prompt_tokens, cost: 0.1 }), null, `prompt ${String(prompt_tokens)}`);
  }
  for (const completion_tokens of [-1, 1.5, '5', NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, null]) {
    assert.equal(receipt({ ...base, completion_tokens, cost: 0.1 }), null, `completion ${String(completion_tokens)}`);
  }
  assert.equal(receipt({ prompt_tokens: 0, completion_tokens: 0, cost: 0 }, 0.1), null);
  assert.equal(receipt({ prompt_tokens: 0, completion_tokens: 1, cost: 0.1 }).completion_tokens, 1);
  assert.equal(receipt({ prompt_tokens: 1, completion_tokens: 0, cost: 0.1 }).prompt_tokens, 1);
});

test('receipt handles cached tokens from details or prompt_cache_hit_tokens', () => {
  assert.equal(
    receipt({ ...base, cost: 0.1, prompt_tokens_details: { cached_tokens: 4 } }).prompt_tokens_details.cached_tokens,
    4,
  );
  assert.equal(
    receipt({ ...base, cost: 0.1, prompt_cache_hit_tokens: 6 }).prompt_tokens_details.cached_tokens,
    6,
  );
  assert.equal(
    receipt({
      ...base,
      cost: 0.1,
      prompt_tokens_details: { cached_tokens: 3 },
      prompt_cache_hit_tokens: 6,
    }).prompt_tokens_details.cached_tokens,
    3,
  );
  assert.equal(
    receipt({
      ...base,
      cost: 0.1,
      prompt_tokens_details: {},
      prompt_cache_hit_tokens: 6,
    }).prompt_tokens_details.cached_tokens,
    6,
  );
});

test('receipt rejects malformed or inconsistent cached tokens', () => {
  for (const cached of [-1, 1.5, '2', NaN, Infinity, null, false, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(receipt({ ...base, cost: 0.1, prompt_tokens_details: { cached_tokens: cached } }), null);
    assert.equal(receipt({ ...base, cost: 0.1, prompt_cache_hit_tokens: cached }), null);
  }
  assert.equal(receipt({ ...base, cost: 0.1, prompt_tokens_details: { cached_tokens: 11 } }), null);
  assert.equal(receipt({ ...base, cost: 0.1, prompt_cache_hit_tokens: 11 }), null);
  assert.equal(receipt({ ...base, cost: 0.1, prompt_tokens_details: null }), null);
});
