import {models,vercelModels} from '../../src/provider.js';
import {readFileSync,writeFileSync,mkdirSync,cpSync,lstatSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const root='.build/repos';
const hash=x=>createHash('sha256').update(x).digest('hex');
for (const line of readFileSync('benchmarks/repos/archives.sha256','utf8').trim().split('\n')){
 const [digest,file]=line.split(/\s+/);
 assert.equal(hash(readFileSync(join(root,file))),digest);
}
const head=`import a from 'node:assert/strict';import {readFileSync} from 'node:fs';import {createRequire} from 'node:module';const require=createRequire(import.meta.url);\n`;
const start={ms:"const ms=require('./index.js');",'node-semver':"const s=require('./index.js');",'commander.js':"const {Command,Option}=require('./index.js');",underscore:"import * as u from './modules/index.js';import _ from './modules/index-default.js';"};
const tasks=[];
function add(id,repo,kind,prompt,allowed,smoke,hidden,mutations=[],patches=[]){
 const dir=join(root,'starters',id);
 assert(!existsSync(dir),'use a clean staging directory');
 mkdirSync(dir,{recursive:true});
 cpSync(join(root,repo),dir,{recursive:true,filter:path=>!lstatSync(path).isSymbolicLink()});
 for(const [file,before,after] of mutations){
 const f=join(dir,file),text=readFileSync(f,'utf8');assert.ok(text.includes(before));writeFileSync(f,text.replace(before,after));
 }
 const prelude=head+start[repo]+'\n';
 const privateDir=join(root,'private',id);mkdirSync(privateDir,{recursive:true});
 writeFileSync(join(dir,'smoke.mjs'),prelude+smoke+'\n');
 writeFileSync(join(privateDir,'held.mjs'),prelude+hidden+"\nconsole.log('CHECKS_COMPLETED');\n");
 const gold=join(root,'reference',id);cpSync(dir,gold,{recursive:true});
 for(const [file,before,after] of [...mutations.map(([f,b,a])=>[f,a,b]),...patches]){
 const f=join(gold,file);
 if(before===null){assert(!existsSync(f));writeFileSync(f,after)}
 else {const text=readFileSync(f,'utf8');assert.ok(text.includes(before));writeFileSync(f,text.replace(before,after))}
 }
 tasks.push({id,repo,kind,allowed,prompt:prompt+' Only change production files matching '+allowed.join(', ')+'. Run node smoke.mjs to check your work. That is the only permitted shell command. Use your built-in file tools otherwise. No dependencies or test changes.'});
}
add('duration','ms','dev','Support case-insensitive fortnight, fortnights and fn in the duration parser (14 days). Preserve negative and fractional values and all existing formatting.',['index.js'],
"a.equal(ms('2fn'),2419200000)",
"a.equal(ms('-0.5 Fortnights'),-604800000);a.equal(ms('1fortnight'),1209600000);a.equal(ms('4fnx'),undefined);a.equal(ms(1209600000),'14d');a.equal(ms('3w'),1814400000)",[],
[['index.js','|weeks?|w|','|weeks?|w|fortnights?|fn|'],['index.js',"case 'weeks':","case 'fortnight': case 'fortnights': case 'fn': return n*2*w; case 'weeks':"]]);
add('format','ms','dev','Fix rounding of negative durations in both the short and long formatters. At exact half units round away from zero. Keep existing units and pluralization and do not change parsing.',['index.js'],
"a.equal(ms(-1500),'-2s')",
"for(const [n,unit,word] of [[1000,'s','seconds'],[60000,'m','minutes'],[3600000,'h','hours'],[86400000,'d','days']]){a.equal(ms(n*-2.5),'-3'+unit);a.equal(ms(n*-1.5,{long:true}),'-2 '+word);a.equal(ms(n*1.5),'2'+unit)} a.equal(ms(-1200),'-1s');a.equal(ms('-1.5s'),-1500)",[],
['s','m','h','d','n'].map(k=>['index.js','Math.round(ms / '+k+')','(Math.sign(ms)*Math.round(Math.abs(ms) / '+k+'))']));
const sv='node-semver',cm='commander.js',un='underscore';
add('sort',sv,'regression','Restore sort and rsort ordering of build metadata when ordinary precedence ties. Preserve in-place sorting, numeric build order, loose versions, prereleases, and the public compare API which ignores builds.',['functions/*.js','classes/*.js'],
"a.equal(s.sort(['1.2.3+9','1.2.3+2'])[0],'1.2.3+2')",
`const expected=['1.0.0-alpha','1.0.0','1.0.0+2','1.0.0+10','1.0.0+beta','2.0.0'];const xs=expected.slice().reverse();a.equal(s.sort(xs),xs);a.deepEqual(xs,expected);a.equal(s.rsort(xs),xs);a.deepEqual(xs,expected.slice().reverse());a.equal(s.compare('1.0.0+1','1.0.0+2'),0);a.equal(s.compareBuild('1.0.0+2','1.0.0+10'),-1);a.deepEqual(s.sort(['v02.0.0','v01.0.0'],true),['v01.0.0','v02.0.0'])`,
['sort','rsort'].map(n=>['functions/'+n+'.js',"require('./compare-build')","require('./compare')"]));
add('satisfying',sv,'feature','Add satisfying(versions, range, options) in a new ranges/satisfying.js and export it at the package root. Return a new array of all matching original entries in original order, keeping duplicates and SemVer object identity. Skip invalid versions. Invalid ranges yield an empty array. Honor existing range options.',['ranges/satisfying.js','index.js'],
"a.deepEqual(s.satisfying(['2.3.4','1.2.3'],'1.x'),['1.2.3'])",
`const f=require('./ranges/satisfying.js'),v=new s.SemVer('1.2.4'),xs=Object.freeze([v,'1.2.3','oops','1.2.3','1.3.0-a','2.0.0']);a.equal(f,s.satisfying);a.deepEqual(f(xs,'^1.2.0'),[v,'1.2.3','1.2.3']);a.equal(f(xs,'1.x')[0],v);a.deepEqual(f(xs,'not a range'),[]);a.deepEqual(f(xs,'*',{includePrerelease:true}),xs.filter(x=>x!=='oops'));a.deepEqual(f(['01.2.3'],'1.x',{loose:true}),['01.2.3']);a.equal(s.maxSatisfying(['2.0.0','1.0.0'],'*'),'2.0.0')`,[],
[['ranges/satisfying.js',null,"const Range=require('../classes/range');module.exports=(xs,r,o)=>{let range;try{range=new Range(r,o)}catch{return []}return xs.filter(x=>range.test(x))}"],['index.js','module.exports = {',"module.exports = { satisfying:require('./ranges/satisfying'),"]]);
add('coerce',sv,'regression','Repair coerce with rtl and includePrerelease enabled together. It drops prerelease and build metadata. Preserve correct rightmost matching with overlapping components, ordinary left-to-right coercion and default no-prerelease behavior.',['functions/*.js','internal/*.js'],
"a.equal(s.coerce('1.2.3.4-rc',{rtl:true,includePrerelease:true}).version,'2.3.4-rc')",
`for(let n=0;n<5;n++){const x=s.coerce('v9.0.0 and 4.5.6.7-beta.2+nightly.3',{rtl:true,includePrerelease:true});a.equal(x.version,'5.6.7-beta.2');a.deepEqual(x.build,['nightly','3']);a.equal(s.coerce('1.2.3.4',{rtl:true}).version,'2.3.4');a.equal(s.coerce('1.2.3.4').version,'1.2.3');a.equal(s.coerce('3.2.1-rc').version,'3.2.1');a.equal(s.coerce('none',{rtl:true}),null)}`,
[['functions/coerce.js','options.includePrerelease ? re[t.COERCERTLFULL] : re[t.COERCERTL]','re[t.COERCERTL]']]);
const cmdSetup="const root=new Command(), mid=root.command('mid'), leaf=mid.command('leaf');";
add('globals',cm,'regression','Fix nested command option inheritance. For duplicate keys the outermost defined global wins, for both optsWithGlobals and getOptionValueSourceWithGlobals. Keep local accessors local. Preserve independent keys, falsy values, and parent state.',['lib/*.js'],
cmdSetup+"root.setOptionValueWithSource('color','red','env');leaf.setOptionValueWithSource('color','blue','cli');a.equal(leaf.optsWithGlobals().color,'red')",
cmdSetup+`for(const value of [false,0,'']){root.setOptionValueWithSource('x',value,'env');mid.setOptionValueWithSource('x',true,'config');leaf.setOptionValueWithSource('x',1,'cli');leaf.setOptionValueWithSource('z',2,'cli');mid.setOptionValueWithSource('y',3,'cli');a.deepEqual(leaf.optsWithGlobals(),{x:value,y:3,z:2});a.equal(leaf.getOptionValueSourceWithGlobals('x'),'env');a.equal(leaf.getOptionValueSourceWithGlobals('unknown'),undefined);a.equal(leaf.getOptionValueSource('x'),'cli');a.deepEqual(root.opts(),{x:value});a.equal(mid.opts().x,true)}`,
[['lib/command.js','this._getCommandAndAncestors().reduce(','this._getCommandAndAncestors().reverse().reduce('],['lib/command.js','this._getCommandAndAncestors().forEach((cmd) => {','this._getCommandAndAncestors().reverse().forEach((cmd) => {']]);
add('key',cm,'feature','Add the fluent Option.attributeKey(key) method to set an explicit nonempty string attribute name, preserving it verbatim. Reject nonstrings and empty strings with TypeError. The override should apply to defaults, parsing and value sources, without changing flag matching, name() or existing camel-casing for other options. Include its TypeScript declaration in the Option class.',['lib/option.js','typings/index.d.ts'],
"const opt=new Option('--my-flag').attributeKey('other');a.equal(opt.attributeName(),'other')",
`const opt=new Option('-f, --foo-bar <value>');a.equal(opt.attributeKey('my.key'),opt);a.equal(opt.name(),'foo-bar');a.equal(opt.is('--foo-bar'),true);const c=new Command().addOption(opt.default('blue'));a.deepEqual(c.opts(),{'my.key':'blue'});c.parse(['-f','red'],{from:'user'});a.equal(c.getOptionValueSource('my.key'),'cli');a.deepEqual(c.opts(),{'my.key':'red'});a.equal(new Option('--no-edit-now').attributeName(),'editNow');for(const k of [null,0,{},''])a.throws(()=>opt.attributeKey(k),TypeError);a.match(readFileSync('typings/index.d.ts','utf8').split('class Option {')[1].split('\\n}')[0],/attributeKey\\s*\\(\\s*\\w+\\s*:\\s*string\\s*\\)\\s*:\\s*this/)`,[],
[['lib/option.js','attributeName() {',"attributeKey(k){if(!k||typeof k!=='string')throw new TypeError();this._key=k;return this} attributeName() { if(this._key)return this._key;"],['typings/index.d.ts','attributeName(): string;','attributeKey(key: string): this; attributeName(): string;']]);
add('find',un,'regression','Fix the array predicate index helpers in the ES module sources. They skip the boundary element in the search direction. Both forward and reverse lookup must work for singleton, empty, array-like and normal inputs and retain context and iteratee shorthand.',['modules/*.js'],
"a.equal(u.findIndex([4],x=>x===4),0)",
`a.equal(u.findLastIndex([5],Boolean),0);a.equal(u.findIndex([]),-1);a.equal(u.findLastIndex([0,2,2],Boolean),2);a.equal(u.findIndex([{x:1}],'x'),0);a.equal(u.findLastIndex({0:10,1:2,length:2},x=>x===2),1);a.equal(u.findIndex([7,5],function(x){return x===this.n},{n:7}),0);a.equal(u.findIndex([1],x=>false),-1)`,
[['modules/_createPredicateIndexFinder.js','dir > 0 ? 0 : length - 1','dir > 0 ? 1 : length - 2']]);
add('compact',un,'feature','Implement compactMap(collection, iteratee, context) in modules/compactMap.js and expose it as a named ES module export and through the default wrapper and chain. Follow built-in iteratee shorthand and context semantics for arrays and objects. Retain falsy mapped values except null and undefined. Invoke once per item with value, key, collection.',['modules/*.js'],
"a.deepEqual(u.compactMap([1,2],x=>x===1?0:null),[0])",
`const {default:f}=await import('./modules/compactMap.js');a.equal(f,u.compactMap);const xs=Object.freeze([{x:0},{x:false},{x:''},{x:null},{}]);a.deepEqual(f(xs,'x'),[0,false,'']);a.deepEqual(f(null),[]);const obj={a:1,b:3};let count=0;a.deepEqual(f(obj,function(x,k,o){count++;a.equal(o,obj);return k+(x+this.d)},{d:1}),['a2','b4']);a.equal(count,2);a.deepEqual(_.chain([1,null,2]).compactMap().value(),[1,2]);a.deepEqual(u.compact([0,1]),[1]);a.ok(Number.isNaN(f([NaN])[0]))`,[],
[['modules/compactMap.js',null,"import map from './map.js';export default function compactMap(o,f,c){return map(o,f,c).filter(v=>v!=null)}"],['modules/index.js','// Named Exports',"export {default as compactMap} from './compactMap.js';\n// Named Exports"]]);
add('chunk',un,'feature','Add chunkBy(collection, iteratee, context) in modules/chunkBy.js with a public named export. Return arrays of consecutive items whose computed keys are equal (SameValueZero, including NaN). Preserve order, support objects and arrays, property shorthand and callback context, return [] for empty input, and leave chunk and groupBy behavior intact.',['modules/*.js'],
"a.deepEqual(u.chunkBy([1,1,2,1]),[[1,1],[2],[1]])",
`const {default:f}=await import('./modules/chunkBy.js');a.equal(f,u.chunkBy);a.deepEqual(f([NaN,NaN,1,NaN]),[[NaN,NaN],[1],[NaN]]);a.deepEqual(f([]),[]);a.deepEqual(f(null),[]);const a1={},b={};a.deepEqual(f([a1,a1,b]),[[a1,a1],[b]]);const xs=[{a:1},{a:1},{a:2}];a.deepEqual(f(xs,'a'),[xs.slice(0,2),xs.slice(2)]);a.deepEqual(f({a:1,b:3,c:2},function(x){return x%this.n},{n:2}),[[1,3],[2]]);a.deepEqual(u.chunk([1,2],1),[[1],[2]])`,[],
[['modules/chunkBy.js',null,"import each from './each.js';import cb from './_cb.js';export default function chunkBy(o,f,c){let k,r=[];f=cb(f,c);each(o,(x,i)=>{let v=f(x,i,o);if(!r.length||(v!==k && (v===v||k===k)))r.push([]);r[r.length-1].push(x);k=v});return r}"],['modules/index.js','// Named Exports',"export {default as chunkBy} from './chunkBy.js';\n// Named Exports"]]);
writeFileSync(join(root,'tasks.json'),JSON.stringify(tasks,null,2));
