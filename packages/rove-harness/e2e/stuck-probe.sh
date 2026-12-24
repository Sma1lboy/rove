#!/bin/bash
MAIN=4344dcccede0900ab8b90eff3f0caab6b08bf02d
WEB=../rove-web
case $1 in
  main) git fetch -q --depth 1 origin $MAIN || exit 1; git checkout -q $MAIN -- $WEB/src || exit 1 ;;
  v1|v2) cp e2e/leaving-$1.ts $WEB/src/editor/drafts/leaving.ts ;;
esac
[ $1 = mine ] || (cd $WEB && bun run build > /tmp/build.log 2>&1) || { tail -20 /tmp/build.log; exit 1; }
[ "$4" = nocore ] && { sudo sysctl -w kernel.core_pattern=core; ulimit -c 0; cat /proc/sys/kernel/core_pattern; }
exec bun e2e/web-stuck.ts "$@"
