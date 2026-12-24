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
echo "long drafts in mine: $(grep -rl rove.web.longDrafts /tmp/web-mine/assets | wc -l), in main: $(grep -rl rove.web.longDrafts /tmp/web-main/assets | wc -l)"
bad=0
for web in "$@"; do
  mv $WEB/dist /tmp/old-dist-$RANDOM$RANDOM
  cp -r /tmp/web-$web $WEB/dist
  OPEN_WEB=$web timeout -k 5 150 bun e2e/web-open-long.ts || bad=1
done
exit $bad
