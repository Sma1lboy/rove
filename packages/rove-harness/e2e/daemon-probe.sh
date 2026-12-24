#!/bin/bash
V=5996ceaa5e7f9ef78a36bc19a9c468c982943ab7
T=/tmp/tree-347
if [ ! -f $T/ready ]; then
  (git fetch -q --depth 1 origin $V && git worktree add -q --detach $T $V && cd $T && git submodule update --init --depth 1 vendor/opentui && bun install --frozen-lockfile && bun --filter @sma1lboy/rove-mod-sdk build && cd packages/rove-web && bun run build && touch $T/ready) > /tmp/tree-347.log 2>&1 || { tail -30 /tmp/tree-347.log; exit 1; }
fi
echo "v0.9.347 tree: $(git -C $T rev-parse HEAD)"
exec bun e2e/web-daemon-timed.ts "$1" $T
