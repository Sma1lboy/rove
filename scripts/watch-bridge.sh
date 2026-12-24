#!/bin/bash
while sleep 5; do
  ps -eo pid=,ppid=,etimes=,rss=,pcpu=,stat=,args= | awk -v t="$(date -u +%T)" '
    { line[$1]=$0; up[$1]=$2; if ($0 ~ /rove-bridge\/src|cli\/rove\.(ts|js) web/ && $0 !~ /awk/) keep[$1]=1 }
    END { for (p in line) { q=p; for (n=0; n<20 && q in up; n++) { if (q in keep) { print t, substr(line[p],1,220); break }; q=up[q] } } }'
done
