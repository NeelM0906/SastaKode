// Local preflight. No provider calls, credentials, or user projects.
// Keep this file and all hidden tests outside the agent's working directory.
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { models, vercelModels } from '../../src/provider.js';

const tasks = [
  {
    id: 'money',
    prompt:
      'Fix lineTotal(quantity, unitPrice). Prices are nonnegative decimal strings with at most two decimal places. Return integer cents without losing a cent to floating point. Reject negative or noninteger quantities and malformed prices with TypeError. Keep the API unchanged.',
    files: { 'index.mjs': 'export function lineTotal(q, p) { return Math.floor(q * Number(p) * 100) }' },
    solution: {
      'index.mjs': `export function lineTotal(q,p){
      if(!Number.isSafeInteger(q)||q<0||typeof p!=='string'||!/^\\d+(?:[.]\\d{1,2})?$/.test(p)) throw new TypeError()
      const [w,f='']=p.split('.')
      return q*(100*Number(w)+Number(f.padEnd(2,'0')))
    }`,
    },
    smoke: 'a.equal(m.lineTotal(3,"0.29"),87)',
    held: `for(let i=0;i<1000;i++)a.equal(m.lineTotal(7,(i/100).toFixed(2)),i*7)
      for(const p of ['',' 2','1.000','-2','1.', '13e1',3])a.throws(()=>m.lineTotal(1,p),TypeError)
      for(const q of [-1,0.5,'1']) a.throws(()=>m.lineTotal(q,'0'),TypeError)
      a.equal(m.lineTotal(0,'4.1'),0)`,
  },
  {
    id: 'paging',
    prompt:
      'Repair listAll(fetchPage), which must return item IDs in order. Start with undefined, treat 0 and empty strings as valid cursors, stop on null or undefined. Reject repeating cursors with an error containing "cycle" before fetching a page twice. Propagate errors.',
    files: {
      'index.mjs': `export async function listAll(fetchPage){
      let cursor;const result=[]
      do{const page=await fetchPage(cursor);result.push(...page.ids);cursor=page.next}while(cursor)
      return result
    }`,
    },
    solution: {
      'index.mjs': `export async function listAll(fetchPage){
      let cursor;const result=[],seen=new Set()
      do{
        if(seen.has(cursor))throw Error("cycle")
        seen.add(cursor)
        const page=await fetchPage(cursor);result.push(...page.ids);cursor=page.next
      }while(cursor!=null)
      return result
    }`,
    },
    smoke: 'a.deepEqual(await m.listAll(c=>c===undefined?{ids:[1],next:0}:{ids:[2]}),[1,2])',
    held: `const visited=[]
      const res=await m.listAll(c=>{visited.push(c);return {ids:[c],next:[0,'','last',null][visited.length-1]}})
      a.deepEqual(res,[undefined,0,'','last'])
      let n=0
      await a.rejects(m.listAll(()=>{if(++n>3)throw Error('overfetch');return {ids:[],next:n%2}}),/cycle/i)
      await a.rejects(m.listAll(async()=>{throw Error('outage')}),/outage/)`,
  },
  {
    id: 'migration',
    prompt:
      'Migrate events to schema v2. encode({id, enabled}) must produce JSON with exactly v:2, id and enabled. decode(json) must return {id, enabled} for v2 and old {id, active} events without a version. Default missing flags to true. Reject unsupported versions. Keep index.mjs as a re-export of both modules.',
    files: {
      'index.mjs': "export {encode} from './writer.mjs'; export {decode} from './reader.mjs'",
      'writer.mjs': 'export function encode({id,enabled}){return JSON.stringify({id,active:enabled})}',
      'reader.mjs':
        'export function decode(raw){const {id,active}=JSON.parse(raw);return {id,enabled:active||true}}',
    },
    solution: {
      'writer.mjs': 'export function encode({id,enabled=true}){return JSON.stringify({id,v:2,enabled})}',
      'reader.mjs':
        'export function decode(raw){const e=JSON.parse(raw);if(e.v!==undefined&&e.v!==2)throw Error("version");return {id:e.id,enabled:(e.v===2?e.enabled:e.active)??true}}',
    },
    smoke: 'a.deepEqual(m.decode(m.encode({id:7,enabled:false})),{id:7,enabled:false})',
    held: `const {encode}=await import('./writer.mjs'),{decode}=await import('./reader.mjs')
      for(const enabled of [false,true,undefined]){
        const id='X', v=enabled??true
        a.deepEqual(JSON.parse(encode({id,enabled})),{id,v:2,enabled:v})
        a.deepEqual(decode(JSON.stringify({id,active:enabled})),{id,enabled:v})
        a.deepEqual(decode(JSON.stringify({v:2,id,enabled})),{id,enabled:v})
      }
      for(const v of [1,3,null,'2'])a.throws(()=>m.decode(JSON.stringify({v})))`,
  },
  {
    id: 'coalesce',
    prompt:
      'Implement pending(load). Its returned function should share one in-flight load per key, including falsy keys. Calls for different keys must run independently. After a success or rejection a new call should try again. Turn synchronous loader exceptions into rejected promises. No dependencies.',
    files: { 'index.mjs': 'export function pending(load){return key=>load(key)}' },
    solution: {
      'index.mjs': `export function pending(load){
      const active=new Map()
      return k=>{
        if(!active.has(k))active.set(k,Promise.resolve().then(()=>load(k)).finally(()=>active.delete(k)))
        return active.get(k)
      }
    }`,
    },
    smoke:
      'let count=0;const go=m.pending(async()=>++count);a.deepEqual(await Promise.all([go(0),go(0)]),[1,1])',
    held: `let count=0;const go=m.pending(k=>{count++;if(!k)throw Error("oops");return k})
      const outcomes=await Promise.allSettled([go(''),go(''),go('a'),go('b')])
      a.deepEqual(outcomes.map(o=>o.status),['rejected','rejected','fulfilled','fulfilled'])
      a.equal(count,3);await a.rejects(go(''),/oops/);a.equal(await go('a'),'a');a.equal(count,5)
      let unblock;const gate=new Promise(r=>unblock=r);const run=m.pending(k=>k===1?gate:k)
      const wait=run(1);a.equal(await run(2),2);unblock(9);a.equal(await wait,9)`,
  },
  {
    id: 'csv',
    prompt:
      'Implement parseRow(s) to parse a single CSV record. Support empty fields, trailing commas, quoted commas, escaped double quotes, and newlines inside quotes. Preserve spaces. Reject unterminated quotes, quotes in unquoted fields, bare line breaks and characters after a closing quote except a delimiter. Use no dependencies.',
    files: { 'index.mjs': "export const parseRow=s=>s.split(',')" },
    solution: {
      'index.mjs': `export function parseRow(s){
      let row=[],part='',q=false,end=false
      for(let i=0;i<s.length;i++){
        const c=s[i]
        if(q){
          if(c!=='"')part+=c
          else if(s[i+1]==='"'){part+='"';i++}
          else {q=false;end=true}
        }else if(c===','){row.push(part);part='';end=false}
        else if(end||c==='\\n'||c==='\\r')throw Error('invalid')
        else if(c==='"'){if(part)throw Error('invalid');q=true}
        else part+=c
      }
      if(q)throw Error('invalid')
      return [...row,part]
    }`,
    },
    smoke: `a.deepEqual(m.parseRow('"a,b",c'),['a,b','c'])`,
    held: `for(const parts of [[''],['',' a ','',''],['🍋','a"b','x,y','\\n'],['"','""','"""']]){
        const encoded=parts.map(p=>'"'+p.replaceAll('"','""')+'"').join(',')
        a.deepEqual(m.parseRow(encoded),parts)
      }
      a.deepEqual(m.parseRow(' a ,,'),[' a ','',''])
      for(const bad of ['x"y','"a"z','"x','a\\nb','a\\rb'])a.throws(()=>m.parseRow(bad))`,
  },
  {
    id: 'windows',
    prompt:
      'Fix peak(events, width). Return the largest sum of nonnegative event amounts in any half-open time interval [start,start+width). width is a positive integer. Inputs may be unsorted with duplicate integer timestamps. Empty input returns 0. Do not modify the input. Handle 100,000 events in under two seconds.',
    files: {
      'index.mjs':
        'export const peak=(events,width)=>Math.max(...events.map(e=>events.filter(x=>x.t>=e.t&&x.t<=e.t+width).reduce((s,x)=>s+x.amount,0)))',
    },
    solution: {
      'index.mjs': `export function peak(events,width){
      const xs=events.slice().sort((a,b)=>a.t-b.t)
      let i=0,sum=0,best=0
      for(const e of xs){sum+=e.amount;while(xs[i].t<=e.t-width)sum-=xs[i++].amount;best=Math.max(best,sum)}
      return best
    }`,
    },
    smoke: 'a.equal(m.peak([{t:3,amount:5},{t:0,amount:2}],3),5)',
    held: `a.equal(m.peak([],2),0)
      for(let w=1;w<=17;w++){
        const xs=Object.freeze(Array.from({length:71},(_,i)=>Object.freeze({t:i*7%31-12,amount:i%5})))
        const expected=Math.max(...xs.map(e=>xs.reduce((s,x)=>s+(x.t>=e.t&&x.t<e.t+w?x.amount:0),0)))
        a.equal(m.peak(xs,w),expected)
      }
      const big=Array.from({length:100000},(_,t)=>({t,amount:1}))
      const start=performance.now();a.equal(m.peak(big,10),10);a.ok(performance.now()-start<2000)`,
  },
];

