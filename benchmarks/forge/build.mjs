import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {vercelModels} from '../../src/provider.js';
const rows=JSON.parse(readFileSync('.build/forge/self.json')).map(row=>({...row,pair:row.pair.replace('self','build'),stage:'build',provider:'Vercel',modelId:vercelModels.qwen38,alias:'qwen38',prompt:row.prompt+' Focus on coding quickly, use concise reasoning. Write one function or test at a time. Make your first change within 4 rounds. You can use shell commands with here documents for new files.'}));
writeFileSync('.build/forge/build.json',JSON.stringify(rows));
writeFileSync('benchmarks/forge/build.json',JSON.stringify(rows.map(({prompt,...r})=>({...r,promptSha256:createHash('sha256').update(prompt).digest('hex')})),null,2));
