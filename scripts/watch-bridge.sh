#!/bin/bash
while sleep 5; do
  sudo -n ps -eLo state=,wchan:40=,comm= | awk '$1=="D"' | sort | uniq -c | sort -rn | head -5 | sed "s/^/$(date -u +%T) waiting in the kernel /"
  echo "$(date -u +%T) load $(cut -d' ' -f1-3 /proc/loadavg) free $(awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo) MB top $(ps -eo pcpu=,comm= --sort=-pcpu | head -3 | tr -s ' \n' ' ')"
  ps -eo pid=,ppid=,etimes=,rss=,pcpu=,stat=,args= | awk -v t="$(date -u +%T)" '
    { line[$1]=$0; up[$1]=$2; if ($0 ~ /rove-bridge\/src|rove\.(ts|js) --web/ && $0 !~ /awk/) keep[$1]=1 }
    END { for (p in line) { q=p; for (n=0; n<20 && q in up; n++) { if (q in keep) { print t, substr(line[p],1,220); break }; q=up[q] } } }'
done
