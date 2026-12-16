import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createProof, callbackCode } from '../src/pkce.js';

const CALLBACK = 'http://127.0.0.1:43210/callback';

function assertInvalid(fn, inputs = []) {
  assert.throws(fn, (error) => {
    assert.ok(error instanceof Error);
    assert.equal(error.message, 'Invalid OAuth callback');
    for (const input of inputs) {
      assert.ok(!error.message.includes(input), `error echoed input: ${input}`);
    }
    return true;
  });
}

describe('createProof', () => {
  test('returns base64url verifier, challenge, and state with sufficient entropy', () => {
    const proof = createProof();
    assert.equal(Object.keys(proof).sort().join(','), 'challenge,state,verifier');
    assert.match(proof.verifier, /^[A-Za-z0-9_-]{43}$/);
    assert.match(proof.state, /^[A-Za-z0-9_-]{43}$/);
    assert.match(proof.challenge, /^[A-Za-z0-9_-]{43}$/);
  });

  test('computes the RFC 7636 S256 challenge from the verifier', () => {
    const { verifier, challenge } = createProof();
    const expected = createHash('sha256').update(verifier).digest('base64url');
    assert.equal(challenge, expected);
    assert.ok(!challenge.includes('='));
  });

  test('generates fresh verifier and state values', () => {
    const first = createProof();
    const second = createProof();
    assert.notEqual(first.verifier, second.verifier);
    assert.notEqual(first.state, second.state);
  });
});

