import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { activate, deactivate, token } from '../src/account.js';
import { leaks } from '../dev/leaks.mjs';

const SUPPLIER = /openrouter|vercel|provider|https?:/i;
async function home(t) {
  const path = await mkdtemp(join(tmpdir(), 'sasta-account-'));
  const before = process.env.SASTAKODE_HOME;
  process.env.SASTAKODE_HOME = path;
  t.after(async () => {
    if (before === undefined) delete process.env.SASTAKODE_HOME;
    else process.env.SASTAKODE_HOME = before;
    await rm(path, { recursive: true, force: true });
  });
  return path;
}

test('an invitation activates once and its token is private to the user', async (t) => {
  const path = await home(t);
  const secret = 'c'.repeat(64);
  const redeem = async (url, options) => {
    assert.match(url, /\/v1\/redeem$/);
    assert.deepEqual(JSON.parse(options.body), { invite: 'd'.repeat(64) });
    return Response.json({ id: 'member', token: secret });
  };
  await assert.rejects(activate('short', assert.fail), /64-character/);
  await assert.rejects(activate('d'.repeat(64), async () => Response.json({}, { status: 409 })), /already used/);
  assert.equal(await token(), undefined);
  await activate(' ' + 'd'.repeat(64) + '\n', redeem);
  assert.equal(await token(), secret);
  assert.equal((await stat(join(path, 'account.json'))).mode & 0o777, 0o600);
  assert.ok(!(await readFile(join(path, 'account.json'), 'utf8')).includes('dddd'));
  await assert.rejects(activate('e'.repeat(64), assert.fail), /Already activated/);
  await deactivate();
  assert.equal(await token(), undefined);
});

test('the released CLI ignores supplier settings and never names one', async (t) => {
  const path = await home(t);
  const run = (...args) =>
    spawnSync(process.execPath, ['src/cli.js', ...args], {
      encoding: 'utf8',
      env: {
        SASTAKODE_HOME: path,
        OPENROUTER_API_KEY: 'unused',
        AI_GATEWAY_API_KEY: 'unused',
        SASTAKODE_BASE_URL: 'http://127.0.0.1:9/v1',
        SASTAKODE_API_KEY: 'unused',
      },
    });
  for (const args of [[], ['--help'], ['models'], ['status'], ['Fix this'], ['demo']]) {
    const { stdout, stderr } = run(...args);
    assert.doesNotMatch(stdout + stderr, SUPPLIER, args.join(' '));
  }
  assert.match(run('Fix this').stderr, /sastakode login/);
  assert.equal(run('--provider', 'vercel', 'models').status, 1);
  assert.match(run('gateway', 'serve').stderr, /sastakode login/);
});

test('no supplier name or address ships', async (t) => {
  assert.deepEqual(leaks(), []);
  const path = await home(t);
  const { writeFile } = await import('node:fs/promises');
  const file = join(path, 'a.js');
  for (const bad of ['https://openrouter.ai/api/v1', 'https://ai-gateway.vercel.sh', 'qwen/qwen4-35b-a3b', 'Connect a model provider', 'https://evil-sastakode.vercel.app.example'])
    await writeFile(file, bad).then(() => assert.equal(leaks([file]).length, 1, bad));
  await writeFile(file, "const pilot = 'https://sastakode-pilot.vercel.app/v1'; // DeepSeek V4.1 Flash");
  assert.deepEqual(leaks([file]), []);
});
