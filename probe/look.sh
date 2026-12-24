#!/bin/bash
{
  date -u +%T.%N; cat /proc/loadavg; ps -eo pid,stat,pcpu,time,rss,comm --sort=-pcpu | head -12
  for again in 1 2 3 4 5; do
    for pid in $(pgrep "WPEWebProcess"); do
      echo "=== look $again $(date -u +%T) pid $pid $(awk '{print "state",$3,"utime",$14,"stime",$15}' /proc/$pid/stat) $(cat /proc/loadavg)"
      sudo timeout 15 eu-stack -m -p "$pid"
    done
    sleep 3
  done
} > "$1" 2>&1
