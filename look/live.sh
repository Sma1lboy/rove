bun page.mjs live > live.txt 2>&1 &
sleep 5
for p in $(pgrep -x WPEWebProcess); do sudo timeout 90 gdb -p $p -batch -nx -ex "set pagination off" -ex "set debuginfod enabled off" -ex "source live.py" > gdb-$p.txt 2>&1 & done
wait %1; sleep 3; cat live.txt
for f in gdb-*.txt; do echo "=== $f"; grep -E "^EXIT|key|deallocate|calls|Error|rror:" $f | sort | uniq -c | sort -rn | head -80 | cut -c1-200; done
exit 0
