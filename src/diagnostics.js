/**
 * Compact large shell-check output for model-facing use.
 * Keeps the status line, first 500 chars, a window around the first
 * diagnostic (with nearby/traceback text), and the last 1300 chars.
 * All gaps are marked with [omitted]; output stays strictly under 5000.
 */

const LIMIT = 5000;
const HEAD = 500;
const TAIL = 1300;
const BEFORE = 300;
const AFTER = 600;
const RELEVANT = /Error|Exception|Traceback|FAILED|FAIL|AssertionError|panic|Segmentation/i;

export function compactDiagnostics(text) {
  if (text.length <= LIMIT) return text;
  const m = text.match(/^(Exit \d+|Timed out)[^\n]*/);
  let header = m ? m[0] : '';
  if (header.length > 1000) header = header.slice(0, 1000);
  const body = m ? text.slice(m[0].length).replace(/^\n/, '') : text;

  const ranges = [[0, HEAD]];
  const diag = body.search(RELEVANT);
  if (diag >= 0) ranges.push([Math.max(0, diag - BEFORE), Math.min(body.length, diag + AFTER)]);
  ranges.push([Math.max(0, body.length - TAIL), body.length]);
  ranges.sort((a, b) => a[0] - b[0]);

  const merged = [];
  for (const [s, e] of ranges) {
    const last = merged[merged.length - 1];
    if (!last || s > last[1]) merged.push([s, e]);
    else last[1] = Math.max(last[1], e);
  }

  const parts = header ? [header] : [];
  let cursor = 0;
  for (const [s, e] of merged) {
    if (s > cursor) parts.push('... [omitted] ...');
    parts.push(body.slice(s, e));
    cursor = e;
  }
  if (cursor < body.length) parts.push('... [omitted] ...');
  return parts.join('\n');
}
