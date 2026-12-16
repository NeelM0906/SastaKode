import test from 'node:test';
import assert from 'node:assert/strict';
import { checkEvidence } from '../src/checks.js';

test('node test runner pass', () => {
  const out = 'Exit 0\n# pass 3\n# fail 0\n';
  assert.equal(checkEvidence('node --test', out), 'passed');
});

test('node test runner fail', () => {
  const out = 'Exit 1\n# pass 1\n# fail 2\nnot ok 2\n';
  assert.equal(checkEvidence('npm test', out), 'failed');
});

test('pytest pass', () => {
  assert.equal(checkEvidence('python -m pytest tests/', 'Exit 0\n5 passed in 0.2s\n'), 'passed');
});

test('pytest failed', () => {
  assert.equal(checkEvidence('pytest', 'Exit 1\n2 passed, 1 failed in 0.3s\n'), 'failed');
});

test('cargo test result', () => {
  assert.equal(
    checkEvidence('cargo test', 'Exit 0\ntest result: ok. 4 passed; 0 failed\n'),
    'passed',
  );
  assert.equal(
    checkEvidence('cargo test', 'Exit 101\ntest result: FAILED. 1 passed; 1 failed\n'),
    'failed',
  );
});

test('go test result', () => {
  assert.equal(checkEvidence('go test ./...', 'Exit 0\nok  	github.com/x\t0.5s\n'), 'passed');
  assert.equal(checkEvidence('go test ./...', 'Exit 1\nFAIL\tgo test failed\n'), 'failed');
});

test('timed out is failed', () => {
  assert.equal(checkEvidence('cargo test', 'Timed out\n'), 'failed');
});

test('skipped-only and zero-test suites are empty', () => {
  assert.equal(checkEvidence('pytest', 'Exit 0\n3 skipped\n'), 'empty');
  assert.equal(checkEvidence('go test ./...', 'Exit 0\nno tests to run\n'), 'empty');
});

test('empty body', () => {
  assert.equal(checkEvidence('pytest', 'Exit 0'), 'empty');
});

test('no prefix or unrecognized command is unknown', () => {
  assert.equal(checkEvidence('cargo test', 'ok 4 passed'), 'unknown');
  assert.equal(checkEvidence('echo hello', 'Exit 0\nhello'), 'unknown');
  assert.equal(checkEvidence('grep foo bar', 'Exit 0\nhello foo\n'), 'unknown');
});

test('version commands are unknown', () => {
  assert.equal(checkEvidence('node --version', 'Exit 0\nv22.13.0\n'), 'unknown');
});

test('piped commands are unknown', () => {
  assert.equal(checkEvidence('pytest | grep passed', 'Exit 0\n1 passed\n'), 'unknown');
});

test('failure without test evidence is unknown', () => {
  assert.equal(checkEvidence('cargo test', 'Exit 1\nsomething odd\n'), 'unknown');
});
