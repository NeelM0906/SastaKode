import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { compactDiagnostics } from '../src/diagnostics.js';

describe('compactDiagnostics', () => {
  test('returns short text unchanged', () => {
    const text = 'Exit 0\nAll tests passed.\n';
    assert.equal(compactDiagnostics(text), text);
  });

  test('returns text at exactly 5000 chars unchanged', () => {
    const text = 'Exit 1\n' + 'x'.repeat(4993);
    assert.equal(text.length, 5000);
    assert.equal(compactDiagnostics(text), text);
  });

  test('compacts large output and keeps it under 5000 chars', () => {
    // Build a large shell output with a traceback in the middle.
    const filler = 'INFO: step passed\n';
    const top = Array(200).fill(filler).join('');
    const traceback = [
      'Traceback (most recent call last):',
      '  File "test_x.py", line 42, in test_add',
      '    assert 1 + 1 == 3',
      'AssertionError: 2 != 3',
      '',
    ].join('\n');
    const bottom = Array(200).fill(filler).join('');
    const summary = '1 failed, 99 passed\n';

    const text = 'Exit 1\n' + top + traceback + bottom + summary;
    assert.ok(text.length > 5000, 'test fixture must exceed limit');

    const result = compactDiagnostics(text);
    assert.ok(result.length < 5000, `result length ${result.length} >= 5000`);
    assert.ok(result.startsWith('Exit 1\n'), 'must preserve status line');
    assert.ok(result.includes('AssertionError'), 'must include the assertion');
    assert.ok(result.includes('1 failed'), 'must include the final summary');
    assert.ok(result.includes('omitted'), 'must mark omissions');
  });

  test('preserves order of diagnostics', () => {
    const top = Array(1500).fill('A\n').join('');
    const mid = Array(1500).fill('B\n').join('');
    const err = 'Error: something broke\n';
    const summary = '2 failed\n';
    const text = 'Exit 1\n' + top + mid + err + summary;
    assert.ok(text.length > 5000);

    const result = compactDiagnostics(text);
    const errIdx = result.indexOf('Error: something broke');
    const sumIdx = result.indexOf('2 failed');
    assert.ok(errIdx > -1);
    assert.ok(sumIdx > -1);
    assert.ok(errIdx < sumIdx, 'error must come before summary in output');
  });

  test('marks omissions explicitly', () => {
    const lines = Array(500).fill('data line\n').join('');
    const text = 'Exit 1\n' + lines;
    assert.ok(text.length > 5000);

    const result = compactDiagnostics(text);
    assert.ok(result.length < 5000);
    assert.match(result, /omitted/, 'must contain an explicit omission marker');
  });

  test('does not duplicate lines', () => {
    // Construct output where the relevant window overlaps with the summary.
    const err = 'FAILED: test_x\n';
    const summary = '1 failed, 0 passed\n';
    const pad = 'line\n'.repeat(1200);
    const text = 'Exit 1\n' + pad + err + summary;
    assert.ok(text.length > 5000);

    const result = compactDiagnostics(text);
    const lines = result.split('\n');
    // Count occurrences of the error line – should appear at most once.
    const occurrences = lines.filter((l) => l === 'FAILED: test_x').length;
    assert.ok(occurrences === 1, `error line duplicated ${occurrences} times`);
  });

  test('handles "Timed out" prefix', () => {
    const pad = 'waiting...\n'.repeat(600);
    const text = 'Timed out\n' + pad;
    assert.ok(text.length > 5000);

    const result = compactDiagnostics(text);
    assert.ok(result.length < 5000);
    assert.ok(result.startsWith('Timed out'), 'must preserve Timed out status');
  });

  test('handles output with no clear error pattern', () => {
    const pad = Array(600).fill('verbose log line\n').join('');
    const text = 'Exit 0\n' + pad;
    assert.ok(text.length > 5000);

    const result = compactDiagnostics(text);
    assert.ok(result.length < 5000);
    assert.ok(result.startsWith('Exit 0\n'));
  });

  test('preserves the exact first line', () => {
    const pad = 'x\n'.repeat(600);
    const text = 'Exit 127\n' + pad;
    const result = compactDiagnostics(text);
    assert.equal(result.split('\n')[0], 'Exit 127');
  });

  test('very large output stays well under limit', () => {
    const pad = Array(5000).fill('some output line\n').join('');
    const text = 'Exit 1\n' + pad + 'AssertionError: big failure\n' + pad + '3 failed\n';
    assert.ok(text.length > 50000);

    const result = compactDiagnostics(text);
    assert.ok(result.length < 5000, `got ${result.length}`);
    assert.ok(result.includes('AssertionError'));
    assert.ok(result.includes('3 failed'));
  });
});
