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
import { execFile, spawn } from 'node:child_process';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import {promisify} from 'node:util';
import {createHash} from 'node:crypto';
const exec=promisify(execFile);
const bin = resolve('.build/baseline/node_modules/opencode-darwin-arm64/bin/opencode');
const node = process.execPath;
const folder = resolve('.build/real');
const make = () => realpathSync(mkdtempSync(join(tmpdir(), 'sastakode-compare-')));
const baseline=make();
const engine = make();
const rust = realpathSync(process.env.HOME+'/.rustup/toolchains/stable-aarch64-apple-darwin');
const runtime = join(folder,'runtime');
const rg = process.env.PATH.split(':')
  .map((p) => join(p, 'rg'))
  .find(existsSync);
if (!rg) throw Error('ripgrep missing');
mkdirSync(join(engine, 'bin'));
cpSync(join(folder,'aux/node_modules/@oven/bun-darwin-aarch64/bin/bun'),join(engine,'bin','bun'));
writeFileSync(join(engine,'bin','git'), '#!/bin/sh\nexport GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null\nexec /Applications/Xcode.app/Contents/Developer/usr/bin/git "$@"\n',{mode:0o755});
writeFileSync(join(engine,'bin','npm'), '#!/bin/sh\nexec /opt/homebrew/bin/node /opt/homebrew/lib/node_modules/npm/bin/npm-cli.js "$@"\n',{mode:0o755});
cpSync(realpathSync(rg), join(engine, 'bin', 'rg'));
for (const f of ['package.json', 'node_modules/eventsource-parser', 'node_modules/diff'])
  cpSync(f, join(engine, f), { recursive: true });
cpSync(join(folder,'candidate'),join(engine,'src'),{recursive:true});
cpSync('benchmarks/real/agent.mjs', join(engine, 'agent.mjs'));
cpSync(engine,baseline,{recursive:true,filter:x=>x!==join(engine,'src')});
cpSync(join(folder,'control'),join(baseline,'src'),{recursive:true});
process.on('exit',()=>{for(const d of [baseline,engine])rmSync(d,{force:true,recursive:true})});
export function invoke(root, cmd, args, port, env = {}, timeout = 300000) {
  const profile = `(version 1)
(deny default)
(allow process-fork process-exec sysctl-read mach-lookup file-map-executable) (allow signal (target self))
(allow file-read* (subpath "/opt/homebrew/lib/node_modules/npm") (literal "/opt/homebrew/lib") (literal "/opt/homebrew/lib/node_modules") (subpath "/Applications/Xcode.app/Contents/Developer/usr") (subpath "/Applications/Xcode.app/Contents/SharedFrameworks"))
(allow file-read-metadata (subpath "${folder}/deps") ${runtime.split('/').map((s,i,a)=>'(literal "'+(a.slice(0,i+1).join('/') || '/')+'")').join(' ')} (subpath "/private/var/folders") (literal "/private") (literal "/private/var") (literal "/opt") (literal "/opt/homebrew") (literal "/opt/homebrew/bin"))
(allow file-read* (subpath "/usr") (subpath "/bin") (subpath "/System") (subpath "/Library/Apple") (literal "/private/var/select/sh") (subpath "/private/etc") (subpath "/dev") (literal "/opt/homebrew/etc/openssl@4/openssl.cnf") (subpath "/opt/homebrew/opt") (subpath "/opt/homebrew/Cellar") (literal "/opt/homebrew/bin/node") (literal "/") (literal "${bin}") (subpath "${engine}") (subpath "${baseline}") (subpath "${runtime}") (subpath "${folder}/deps/node-v22.16.0-darwin-arm64") (subpath "${folder}/deps/sentry-product-trial-banner/node_modules") (subpath "${folder}/deps/sentry-uptime-detector/node_modules") (subpath "${rust}") (subpath "${root}"))
(allow file-write* (subpath "${root}") (literal "/dev/null"))
${port ? '(allow network-outbound (remote tcp "localhost:' + port + '"))' : ''}`;
  return new Promise((resolve) => {
    const p = spawn('/usr/bin/sandbox-exec', ['-p', profile, cmd, ...args], {
      cwd: join(root, 'work'),
      detached: true,
      env: {
        PATH: engine + '/bin:'+runtime+'/bin:'+rust+'/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin',
        HOME: root,
        USER: 'pilot',
        TMPDIR: root,
        OPENSSL_CONF: '/dev/null',
        CARGO_NET_OFFLINE:'true', DD_TRACE_ENABLED:'false', PYTHONDONTWRITEBYTECODE:'1',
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
export async function attempt(row, port, token, dry, outputLimit = 4096) {
  const root = make(),
    work = join(root, 'work'),
    initial = join(folder, 'sources', row.task);
  await exec('/bin/cp',['-cR',initial,work]);
  if(row.task.startsWith('sentry-'))(await import('node:fs')).symlinkSync(join(folder,'deps',row.task,'node_modules'),join(work,'node_modules'));
  const baseURL = 'http://127.0.0.1:' + port + '/v1';
  const config = {
    enabled_providers: ['pilot'],
    provider: {
      pilot: {
        npm: '@ai-sdk/openai-compatible',
        name: 'Pilot',
        options: { baseURL, apiKey: token },
        models: { [row.modelId]: { name: row.modelId, limit: { context: 262144, output: outputLimit } } },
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
      bash: 'allow',
      external_directory: 'deny',
      todowrite: 'allow',
    },
  };
  const start = Date.now();
  try {
    const proc =
      row.agent !== 'opencode'
        ? await invoke(root, node, [join(row.agent==='control'?baseline:engine, 'agent.mjs'), row.prompt], port, {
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
    if(row.task.startsWith('sentry-')){
      const link=join(work,'node_modules');
      if(existsSync(link)&&lstatSync(link).isSymbolicLink())(await import('node:fs')).unlinkSync(link);
    }
    const filename=row.pair+'-'+row.agent+'.diff';
    const path=join(folder,'diffs',filename);
    const {stdout}=await exec('/opt/homebrew/bin/python3',['benchmarks/real/diff.py',work,initial,path],{timeout:120000});
    const patch = readFileSync(path);
    return {...stats,files:Number(stdout.trim()),filename,sha:createHash('sha256').update(patch).digest('hex'),bytes:patch.length};
  }finally{await import('node:fs/promises').then(fs=>fs.rm(root,{recursive:true,force:true,maxRetries:3}))}
}
