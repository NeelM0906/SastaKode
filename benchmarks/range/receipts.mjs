// Read-only reconciliation of broken streams. Keep conservative holds and scores intact.
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { router, vercel } from '../../src/provider.js';
const records = readFileSync('.build/range/ledger.jsonl', 'utf8').trim().split('\n').map(JSON.parse);
const interrupted = records.filter(r => r.kind === 'interrupted');
const receipts = [];
for (const r of interrupted) {
  const host = { OpenRouter: router, Vercel: vercel }[r.provider];
  const row = {id: r.id, pair: r.pair, agent:r.agent, provider:r.provider, held:r.hold};
  receipts.push(row);
  if (!r.generation || !host) continue;
  const auth = spawnSync('/usr/bin/security', ['find-generic-password', '-s', 'app.sastakode.desktop.provider','-a',host,'-w'], { encoding:'utf8', stdio:['ignore','pipe','ignore'] });
  if (auth.status!==0 || !auth.stdout?.trim()) throw Error('Keychain unavailable');
  const endpoint = r.provider==='Vercel' ? 'https://ai-gateway.vercel.sh/v1' : router;
  try {
    const response = await fetch(endpoint+'/generation?id='+encodeURIComponent(r.generation),{
      headers:{authorization:'Bearer '+auth.stdout.trim()}, redirect:'error',signal:AbortSignal.timeout(15000)
    });
    row.status = response.status;
    if (response.ok) {
      const data = (await response.json()).data;
      if (data?.total_cost!=null && data.total_cost!=='' && Number.isFinite(+data.total_cost) && +data.total_cost>=0)
        row.billed = +data.total_cost;
    }
  } catch { row.error='No receipt returned'; }
}
writeFileSync('benchmarks/range/receipts.json',JSON.stringify(receipts,null,2)+'\n');
console.log(receipts.map(({pair,held,billed,status})=>({pair,held,billed,status})));
