ulimit -c unlimited; mkdir -p "$PWD/cores"; sudo sysctl -q kernel.core_pattern="$PWD/cores/core.%i"
for i in 1 2 3; do timeout 470 node page.mjs 430 & done; wait; pkill -9 -x MiniBrowser; sleep 2; df -h . | tail -1
sudo journalctl -k --no-pager | grep -E "segfault|trap" | sed -E 's/.*kernel: //' > k.txt
echo "kernel lines $(wc -l < k.txt), error 15: $(grep -c 'error 15' k.txt)"
sed -E 's/\[[0-9]+\]//;s/.*(segfault|invalid).*(error [0-9]+)( in [^[]*)?.*/\1 \2\3/' k.txt | sort | uniq -c
W=$(ls ~/.cache/ms-playwright/webkit-*/minibrowser-wpe/bin/WPEWebProcess)
grep "error 15" k.txt | while read -r l; do
  id=$(echo "$l" | sed -E 's/^[^[]*\[([0-9]+)\].*/\1/'); echo "=== $l"; ls -l cores/core.$id
  sudo timeout 60 gdb -batch -nx -ex "set pagination off" -ex "set debuginfod enabled off" -ex "source core.py" "$W" cores/core.$id 2>&1 < /dev/null | sed -n '/^CRASH/,$p' | cut -c1-190
done
exit 0
