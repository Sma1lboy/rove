#!/bin/bash
set -e
W=../rove-web
K=/tmp/pair
if [ ! -f $K/ready ]; then
  mkdir -p $K/src
  cp -r $W/dist $K/new
  cp $W/src/editor/{save-bar.tsx,text-doc.ts,text-drafts.ts} $K/src/
  for f in save-bar.tsx text-doc.ts text-drafts.ts; do cp e2e/pair-old/$f.txt $W/src/editor/$f; done
  (cd $W && bun run build) > $K/build.txt 2>&1
  cp -r $W/dist $K/old
  cp $K/src/* $W/src/editor/
  echo 0 > $K/n
  touch $K/ready
  grep -m1 'model name' /proc/cpuinfo
  echo "files that differ: $(diff -rq $K/new $K/old | wc -l)"
fi
n=$(($(cat $K/n) + 1))
echo $n > $K/n
order="old new"
[ $((n % 2)) = 0 ] && order="new old"
bad=0
for v in $order; do
  rm -rf $W/dist
  cp -r $K/$v $W/dist
  echo "PAIR $n $v"
  ROVE_WALK_BROWSER=webkit bun e2e/web-file-edges.ts large-open || bad=1
done
exit $bad
