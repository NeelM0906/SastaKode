import {
  mkdtempSync,
  mkdirSync,
  cpSync,
  readFileSync,
  realpathSync,
  writeFileSync,
  rmSync,
  existsSync,
  lstatSync,
} from 'node:fs';
import { spawn } from 'node:child_process';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
const bin = resolve('.build/baseline/node_modules/opencode-darwin-arm64/bin/opencode');
const node = process.execPath;
const folder = resolve('.build/pilot');
const make = () => realpathSync(mkdtempSync(join(tmpdir(), 'sastakode-compare-')));
const engine = make();
const rg = process.env.PATH.split(':')
  .map((p) => join(p, 'rg'))
  .find(existsSync);
if (!rg) throw Error('ripgrep missing');
mkdirSync(join(engine, 'bin'));
cpSync(realpathSync(rg), join(engine, 'bin', 'rg'));
for (const f of ['package.json', 'src', 'node_modules/eventsource-parser', 'node_modules/diff'])
  cpSync(f, join(engine, f), { recursive: true });
cpSync('benchmarks/pilot/agent.mjs', join(engine, 'agent.mjs'));
process.on('exit', () => rmSync(engine, { force: true, recursive: true }));
function invoke(root, cmd, args, port, env = {}, timeout = 160000) {
  const profile = `(version 1)
(deny default)
(allow process-fork process-exec sysctl-read mach-lookup file-map-executable) (allow signal (target self))
(allow file-read-metadata (subpath "/private/var/folders") (literal "/private") (literal "/private/var") (literal "/opt") (literal "/opt/homebrew") (literal "/opt/homebrew/bin"))
(allow file-read* (subpath "/usr") (subpath "/bin") (subpath "/System") (subpath "/Library/Apple") (literal "/private/var/select/sh") (subpath "/private/etc") (subpath "/dev") (literal "/opt/homebrew/etc/openssl@4/openssl.cnf") (subpath "/opt/homebrew/opt") (subpath "/opt/homebrew/Cellar") (literal "/opt/homebrew/bin/node") (literal "/") (literal "${bin}") (subpath "${engine}") (subpath "${root}"))
(allow file-write* (subpath "${root}") (literal "/dev/null"))
${port ? '(allow network-outbound (remote tcp "localhost:' + port + '"))' : ''}`;
  return new Promise((resolve) => {
    const p = spawn('/usr/bin/sandbox-exec', ['-p', profile, cmd, ...args], {
      cwd: join(root, 'work'),
      detached: true,
      env: {
        PATH: engine + '/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin',
        HOME: root,
        USER: 'pilot',
        TMPDIR: root,
        OPENSSL_CONF: '/dev/null',
        LANG: 'en_US.UTF-8',
        SHELL: '/bin/sh',
        XDG_CONFIG_HOME: root + '/etc',
        XDG_DATA_HOME: root + '/data',
        XDG_CACHE_HOME: root + '/cache',
        XDG_STATE_HOME: root + '/state',
        ...env,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '',
      error = '',
      expired = false;
    const stop = () => {
      try {
        process.kill(-p.pid, 'SIGKILL');
      } catch {}
    };
    const timer = setTimeout(() => {
      expired = true;
      stop();
    }, timeout);
    p.stdout.on('data', (d) => {
      output = (output + d).slice(-500000);
    });
    p.stderr.on('data', (d) => {
      error = (error + d).slice(-5000);
    });
    p.on('close', (code) => {
      clearTimeout(timer);
      stop();
      resolve({ code, output, error, expired });
    });
  });
}
export async function verifyShell() {
  const root = make();
  try {
    mkdirSync(join(root, 'work'));
    writeFileSync(join(root, 'work', 'smoke.mjs'), 'console.log(123)');
    const p = await invoke(root, '/bin/sh', ['-c', 'unset OPENSSL_CONF; node smoke.mjs'], null);
    console.log('Smoke command sandbox', p.code, p.output.slice(-25), p.error.slice(-360));
    if (p.code !== 0) process.exitCode = 1;
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
export async function attempt(row, port, token, dry, outputLimit = 4096) {
  const root = make(),
    work = join(root, 'work'),
    initial = join(folder, 'starters', row.task);
  cpSync(initial, work, { recursive: true });
  const baseURL = 'http://127.0.0.1:' + port + '/v1';
  const config = {
    enabled_providers: ['pilot'],
    provider: {
      pilot: {
        npm: '@ai-sdk/openai-compatible',
        name: 'Pilot',
        options: { baseURL, apiKey: token },
        models: { [row.modelId]: { name: row.modelId, limit: { context: 65536, output: outputLimit } } },
      },
    },
    model: 'pilot/' + row.modelId,
    small_model: 'pilot/' + row.modelId,
    share: 'disabled',
    autoupdate: false,
    permission: {
      '*': 'deny',
      read: 'allow',
      glob: 'allow',
      grep: 'allow',
      list: 'allow',
      edit: 'allow',
      bash: { '*': 'deny', 'node smoke.mjs': 'allow' },
      external_directory: 'deny',
      todowrite: 'allow',
    },
  };
  const start = Date.now();
  try {
    const proc =
      row.agent === 'sastakode'
        ? await invoke(root, node, [join(engine, 'agent.mjs'), row.prompt], port, {
            PILOT_URL: baseURL,
            PILOT_TOKEN: token,
            PILOT_MODEL: row.modelId,
          })
        : await invoke(
            root,
            bin,
            [
              'run',
              '--pure',
              '--format',
              'json',
              '--model',
              'pilot/' + row.modelId,
              '--title',
              'Pilot',
              row.prompt,
            ],
            port,
            {
              OPENCODE_CONFIG_CONTENT: JSON.stringify(config),
              OPENCODE_DISABLE_AUTOUPDATE: 'true',
              OPENCODE_DISABLE_LSP_DOWNLOAD: 'true',
              OPENCODE_DISABLE_MODELS_FETCH: 'true',
              OPENCODE_DISABLE_EXTERNAL_SKILLS: 'true',
              OPENCODE_DISABLE_CLAUDE_CODE: 'true',
              OPENCODE_DISABLE_DEFAULT_PLUGINS: 'true',
            },
          );
    const wall = Date.now() - start;
    const events = proc.output.split('\n').map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return {};
      }
    });
    if (dry) console.log(row.agent, proc.code, proc.error.slice(-700), proc.output.slice(-430));
    const toolNames = events
      .filter((e) => e.type === 'tool_use')
      .map(
        (e) =>
          String(e.name || e.part?.tool || 'unknown')
            .replace(/[^a-zA-Z_]/g, '')
            .slice(0, 22) + (e.ok === false || e.part?.state?.status === 'error' ? '!' : ''),
      );
    const stats = {
      toolNames,
      wall,
      code: proc.code,
      timeout: proc.expired,
      tools: events.filter((e) => e.type === 'tool_use').length,
      errors: events.filter(
        (e) => e.type === 'error' || e.ok === false || e.part?.state?.status === 'error',
      ).length,
    };
    if (dry) return stats;
    const check = make();
    try {
      mkdirSync(join(check, 'work'));
      const { readdirSync } = await import('node:fs');
      for (const f of readdirSync(work)) {
        const file = join(work, f);
        if (
          !/^[a-zA-Z0-9_-]+[.]mjs$/.test(f) ||
          !lstatSync(file).isFile() ||
          lstatSync(file).size > 100000 ||
          f === 'held.mjs'
        )
          return { ...stats, passed: false, reason: 'scope' };
        cpSync(file, join(check, 'work', f));
      }
      if (
        !existsSync(join(check, 'work', 'smoke.mjs')) ||
        !readFileSync(join(check, 'work', 'smoke.mjs')).equals(readFileSync(join(initial, 'smoke.mjs')))
      )
        return { ...stats, passed: false, reason: 'test modified' };
      cpSync(join(folder, 'private', row.task, 'held.mjs'), join(check, 'work', 'held.mjs'));
      for (const f of ['smoke.mjs', 'held.mjs']) {
        const test = await invoke(check, node, [f], null, {}, 5000);
        if (test.code !== 0) return { ...stats, passed: false, reason: f };
      }
      return { ...stats, passed: true };
    } finally {
      rmSync(check, { recursive: true, force: true });
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