describe('callbackCode', () => {
  test('returns code for a matching callback', () => {
    const url = `${CALLBACK}?code=abc123&state=state-value`;
    assert.equal(callbackCode(url, CALLBACK, 'state-value'), 'abc123');
  });

  test('accepts query parameters in any order', () => {
    const url = `${CALLBACK}?state=state-value&code=abc123`;
    assert.equal(callbackCode(url, CALLBACK, 'state-value'), 'abc123');
  });

  test('rejects non-absolute and non-loopback URLs', () => {
    assertInvalid(() => callbackCode('/callback?code=CODE_7f3a&state=STATE_7f3a', CALLBACK, 'STATE_7f3a'), ['CODE_7f3a', 'STATE_7f3a']);
    assertInvalid(() => callbackCode('https://127.0.0.1:43210/callback?code=CODE_7f3a&state=STATE_7f3a', CALLBACK, 'STATE_7f3a'), ['CODE_7f3a', 'STATE_7f3a']);
    assertInvalid(() => callbackCode('http://localhost:43210/callback?code=CODE_7f3a&state=STATE_7f3a', CALLBACK, 'STATE_7f3a'), ['localhost', 'CODE_7f3a', 'STATE_7f3a']);
    assertInvalid(() => callbackCode('http://[::1]:43210/callback?code=CODE_7f3a&state=STATE_7f3a', CALLBACK, 'STATE_7f3a'), ['[::1]', 'CODE_7f3a', 'STATE_7f3a']);
    assertInvalid(() => callbackCode('http://10.0.0.1:43210/callback?code=CODE_7f3a&state=STATE_7f3a', CALLBACK, 'STATE_7f3a'), ['10.0.0.1', 'CODE_7f3a', 'STATE_7f3a']);
    assertInvalid(() => callbackCode('http://127.0.0.1/callback?code=CODE_7f3a&state=STATE_7f3a', CALLBACK, 'STATE_7f3a'), ['CODE_7f3a', 'STATE_7f3a']);
  });

  test('requires exact callback origin and path', () => {
    assertInvalid(() => callbackCode('http://127.0.0.1:43211/callback?code=CODE_7f3a&state=STATE_7f3a', CALLBACK, 'STATE_7f3a'), ['43211', 'CODE_7f3a', 'STATE_7f3a']);
    assertInvalid(() => callbackCode('http://127.0.0.1:43210/other?code=CODE_7f3a&state=STATE_7f3a', CALLBACK, 'STATE_7f3a'), ['other', 'CODE_7f3a', 'STATE_7f3a']);
    assertInvalid(() => callbackCode('http://127.0.0.1:43210/callback/?code=CODE_7f3a&state=STATE_7f3a', CALLBACK, 'STATE_7f3a'), ['CODE_7f3a', 'STATE_7f3a']);
    assertInvalid(() => callbackCode('http://127.0.0.1:43210/callback/extra?code=CODE_7f3a&state=STATE_7f3a', CALLBACK, 'STATE_7f3a'), ['extra', 'CODE_7f3a', 'STATE_7f3a']);
    assertInvalid(() => callbackCode(`${CALLBACK}?code=CODE_7f3a&state=STATE_7f3a`, 'http://127.0.0.1:43210/other', 'STATE_7f3a'), ['CODE_7f3a', 'STATE_7f3a']);
  });

  test('rejects invalid ports', () => {
    assertInvalid(() => callbackCode('http://127.0.0.1:0/callback?code=CODE_7f3a&state=STATE_7f3a', CALLBACK, 'STATE_7f3a'), ['CODE_7f3a', 'STATE_7f3a']);
    assertInvalid(() => callbackCode('http://127.0.0.1:65536/callback?code=CODE_7f3a&state=STATE_7f3a', CALLBACK, 'STATE_7f3a'), ['65536', 'CODE_7f3a', 'STATE_7f3a']);
  });

  test('rejects credentials and fragments without echoing them', () => {
    assertInvalid(
      () => callbackCode('http://user-secret:pass-secret@127.0.0.1:43210/callback?code=CODE_7f3a&state=STATE_7f3a', CALLBACK, 'STATE_7f3a'),
      ['user-secret', 'pass-secret', 'CODE_7f3a', 'STATE_7f3a'],
    );
    assertInvalid(
      () => callbackCode(`${CALLBACK}?code=CODE_7f3a&state=STATE_7f3a#fragment-secret`, CALLBACK, 'STATE_7f3a'),
      ['CODE_7f3a', 'fragment-secret', 'STATE_7f3a'],
    );
    assertInvalid(() => callbackCode(`${CALLBACK}?code=CODE_7f3a&state=STATE_7f3a`, `${CALLBACK}#hash-secret`, 'STATE_7f3a'), ['hash-secret', 'CODE_7f3a', 'STATE_7f3a']);
  });

  test('rejects duplicate parameters', () => {
    assertInvalid(() => callbackCode(`${CALLBACK}?code=CODE_7f3a&code=CODE_9b2c&state=STATE_7f3a`, CALLBACK, 'STATE_7f3a'), ['CODE_7f3a', 'CODE_9b2c', 'STATE_7f3a']);
    assertInvalid(() => callbackCode(`${CALLBACK}?code=CODE_7f3a&state=STATE_7f3a&state=STATE_9b2c`, CALLBACK, 'STATE_7f3a'), ['CODE_7f3a', 'STATE_7f3a', 'STATE_9b2c']);
    assertInvalid(() => callbackCode(`${CALLBACK}?code=CODE_7f3a&state=STATE_7f3a&extra=EXTRA_7f3a&extra=EXTRA_9b2c`, CALLBACK, 'STATE_7f3a'), ['CODE_7f3a', 'STATE_7f3a', 'EXTRA_7f3a', 'EXTRA_9b2c']);
  });

  test('requires exactly one nonempty code and a matching state', () => {
    const url = `${CALLBACK}?code=CODE_7f3a&state=STATE_7f3a`;
    assertInvalid(() => callbackCode(`${CALLBACK}?state=STATE_7f3a`, CALLBACK, 'STATE_7f3a'), ['STATE_7f3a']);
    assertInvalid(() => callbackCode(`${CALLBACK}?code=CODE_7f3a`, CALLBACK, 'STATE_7f3a'), ['CODE_7f3a']);
    assertInvalid(() => callbackCode(`${CALLBACK}?code=&state=STATE_7f3a`, CALLBACK, 'STATE_7f3a'), ['STATE_7f3a']);
    assertInvalid(() => callbackCode(`${CALLBACK}?code=CODE_7f3a&state=`, CALLBACK, 'STATE_7f3a'), ['CODE_7f3a']);
    assertInvalid(() => callbackCode(url, CALLBACK, 'WRONG_STATE_7f3a'), ['CODE_7f3a', 'WRONG_STATE_7f3a', 'STATE_7f3a']);
    assertInvalid(() => callbackCode(url, CALLBACK, ''), ['CODE_7f3a', 'STATE_7f3a']);
    assertInvalid(() => callbackCode(url, CALLBACK, 123), ['CODE_7f3a', 'STATE_7f3a']);
  });

  test('rejects non-string inputs with a generic error', () => {
    assertInvalid(() => callbackCode(undefined, CALLBACK, 'STATE_7f3a'));
    assertInvalid(() => callbackCode(`${CALLBACK}?code=CODE_7f3a&state=STATE_7f3a`, null, 'STATE_7f3a'));
    assertInvalid(() => callbackCode(`${CALLBACK}?code=CODE_7f3a&state=STATE_7f3a`, CALLBACK, undefined));
  });
});
