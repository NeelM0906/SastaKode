#!/bin/bash
set -eu
cd "$(dirname "$0")/../.."
d=.build/real
case "$1" in
  grade)
    while test -e "$d/judge.lock"; do sleep 5; done
    node benchmarks/real/grade.mjs calibrate --paid >> "$d/calibrate.log" 2>&1
    node --input-type=module - <<'NODE'
import {readFileSync} from 'node:fs';
const panel=JSON.parse(readFileSync('benchmarks/real/panel.json'));
const log=readFileSync('.build/real/judges.jsonl','utf8').trim().split('\n').map(JSON.parse);
for(const {model} of panel) {
 const good=log.filter(r=>r.model===model&&r.mode==='calibrate'&&r.scores);
 if(good.length!==4)throw Error('Check calibration for '+model);
}
NODE
    work(){ node benchmarks/real/grade.mjs grade --paid >> "$d/grade.log" 2>&1; }
    ;;
  check)
    work(){ node benchmarks/real/acceptance.mjs --patches >> "$d/accept-episodes.log" 2>&1; }
    ;;
  *) exit 1;;
esac
while test -e "$d/active.lock"; do
 work
 sleep 60
done
work
echo "Finished $1 queue"
