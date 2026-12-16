import test from 'node:test';
import assert from 'node:assert/strict';
import { pilot, pilotRequest } from '../src/pilot.js';

const token = 'a'.repeat(64);
const reply = (data, status = 200) => async () => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => data,
});

test('pilot exposes the fixed base URL', () => {
  assert.equal(pilot, 'https://sastakode-pilot.vercel.app/v1');
});

test('redeem posts the invite and validates the token', async () => {
  let seen;
  const result = await pilotRequest('redeem', 'invite-123', async (url, options) => {
    seen = { url, options };
    return reply({ token, id: 'acct-1' })();
  });
  assert.deepEqual(result, { token, id: 'acct-1' });
  assert.equal(seen.url, `${pilot}/redeem`);
  assert.equal(seen.options.method, 'POST');
  assert.equal(seen.options.redirect, 'error');
  assert.ok(seen.options.signal instanceof AbortSignal);
  assert.equal(seen.options.headers['content-type'], 'application/json');
  assert.deepEqual(JSON.parse(seen.options.body), { invite: 'invite-123' });
});

test('redeem rejects malformed tokens and extra fields without echoing input', async () => {
  const bad = ['A'.repeat(64), 'a'.repeat(63), 'g'.repeat(64), 'a'.repeat(65)];
  for (const value of bad) {
    await assert.rejects(
      pilotRequest('redeem', 'secret-invite', async () => reply({ token: value, id: 'acct-1' })()),
      (error) => {
        assert.match(error.message, /invalid token/i);
        assert.ok(!error.message.includes('secret-invite'));
        assert.ok(!error.message.includes(value));
        return true;
      },
    );
  }
  await assert.rejects(
    pilotRequest('redeem', 'secret-invite', async () => reply({ token, id: 'acct-1', extra: true })()),
    /invalid token/i,
  );
});

test('usage sends bearer token and accepts the exact shape', async () => {
  let seen;
  const data = { id: 'acct-1', spent: 4, held: 1, limit: 60, end: 1700000000000, paused: false };
  const result = await pilotRequest('usage', token, async (url, options) => {
    seen = { url, options };
    return reply(data)();
  });
  const status = { id: data.id, end: data.end, paused: data.paused };
  assert.deepEqual(result, status);
  assert.deepEqual(await pilotRequest('usage', token, reply(status)), status);
  assert.equal(seen.url, `${pilot}/usage`);
  assert.equal(seen.options.method, 'GET');
  assert.equal(seen.options.redirect, 'error');
  assert.equal(seen.options.headers.authorization, `Bearer ${token}`);
  assert.equal(seen.options.body, undefined);
});

test('usage rejects extra fields and invalid amounts', async () => {
  const base = { id: 'acct-1', spent: 0, held: 0, limit: 60, end: 0, paused: true };
  const cases = [
    { ...base, extra: 1 },
    { ...base, spent: -1 },
    { ...base, held: 1.5 },
    { ...base, limit: Number.MAX_SAFE_INTEGER + 1 },
    { ...base, end: NaN },
    { ...base, paused: 'no' },
    { ...base, id: '' },
  ];
  for (const data of cases) {
    await assert.rejects(
      pilotRequest('usage', token, async () => reply(data)()),
      /invalid usage/i,
    );
  }
  const missing = { ...base };
  delete missing.paused;
  await assert.rejects(pilotRequest('usage', token, async () => reply(missing)()), /invalid usage/i);
});

test('feedback sends bearer token and restricted rating', async () => {
  for (const rating of ['helpful', 'partial', 'missed']) {
    let seen;
    const result = await pilotRequest('feedback', { token, rating }, async (url, options) => {
      seen = { url, options };
      return reply({ ok: true })();
    });
    assert.deepEqual(result, { ok: true });
    assert.equal(seen.url, `${pilot}/feedback`);
    assert.equal(seen.options.method, 'POST');
    assert.equal(seen.options.redirect, 'error');
    assert.equal(seen.options.headers.authorization, `Bearer ${token}`);
    assert.deepEqual(JSON.parse(seen.options.body), { rating });
  }
  await assert.rejects(
    pilotRequest('feedback', { token, rating: 'great' }, async () => reply({ ok: true })()),
    /helpful, partial or missed/i,
  );
  await assert.rejects(
    pilotRequest('feedback', { token: 'secret-token', rating: 'other' }, async () => reply({})()),
    (error) => !error.message.includes('secret-token'),
  );
});

test('network and status errors do not leak credentials or remote messages', async () => {
  const secret = 'credential-should-not-leak';
  await assert.rejects(
    pilotRequest('usage', secret, async () => ({ ok: false, status: 401, json: async () => ({ message: 'remote detail' }) })),
    (error) => {
      assert.match(error.message, /status 401/);
      assert.ok(!error.message.includes(secret));
      assert.ok(!error.message.includes('remote detail'));
      return true;
    },
  );
  await assert.rejects(
    pilotRequest('usage', secret, async () => {
      throw Error(`boom ${secret}`);
    }),
    (error) => {
      assert.equal(error.message, 'Pilot request failed.');
      assert.ok(!error.message.includes(secret));
      return true;
    },
  );
  await assert.rejects(
    pilotRequest('usage', secret, async () => {
      throw Object.assign(Error(secret), { name: 'TimeoutError' });
    }),
    (error) => {
      assert.equal(error.message, 'Pilot request timed out.');
      assert.ok(!error.message.includes(secret));
      return true;
    },
  );
});

test('invalid action and missing values fail before fetching', async () => {
  let called = false;
  const fetcher = async () => {
    called = true;
    return reply({})();
  };
  await assert.rejects(pilotRequest('other', 'x', fetcher), /unknown pilot action/i);
  await assert.rejects(pilotRequest('redeem', '', fetcher), /invite/i);
  await assert.rejects(pilotRequest('usage', '', fetcher), /token/i);
  assert.equal(called, false);
});
