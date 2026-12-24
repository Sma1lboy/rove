#!/bin/bash
id=$1; out=$2; since=$3
free() { df -BG --output=avail / | tail -1 | tr -dc 0-9; }
echo "disk: $(free) GB free before collecting $id"
for _ in $(seq 60); do pgrep -f systemd-coredump > /dev/null || break; sleep 2; done
crashes=0
sudo journalctl -k --no-pager --since "@$since" | grep -E "segfault at|trap |general protection" > "$out/kernel.txt"
while read -r line; do echo "kernel: $line" | cut -c1-260; crashes=$((crashes + 1)); done < "$out/kernel.txt"
for core in $(sudo find /var/lib/systemd/coredump -type f -name 'core.*'); do
  pid=$(basename "$core" | awk -F. '{ print $(NF-2) }')
  [ -n "$pid" ] || continue
  sudo coredumpctl info "$pid" --no-pager > "$RUNNER_TEMP/info.txt" 2>/dev/null
  exe=$(awk '/^ *Executable:/ { print $2; exit }' "$RUNNER_TEMP/info.txt")
  grep -E "^ *(PID|Signal|Timestamp|Stack trace|#[0-9]+)" "$RUNNER_TEMP/info.txt" > "$out/stack-$pid.txt"
  echo "crash: $pid $(basename "$exe"), stored $(sudo stat -c %s "$core") bytes"
  grep -m1 Timestamp "$out/stack-$pid.txt"
  grep -m1 -A12 "Stack trace" "$out/stack-$pid.txt"
  cp "$RUNNER_TEMP/maps/$pid.txt" "$out/maps-$pid.txt" 2>/dev/null
  if [ "$(free)" -ge 10 ]; then
    sudo bash -c "ulimit -f 4194304; timeout 90 coredumpctl dump $pid -o $RUNNER_TEMP/core" > /dev/null 2>&1
    echo "unpacked: $(sudo stat -c '%s bytes, %b blocks' "$RUNNER_TEMP/core" 2>/dev/null)"
    sudo timeout 90 gdb -nx -batch -ex 'info registers rip rsp rbp' -ex 'x/96gx $sp' "$exe" "$RUNNER_TEMP/core" 2>/dev/null | grep -E '^(r[isb]p|0x)' > "$out/top-$pid.txt"
    sudo rm -f "$RUNNER_TEMP/core"
    python3 "$(dirname "$0")/where.py" "$out/top-$pid.txt" "$out/maps-$pid.txt"
  fi
  sudo rm -f "$core"
done
find "$RUNNER_TEMP/maps" -name '*.txt' -delete 2>/dev/null
echo "RESULT $id: $crashes crash lines in the kernel log; disk: $(free) GB free after"
