import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {models,vercelModels} from '../../src/provider.js';
const stage=process.argv[2],prompts=JSON.parse(readFileSync('benchmarks/founding/'+stage+'-requests.json'));
const jobs=Object.entries(prompts).map(([name,{prompt,alias='inkling',source='engine',provider='OpenRouter'}])=>({agent:'sastakode',modelId:(provider==='Vercel'?vercelModels:models)[alias],provider,stage,task:source,alias,repo:'local/sastakode',pair:stage+'-'+name,repeat:1,prompt:prompt+' Work offline on the local Sastakode source. Do not change existing tests, dependencies or settings. Use short edits. Avoid long analysis. No git commit.'}));
writeFileSync('.build/founding/'+stage+'.json',JSON.stringify(jobs));
writeFileSync('benchmarks/founding/'+stage+'.json',JSON.stringify(jobs.map(({prompt,...r})=>({...r,promptSha256:createHash('sha256').update(prompt).digest('hex')})),null,2));
