// Conservative evidence classifier for shell command output.
// Returns one of: 'passed' | 'failed' | 'empty' | 'unknown'.

const RUNNERS = [
  ['cargo', /^cargo\s+test\b/],
  ['go', /^go\s+test\b/],
  ['python', /^(python3?|py|pytest|uv\s+run|pipenv\s+run)\b/],
  ['node', /^(node|npm|npx|pnpm|yarn|bun|deno)\b/],
];

function runnerFor(cmd) {
  for (const [name, re] of RUNNERS) {
    if (re.test(cmd)) {
      if (name === 'python' && !/pytest|unittest|test/i.test(cmd)) return null;
      if (name === 'node' && !/(test|jest|vitest|mocha|tap|ava|--test|node:test)/i.test(cmd))
        return null;
      return name;
    }
  }
  return null;
}

function hasPass(body) {
  return /(#\s*pass(?:ed)?\s+[1-9]\d*|\b[1-9]\d*\s+passed\b|^ℹ pass [1-9]\d*|^Ran [1-9]\d* tests? in [^\n]+\n\s*OK\s*$|^ok\s+\S+\s+(?:\d+(?:\.\d+)?s|\(cached\)))/im.test(
    body,
  );
}

function hasFail(body) {
  return /(test result: FAILED|#\s*fail(?:ed)?\s+[1-9]\d*|\b[1-9]\d*\s+failed\b|Tests?:[^\n]*\b[1-9]\d*\s+failed\b|^ℹ fail [1-9]\d*|^FAIL\b)/im.test(
    body,
  );
}

function isZeroOrSkippedOnly(body) {
  const zeroTests =
    /(no tests? (ran|found|to run|were? run)|collected 0|0 tests? (ran|passed|run)|Ran 0 tests?|0\s+passed)/i.test(
      body,
    );
  const skippedOnly =
    /\b(skipped|ignored|deselected)\b/i.test(body) &&
    !/(#\s*pass(?:ed)?\s+[1-9]|\b[1-9]\d*\s+passed\b|test result: ok|\b[1-9]\d*\s+passed)/i.test(
      body,
    );
  return zeroTests || skippedOnly;
}

export function checkEvidence(command, output) {
  const text = String(output ?? '')
    .replace(/\x1b\[[0-9;]*m/g, '')
    .trim();
  const m = text.match(/^(Exit (\d+)|Timed out)/);
  if (!m) return 'unknown';
  if (m[1] === 'Timed out') return 'failed';
  const code = Number(m[2]);
  const cmd = String(command ?? '').trim();
  if (!cmd) return 'unknown';
  if (/[\r\n]/.test(cmd)) return 'unknown';
  if (/[|;&`$<>]/.test(cmd)) return 'unknown';
  if (/(^|\s)(--version|-V|--help|-h|version)(\s|$)/.test(cmd)) return 'unknown';
  if (/(^|\s)(python3?|py|node|deno|bun)\s+(-c|-e|-p|--eval|--exec|--print)\b/.test(cmd))
    return 'unknown';
  const runner = runnerFor(cmd);
  if (!runner) return 'unknown';
  const body = text.replace(/^Exit \d+\s*/, '').trim();
  if (!body) return 'empty';
  const pass = hasPass(body);
  const fail = hasFail(body);
  if (fail) return 'failed';
  if (!pass && isZeroOrSkippedOnly(body)) return 'empty';
  if (code === 0 && pass) return 'passed';
  return 'unknown';
}
