#!/bin/bash
# Temporary: the accessibility part on three versions, in turn, on one machine.
cp check/probe-ax/diag.patch /tmp/diag.patch; mkdir -p /tmp/ax; end=$((SECONDS + 1980))
for round in 1 2 3 4; do for v in 962996816f 9e93d050b2 a1a6a61436; do
  [ $SECONDS -gt $end ] && exit 0
  git checkout -q -f --detach $v && (cd ../.. && git submodule update -q --init --depth 1 vendor/mygo && git apply /tmp/diag.patch) || { echo "$v not checked out"; exit 1; }
  bun check/run.ts accessibility >/tmp/ax/$v-$round.log 2>&1; echo "RESULT $v round $round exit $? load $(sysctl -n vm.loadavg)"
  grep -E 'FAIL|accessibility chat' /tmp/ax/$v-$round.log | cut -c1-3000
done; done
