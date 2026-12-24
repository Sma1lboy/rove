#!/bin/bash
# freeze-rounds.sh <machine> <rounds> <out> <0.9.345 checkout> <0.9.346 checkout>
set -u
[ "$FREEZE_CPU" = 1 ] && export WEBKIT_SKIA_ENABLE_CPU_RENDERING=1
mkdir -p "$3"; ulimit -c 0
sudo sysctl -q kernel.core_pattern=core
order=(A B B A A B B A A B); [ $(($1 % 2)) = 0 ] && order=(B A A B B A A B B A)
cd "$4/packages/rove-harness" || exit 1
for ((n = 0; n < $2; n++)); do
  if [ "${order[$((n % 10))]}" = A ]; then label=0.9.345; at=$4; else label=0.9.346; at=$5; fi
  [ "$FREEZE_PAGE" = edit ] && { label=fixed; at=$5; }
  dir=$3/r$((n + 1))-$label; mkdir -p "$dir"
  DEBUG=pw:browser timeout -k 10 600 bun e2e/freeze-round.ts "$label" "$at" "$1.$((n + 1))" "$dir" > "$dir/log.txt" 2>&1
  code=$?
  [ $code = 0 ] || { echo "{\"label\":\"$label\",\"round\":\"$1.$((n + 1))\",\"kind\":\"script-failed\",\"why\":\"exit $code\"}" >> "$3/results.jsonl"; tail -5 "$dir/log.txt"; sudo pkill -9 -x MiniBrowser; }
  tail -1 "$3/results.jsonl" | cut -c1-260
  sleep 3
done
sudo journalctl -k --no-pager | grep -iE "segfault|trap|oom|killed process" > "$3/kernel.txt" || true
