#!/bin/bash
MAIN=4344dcccede0900ab8b90eff3f0caab6b08bf02d
WEB=../rove-web
if [ ! -d /tmp/web-main ]; then
  cp -r $WEB/dist /tmp/web-mine
  git fetch -q --depth 1 origin $MAIN || exit 1
  git checkout -q $MAIN -- $WEB/src || exit 1
  git diff --stat $MAIN -- $WEB/src | tail -3
  (cd $WEB && bun run build > /tmp/build.log 2>&1) || { tail -20 /tmp/build.log; exit 1; }
  cp -r $WEB/dist /tmp/web-main
  git checkout -q HEAD -- $WEB/src
fi
mv $WEB/dist /tmp/old-dist-$RANDOM$RANDOM
cp -r /tmp/web-$1 $WEB/dist
exec bun e2e/web-close-probe.ts "$@"
