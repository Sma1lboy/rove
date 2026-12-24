#!/bin/bash
{
  for again in $(seq 1 40); do
    for pid in $(pgrep WPEWebProcess); do
      echo "$(date -u +%T) pid $pid $(awk '{print "state",$3,"utime",$14}' /proc/$pid/stat) dumping $(pgrep -c systemd-coredum) load $(cut -d' ' -f1 /proc/loadavg)"
    done
    if [ "$again" = 1 ] && ! pgrep systemd-coredum > /dev/null; then for pid in $(pgrep WPEWebProcess); do sudo timeout 20 eu-stack -m -p "$pid"; done; fi
    sleep 4
  done
} > "$1" 2>&1
