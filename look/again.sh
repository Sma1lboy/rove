ulimit -c unlimited; mkdir -p "$PWD/cores"; sudo sysctl -q kernel.core_pattern="$PWD/cores/core.%e.%p"
for i in 1 2 3; do timeout 270 node page.mjs 230 & done; wait; pkill -9 -x MiniBrowser; sleep 2; df -h . | tail -1
sudo journalctl -k --no-pager | grep -E "segfault|trap" | sed -E 's/.*kernel: //' > k.txt
echo "kernel lines $(wc -l < k.txt), error 15: $(grep -c 'error 15' k.txt)"; sed -E 's/\[[0-9]+\]//;s/.*(segfault|invalid).*(error [0-9]+)( in [^[]*)?.*/\1 \2\3/' k.txt | sort | uniq -c
grep "error 15" k.txt | head -20
ls cores | wc -l; W=$(ls ~/.cache/ms-playwright/webkit-*/minibrowser-wpe/bin/WPEWebProcess); n=0
for c in $(ls -S -r cores/*); do
  id=${c##*.}; n=$((n+1)); [ $n -gt 45 ] && break
  sudo timeout 25 gdb -batch -nx -ex "set pagination off" -ex "set debuginfod enabled off" -ex "source core.py" "$W" "$c" > c-$id.txt 2>&1
done
grep -l "^CRASH NOT" c-*.txt | head -8 | while read f; do echo "=== $f"; sed -n '/^CRASH/,$p' $f | cut -c1-200; done
echo "== all"; grep -h "^CRASH" c-*.txt | awk '{print $2}' | sort | uniq -c
exit 0
