#!/bin/bash
ROOT=$(cd ../.. && pwd); OLD=$ROOT/../rove-old; LOG=$ROVE_DOCS_SHOTS
git -C $ROOT fetch -q --depth 1 origin 7816fcf1f8dc105e7c36c5c639699255fc77fcc0 && git -C $ROOT worktree add -q --detach $OLD 7816fcf1f8dc105e7c36c5c639699255fc77fcc0 || exit 1
(cd $OLD && git submodule update -q --init --depth 1 vendor/opentui && bun install --frozen-lockfile > /dev/null 2>&1 && bun --filter @sma1lboy/rove-mod-sdk build > /dev/null && cd packages/rove-web && bun run build > /dev/null 2>&1) || { echo "old build failed"; exit 1; }
bad=0
for round in 1 2 3 4; do for side in new old; do
  [ $side = new ] && at=$ROOT || at=$OLD
  : > /tmp/lab-keys.log
  echo "=== $side round $round $(date -u +%T) load $(cut -d' ' -f1 /proc/loadavg)"
  (cd $at/packages/rove-harness && LAB_NAME=$side-$round LAB_TIMES=5 timeout 300 bun e2e/web-late-terminal.ts > $LOG/$side-$round.txt 2>&1) || bad=1
  grep -E "✗|LAB [0-9]+:|LAB screen" $LOG/$side-$round.txt | cut -c1-700
  cp /tmp/lab-keys.log $LOG/$side-$round-keys.txt
done; done
exit $bad
