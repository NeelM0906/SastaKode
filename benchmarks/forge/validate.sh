#!/bin/bash
set -eu
while true;do
 WORKERS=4 python3 benchmarks/forge/check.py
 n=$(find .build/forge/sources -name ready | wc -l)
 m=$(find .build/forge/validation -name '*.json' |wc -l)
 if [ "$n" -ge 177 ] && [ "$n" -eq "$m" ]; then break; fi
 if [ -e .build/forge/fetched ];then WORKERS=4 python3 benchmarks/forge/check.py;break;fi
 sleep 10
done
