#!/bin/bash
{
  for pid in $(pgrep "WPE|MiniBrowser|pw_run"); do
    for again in 1 2; do
      echo "=== $(cat /proc/$pid/comm) $pid, look $again"
      ps -o pid,stat,wchan:32,pcpu,time,rss -p "$pid"
      sudo timeout 20 eu-stack -m -p "$pid"
      sleep 1
    done
  done
} > "$1" 2>&1