const out = mkdtempSync(join(tmpdir(), 'sasta-pilot-'));
const prefix = "import * as m from './index.mjs';import a from 'node:assert/strict';\n";
function write(dir, files) {
  mkdirSync(dir, { recursive: true });
  for (const [name, body] of Object.entries(files)) writeFileSync(join(dir, name), body + '\n');
}
const fingerprints = {};
for (const task of tasks) {
  const starter = join(out, 'starters', task.id);
  const answer = join(out, 'private', task.id);
  const visible = { ...task.files, 'smoke.mjs': prefix + task.smoke };
  fingerprints[task.id] = createHash('sha256').update(JSON.stringify(visible)).digest('hex');
  write(starter, visible);
  const broken = join(out, 'control', task.id);
  write(broken, { ...visible, 'held.mjs': prefix + task.held });
  write(answer, { ...visible, ...task.solution, 'held.mjs': prefix + task.held });
  for (const [cwd, test, expected] of [
    [starter, 'smoke.mjs', 1],
    [broken, 'held.mjs', 1],
    [answer, 'smoke.mjs', 0],
    [answer, 'held.mjs', 0],
  ]) {
    const r = spawnSync(process.execPath, [test], { cwd, timeout: 5000, encoding: 'utf8', env: {} });
    assert.equal(r.status, expected, task.id + ' ' + test + ' ' + r.stderr);
    if (expected) assert.match(r.stderr, /AssertionError|Error: oops/);
  }
}
const schedule = [];
for (const [i, model] of ['flash', 'qwen4', 'flash1017', 'inkling', 'qwen38'].entries()) {
  for (const [j, task] of tasks.entries())
    for (const [k, provider] of ['OpenRouter', 'Vercel'].entries()) {
      const pair = [model, task.id, provider].join('-');
      const ids = provider === 'OpenRouter' ? models : vercelModels;
      const modelId = model === 'flash1017' ? 'deepseek/deepseek-v4.1-flash-1017' : ids[model];
      const agents = ['sastakode', 'opencode'];
      if ((i + j + k) % 2) agents.reverse();
      for (const agent of agents)
        schedule.push({
          stage: i < 2 ? 'pilot' : i === 2 ? 'anchor' : 'expansion',
          pair,
          agent,
          modelId,
          provider,
          task: task.id,
          starterHash: fingerprints[task.id],
          prompt: task.prompt + ' Run node smoke.mjs. Keep all tests unchanged.',
        });
    }
}
writeFileSync(join(out, 'schedule.json'), JSON.stringify(schedule, null, 2));
assert.equal(new Set(schedule.map((x) => x.pair)).size, 60);
assert.equal(schedule.length, 120);
console.log(
  '6 broken starters verified, 6 reference fixes passed public and held-out checks. No model runs.',
);
console.log('48 initial attempts, 24 Flash 1017 comparisons, 48 expansion attempts.');
console.log(out);
