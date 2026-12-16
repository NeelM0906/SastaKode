"""Reconcile pilot tests and the pre-pilot budget without reading credentials."""
import json
from pathlib import Path
from decimal import Decimal as D
base=Path(__file__).resolve().parents[2]
folder=Path(__file__).resolve().parent/'receipts'
def data(file):
    return json.loads((folder/file).read_text(),parse_float=D)
rows=[json.loads(x,parse_float=D) for x in (folder/'ledger.jsonl').read_text().splitlines()]
charges=[r for r in rows if r['kind']=='charge']
assert len({r['id'] for r in charges})==len(charges)==66
assert {r['id'] for r in charges}=={r['id'] for r in rows if r['kind']=='reserve'}
assert all(r['cost']>=0 for r in charges)
build=sum(r['cost'] for r in charges)
checks=[data(name+'.json') for name in ['router','router-8192','router-public']]
assert all(row['held']==0 for row in checks)
public=sum(r['cost'] for check in checks for r in check['rows'])
qa=data('closed.json')
assert qa['revoked']==100 and not qa['held'] and not qa['active'] and qa['paused']
billed=json.loads((Path(__file__).with_name('gateway-costs.json')).read_text(),parse_float=D)
hosted=sum(r['cost'] for r in billed)
assert sum(r['calls'] for r in billed)==sum(r['calls'] for r in qa['models'])+1
assert abs(sum(r['cost'] for r in qa['models'])+D('0.000376776')-hosted)<D('1e-10')
assert 0<=qa['spent']-hosted*1000000<=52
total=build+public+hosted
prior=json.loads((base/'benchmarks/wider.json').read_text(),parse_float=D)['budget']['conservativeBound']
print('Build',build,'Public dependency tests',public,'Hosted',hosted,'Total',total,'Remaining',100-prior-total)
assert prior+total<=100
