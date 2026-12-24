#!/bin/bash
ROOT=$(cd ../.. && pwd); OLD=$ROOT/../rove-old; LOG=$ROVE_DOCS_SHOTS
git -C $ROOT fetch -q --depth 1 origin 1aff23f7d6a81713c6095d273efc7fb84da5f45a && git -C $ROOT worktree add -q --detach $OLD 1aff23f7d6a81713c6095d273efc7fb84da5f45a || exit 1
(cd $OLD && git submodule update -q --init --depth 1 vendor/opentui && bun install --frozen-lockfile > /dev/null 2>&1 && bun --filter @sma1lboy/rove-mod-sdk build > /dev/null && cd packages/rove-web && bun run build > /dev/null 2>&1) || { echo "old build failed"; exit 1; }
names=data-files
bad=0
for name in $names; do for round in 1 2 3 4 5; do for side in new old; do
  [ $side = new ] && at=$ROOT || at=$OLD
  it=$LOG/$name-$side-$round; mkdir -p $it
  echo "=== $name $side round $round $(date -u +%T) load $(cut -d' ' -f1 /proc/loadavg)"
  run="env ROVE_WALK_BROWSER=webkit ROVE_DOCS_SHOTS=$it bun e2e/web-data-files.ts"
  (cd $at/packages/rove-harness && timeout 200 $run > $it/log.txt 2>&1) || bad=1
  echo "ended $(date -u +%T)"
  grep -E "✗|FAIL|LAB|walk steps" $it/log.txt | cut -c1-900
done; done; done
exit $bad
