import { createHash, randomBytes } from 'node:crypto';

const CALLBACK_PATTERN = /^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})\/callback$/;
const URL_PATTERN = /^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})\/callback(?:\?([^#]*))?$/;
const CONTROL_PATTERN = /[\u0000-\u001f\u007f]/;

function invalid() {
  throw new Error('Invalid OAuth callback');
}

function validPort(port) {
  const value = Number(port);
  return value >= 1 && value <= 65535;
}

export function createProof() {
  const verifier = randomBytes(32).toString('base64url');
  const state = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier, 'ascii').digest('base64url');
  return { verifier, challenge, state };
}

export function callbackCode(url, callback, state) {
  if (
    typeof url !== 'string' ||
    typeof callback !== 'string' ||
    typeof state !== 'string' ||
    state.length === 0 ||
    CONTROL_PATTERN.test(url) ||
    CONTROL_PATTERN.test(callback) ||
    CONTROL_PATTERN.test(state)
  ) {
    invalid();
  }

  const expected = CALLBACK_PATTERN.exec(callback);
  const actual = URL_PATTERN.exec(url);
  if (!expected || !actual) invalid();
  if (!validPort(expected[1]) || !validPort(actual[1])) invalid();
  if (expected[1] !== actual[1]) invalid();

  const params = new URLSearchParams(actual[2] ?? '');
  const seen = new Set();
  let code;
  let receivedState;

  for (const [key, value] of params) {
    if (seen.has(key)) invalid();
    seen.add(key);
    if (key === 'code') code = value;
    if (key === 'state') receivedState = value;
  }

  if (typeof code !== 'string' || code.length === 0) invalid();
  if (typeof receivedState !== 'string' || receivedState.length === 0) invalid();
  if (receivedState !== state) invalid();

  return code;
}
