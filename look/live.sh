ulimit -c 0
node page.mjs live > live.txt 2>&1 & w=$!
sleep 9; ps -C WPEWebProcess -o pid,etime,args | cut -c1-120
for p in $(pgrep -x WPEWebProcess); do
  sudo timeout 40 gdb -p $p -batch -nx -ex "set pagination off" -ex "set debuginfod enabled off" -ex "source keys.py" > keys-$p.txt 2>&1
  echo "=== keys $p"; grep -aE "^KEY|^libc|rror" keys-$p.txt | cut -c1-200
  echo "== libraries in it that can register a key"
  sudo awk '/r-xp.*\.so/{print $6}' /proc/$p/maps | sort -u | while read f; do n=$(nm -D --undefined-only "$f" 2>/dev/null | grep -oE '(pthread_key_create|tss_create|__cxa_thread_atexit(_impl)?)' | sort -u | tr '\n' ' '); s=$(strings -a "$f" | grep -cxE 'pthread_key_create|tss_create'); [ -n "$n" ] && echo "$(basename $f): $n"; [ -z "$n" ] && [ "$s" -gt 0 ] && echo "$(basename $f): by name at run time"; done
  sudo timeout 120 gdb -p $p -batch -nx -ex "set pagination off" -ex "set debuginfod enabled off" -ex "source live.py" > gdb-$p.txt 2>&1 &
done
wait $w; sleep 3; cat live.txt | cut -c1-200 | head -20
for f in gdb-*.txt; do echo "=== $f"; grep -aE "^EXIT|^CALLS|rror" $f | sort | uniq -c | sort -rn | head -60 | cut -c1-420; tail -4 $f | cut -c1-200; done
exit 0
