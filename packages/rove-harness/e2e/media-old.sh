#!/bin/bash
V=b0bf0d7648
T=/tmp/tree-old
(git fetch -q --depth 300 origin main && git worktree add -q --detach $T $V && cd $T && git submodule update --init --depth 1 vendor/opentui && bun install --frozen-lockfile && bun --filter @sma1lboy/rove-mod-sdk build && cd packages/rove-web && bun run build) > /tmp/tree-old.log 2>&1 || { tail -30 /tmp/tree-old.log; exit 1; }
echo "old tree: $(git -C $T log -1 --format='%H %s')"
exec bun e2e/web-media-relay.ts --engine "$1" --old $T --out /tmp/shots/media-relay-old
