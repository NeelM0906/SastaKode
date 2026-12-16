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
const folder = resolve('.build/repos');
const make = () => realpathSync(mkdtempSync(join(tmpdir(), 'sastakode-compare-')));
const baseline=make();
const engine = make();
const rg = process.env.PATH.split(':')
  .map((p) => join(p, 'rg'))
  .find(existsSync);
if (!rg) throw Error('ripgrep missing');
mkdirSync(join(engine, 'bin'));
cpSync(realpathSync(rg), join(engine, 'bin', 'rg'));
for (const f of ['package.json', 'src', 'node_modules/eventsource-parser', 'node_modules/diff'])
  cpSync(f, join(engine, f), { recursive: true });
cpSync('benchmarks/repos/agent.mjs', join(engine, 'agent.mjs'));
cpSync(engine,baseline,{recursive:true,filter:x=>x!==join(engine,'src')});
cpSync(join(folder,'control'),join(baseline,'src'),{recursive:true});
process.on('exit',()=>{for(const d of [baseline,engine])rmSync(d,{force:true,recursive:true})});
export function invoke(root, cmd, args, port, env = {}, timeout = 300000) {
  const profile = `(version 1)
(deny default)
(allow process-fork process-exec sysctl-read mach-lookup file-map-executable) (allow signal (target self))
(allow file-read-metadata (subpath "/private/var/folders") (literal "/private") (literal "/private/var") (literal "/opt") (literal "/opt/homebrew") (literal "/opt/homebrew/bin"))
(allow file-read* (subpath "/usr") (subpath "/bin") (subpath "/System") (subpath "/Library/Apple") (literal "/private/var/select/sh") (subpath "/private/etc") (subpath "/dev") (literal "/opt/homebrew/etc/openssl@4/openssl.cnf") (subpath "/opt/homebrew/opt") (subpath "/opt/homebrew/Cellar") (literal "/opt/homebrew/bin/node") (literal "/") (literal "${bin}") (subpath "${engine}") (subpath "${baseline}") (subpath "${root}"))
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
        models: { [row.modelId]: { name: row.modelId, limit: { context: 1048576, output: outputLimit } } },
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
    const prompts=JSON.parse(readFileSync('.build/repos/prompts.json'));
    const turns=[];
    let sessionID;
    for(const [i,prompt] of prompts.entries()){
    row.prompt=prompt;
    const turnStart=Date.now();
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
              ...(sessionID?['--session',sessionID]:['--title','Review']),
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
    sessionID=events.find(e=>e.sessionID)?.sessionID??sessionID;
    const answer=events.filter(e=>e.type==='text').map(e=>e.part?.text??'').join('').trim();
    const tools=events.filter(e=>e.type==='tool_use').length;
    turns.push({turn:i+1,ms:Date.now()-turnStart,tools,answer:answer.slice(0,420),code:proc.code});
    if(proc.code!==0||(row.agent==='opencode'&&!sessionID)||(!answer&&!tools)){
     if(dry)console.log(proc.error.slice(-300),proc.output.slice(-300));
     return {turns,code:proc.code,passed:false,reason:'incomplete',wall};
    }
    }
    const stats={turns,wall:Date.now()-start,code:0,tools:turns.reduce((n,t)=>n+t.tools,0)};
    if(dry)return stats;
    row.allowed=['release.cjs'];
    const check = make();
    try {
      mkdirSync(join(check, 'work'));
      const { readdirSync } = await import('node:fs');
      cpSync(initial,join(check,'work'),{recursive:true});
      const walk=(base,dir='')=>readdirSync(join(base,dir),{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(base,join(dir,e.name)):[join(dir,e.name)]);
      const changed=[];
      const before=walk(initial);
      const after=walk(work);
      for(const f of new Set([...before,...after])){
        const file=join(work,f);
        if(!after.includes(f)||!lstatSync(file).isFile()||lstatSync(file).nlink!==1)return {...stats,passed:false,reason:'scope'};
        if(before.includes(f)&&readFileSync(file).equals(readFileSync(join(initial,f))))continue;
        if(lstatSync(file).size>200000||!row.allowed.some(pattern=>pattern===f||pattern.endsWith('/*.js')&&f.startsWith(pattern.slice(0,-4))&&/^[a-zA-Z0-9_-]+\.js$/.test(f.slice(pattern.length-4))))return {...stats,passed:false,reason:'scope'};
        changed.push(f);
        cpSync(file,join(check,'work',f));
      }
      stats.changed=changed;
      cpSync(join(folder,'private',row.task,'held.mjs'),join(check,'work','held.mjs'));
      for(const f of ['held.mjs','smoke.mjs']){
        const test=await invoke(check,node,[f],null,{},8000);
        if(test.code!==0||(f==='held.mjs'&&!test.output.includes('CHECKS_COMPLETED')))return {...stats,passed:false,reason:f};
      }
      return {...stats,passed:true};
    }finally{rmSync(check,{force:true,recursive:true})}
  }finally{rmSync(root,{force:true,recursive:true})}
}
